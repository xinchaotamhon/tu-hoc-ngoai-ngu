#!/usr/bin/env python3
"""Promote winning CX-EN-ART-01 style (EN-ART-M4: 35mm archival sepia on #efe3c6 cream paper)
with strict SHA-256 / event-id deduplication and a chronological Quoc su event ledger.

Usage:
  python scripts/build_sepia_card.py --input photo.jpg --word-id write \
    --event-id VN-1945-001 --date 1945-09-02 --location "Ba Dinh, Ha Noi" \
    --caption "Chu tich Ho Chi Minh doc ban Tuyen ngon Doc lap." \
    --source-url "https://example.org/item" --license "Archival / verify before commercial use" \
    --out-dir ./out_cards --ledger ./quoc-su-events.json
"""
from __future__ import annotations

import argparse
import hashlib
import json
import pathlib
import re
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFont, ImageOps

SHADOW_RGB = np.array([34, 25, 19], dtype=np.float32)
MID_RGB = np.array([138, 114, 88], dtype=np.float32)
PAPER_LIGHT_RGB = np.array([250, 243, 225], dtype=np.float32)  # matches #faf3e1 / #efe3c6 cards

# Strict day-level precision gate: DD/MM/YYYY or DD–DD/MM/YYYY or DD/MM–DD/MM/YYYY or DD/MM/YYYY–DD/MM/YYYY.
# Rejects bare years ("1915") and bare months ("02/1973", "01–02/1954") per Leaf 1 rule.
EXACT_DAY_OR_RANGE_RX = re.compile(
    r"^(?:\d{2}/\d{2}/\d{4}"
    r"|\d{2}[–-]\d{2}/\d{2}/\d{4}"
    r"|\d{2}/\d{2}[–-]\d{2}/\d{2}/\d{4}"
    r"|\d{2}/\d{2}/\d{4}[–-]\d{2}/\d{2}/\d{4})$"
)


# Rejects Vietnamese/English honorifics for named historical figures ("đồng chí" rule).
# Allows common non-honorific Vietnamese compounds ("bác sĩ", "bác cổ", "bác học", "bác bỏ", "bà con", "ông cha", "Đức Bà").
HONORIFIC_BAD_RX = re.compile(
    r"(?i)(?:^|[\s(\"'“‘])"
    r"(?:bác(?!\s+(?:sĩ|cổ|học|bỏ)\b)"
    r"|ông(?!\s+cha\b)"
    r"|(?<!đức\s)bà(?!\s+con\b)"
    r"|mr\.|mrs\.|ms\.)"
    r"(?:[\s).,;:\"'”’]|$)"
)

# Rejects exact DD/MM/YYYY duplicated inside --short (the card badge already displays the date).
SHORT_REPEATS_DATE_RX = re.compile(r"\b\d{2}/\d{2}/\d{4}\b")
HTTPS_URL_RX = re.compile(r"^https://\S+$")
MIN_CROP_SIDE = 400
PHOTO_KINDS = ("archival", "relic", "memorial")


def validate_exact_day_label(label: str) -> bool:
    """Return True iff label specifies an exact calendar day or exact day-to-day range."""
    return bool(EXACT_DAY_OR_RANGE_RX.match(label.strip()))


def crop_square(
    im: Image.Image,
    crop: tuple[float, float, float, float] | None,
    size: int,
    oy_frac: float = 0.25,
) -> Image.Image:
    im = ImageOps.exif_transpose(im).convert("RGB")
    if crop is not None:
        w, h = im.size
        x0, y0, x1, y1 = crop
        im = im.crop((int(w * x0), int(h * y0), int(w * x1), int(h * y1)))
    sw, sh = im.size
    side = min(sw, sh)
    ox = (sw - side) // 2
    clamped = min(max(oy_frac, 0.0), 1.0)
    oy = int((sh - side) * clamped)
    return im.crop((ox, oy, ox + side, oy + side)).resize((size, size), Image.Resampling.LANCZOS)


def matte_square(
    im: Image.Image,
    crop: tuple[float, float, float, float] | None,
    size: int = 512,
    oy_frac: float = 0.28,
    bg_rgb: tuple[int, int, int] = (232, 220, 192),
) -> tuple[Image.Image, tuple[int, int, int, int]]:
    """Fit full cropped region onto archival cream matte so wide multi-leader photos never clip faces."""
    im = ImageOps.exif_transpose(im).convert("RGB")
    if crop is not None:
        w, h = im.size
        im = im.crop((int(w * crop[0]), int(h * crop[1]), int(w * crop[2]), int(h * crop[3])))
    bw, bh = im.size
    scale = size / max(bw, bh)
    nw, nh = max(1, int(bw * scale)), max(1, int(bh * scale))
    fit = im.resize((nw, nh), Image.Resampling.LANCZOS)
    return fit, ((size - nw) // 2, int((size - nh) * min(max(oy_frac, 0.0), 1.0)), nw, nh)


def stamp_qs_badge(im: Image.Image, date_label: str) -> Image.Image:
    """Stamp canonical QS-R2-M1 bottom-left dark espresso exact-date badge on 512x512 card."""
    font_path = pathlib.Path(r"C:\Windows\Fonts\segoeuib.ttf")
    if not font_path.is_file():
        font_path = pathlib.Path(r"C:\Windows\Fonts\arialbd.ttf")
    font = ImageFont.truetype(str(font_path), 25)
    out = im.convert("RGBA")
    overlay = Image.new("RGBA", out.size, (0, 0, 0, 0))
    dr = ImageDraw.Draw(overlay)
    bbox = dr.textbbox((0, 0), date_label, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    pad_x, pad_y = 14, 8
    x0, y1 = 14, out.height - 14
    dr.rectangle([x0, y1 - th - pad_y * 2, x0 + tw + pad_x * 2, y1], fill=(24, 19, 15, 226))
    dr.text((x0 + pad_x - bbox[0], y1 - th - pad_y - bbox[1]), date_label, fill=(250, 243, 225, 255), font=font)
    return Image.alpha_composite(out, overlay).convert("RGB")


def apply_sepia_35mm(sq: Image.Image, seed: int = 11, grain_strength: float = 4.2) -> Image.Image:
    """Deterministic EN-ART-M4 tone ramp: dark espresso -> warm sepia mid -> cream paper highlight."""
    g = ImageOps.autocontrast(sq.convert("L"), cutoff=1)
    g = ImageEnhance.Contrast(g).enhance(1.12)
    lum = np.asarray(g, dtype=np.float32) / 255.0
    t = lum[..., None]
    out = np.where(
        t < 0.5,
        SHADOW_RGB + (MID_RGB - SHADOW_RGB) * (t * 2.0),
        MID_RGB + (PAPER_LIGHT_RGB - MID_RGB) * ((t - 0.5) * 2.0),
    )
    rng = np.random.default_rng(seed)
    h, w, _ = out.shape
    noise = rng.normal(0.0, grain_strength, (h, w, 1)).astype(np.float32)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    dy = (yy - h * 0.5) / (h * 0.5)
    dx = (xx - w * 0.5) / (w * 0.5)
    vig = np.clip(1.0 - 0.14 * (dx * dx + dy * dy), 0.78, 1.0)[..., None]
    return Image.fromarray(np.clip((out + noise) * vig, 0, 255).astype(np.uint8))


def parse_crop(raw: str | None) -> tuple[float, float, float, float] | None:
    if not raw:
        return None
    parts = [float(p.strip()) for p in raw.split(",")]
    if len(parts) != 4 or not all(0.0 <= p <= 1.0 for p in parts) or parts[0] >= parts[2] or parts[1] >= parts[3]:
        raise ValueError(f"Invalid --crop '{raw}'; expected x0,y0,x1,y1 in [0,1]")
    return (parts[0], parts[1], parts[2], parts[3])


def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest().upper()


def dhash64(sq: Image.Image) -> str:
    """64-bit difference hash for catching visually identical re-compressed copies."""
    small = np.asarray(sq.convert("L").resize((9, 8), Image.Resampling.LANCZOS), dtype=np.int16)
    bits = (small[:, 1:] > small[:, :-1]).flatten()
    val = 0
    for b in bits:
        val = (val << 1) | int(b)
    return f"{val:016x}"


def main() -> int:
    ap = argparse.ArgumentParser(description="Build EN-ART-M4 sepia card WebP pair with unique event ledger")
    ap.add_argument("--input", required=True, type=pathlib.Path)
    ap.add_argument("--word-id", required=True)
    ap.add_argument("--event-id", required=True)
    ap.add_argument("--date", required=True, help="Exact ISO date YYYY-MM-DD (or day-range label via --date-display)")
    ap.add_argument("--date-display", default="", help="Strict DD/MM/YYYY or DD-DD/MM/YYYY label shown on card")
    ap.add_argument("--location", required=True)
    ap.add_argument("--short", required=True, help="Compact <=95-char summary (event + cause, no repeated date)")
    ap.add_argument("--caption", required=True, help="Factual description of what event is shown")
    ap.add_argument("--why", required=True, help="Verified factual reason why the event occurred (no speculation)")
    ap.add_argument("--source-note", default="", help="Optional archival clarification (e.g. DPLA/NARA ID)")
    ap.add_argument(
        "--photo-kind",
        default="archival",
        choices=PHOTO_KINDS,
        help="Photo provenance: archival (event-day photo), relic (real museum artifact), or memorial (real statue/grave/site)",
    )
    ap.add_argument(
        "--photo-date",
        default="",
        help="Exact DD/MM/YYYY date photo was captured/uploaded (required when --photo-kind is relic or memorial)",
    )
    ap.add_argument(
        "--scope",
        required=True,
        choices=("vn_primary", "vn_event_foreign"),
        help="Subject rule: vn_primary (Vietnamese subject) or vn_event_foreign (foreign military tied to a major VN event)",
    )
    ap.add_argument(
        "--vn-event-reason",
        default="",
        help="Required when --scope vn_event_foreign: name the major Vietnamese historical event justifying foreign subject",
    )
    ap.add_argument("--source-url", required=True)
    ap.add_argument("--license", required=True)
    ap.add_argument("--crop", default=None, help="Optional normalized x0,y0,x1,y1")
    ap.add_argument("--oy-frac", type=float, default=0.25, help="Vertical square-crop anchor 0.0 (top) .. 1.0 (bottom)")
    ap.add_argument("--matte", action="store_true", help="Fit full unclipped region onto 512x512 archival cream matte (for wide group photos)")
    ap.add_argument("--stamp-badge", action="store_true", help="Bake QS-R2-M1 bottom-left exact-date badge onto output WebPs")
    ap.add_argument("--out-dir", required=True, type=pathlib.Path)
    ap.add_argument("--ledger", required=True, type=pathlib.Path)
    ap.add_argument("--seed", type=int, default=11)
    ap.add_argument("--hamming-max", type=int, default=4, help="Reject near-duplicate dhash within Hamming distance")
    ap.add_argument(
        "--raw-checked",
        action="store_true",
        help="Confirm untouched full-resolution source image was opened and verified (single-subject dominance, no badge collision)",
    )
    args = ap.parse_args()

    src = args.input.resolve()
    if not src.is_file():
        print(f"ERROR: missing input file {src}", file=sys.stderr)
        return 1

    if not args.raw_checked:
        print(
            "RAW_NOT_CHECKED: open full-res source image first (rule #3 in dan_chu/quy-tac-chon-anh-lich-su.md), then pass --raw-checked",
            file=sys.stderr,
        )
        return 2

    # Structural exact-day + compact + factual reason + honorific guards
    short_s = args.short.strip()
    caption_s = args.caption.strip()
    why_s = args.why.strip()
    if not short_s or not caption_s or not why_s:
        print("MISSING_FACT: --short, --caption, and --why are all required", file=sys.stderr)
        return 2
    if len(short_s) > 95:
        print(f"SHORT_TOO_LONG: '{short_s}' ({len(short_s)} > 95 chars)", file=sys.stderr)
        return 2
    if SHORT_REPEATS_DATE_RX.search(short_s):
        print(f"SHORT_REPEATS_DATE: remove DD/MM/YYYY from --short '{short_s}' (already on card badge)", file=sys.stderr)
        return 2
    if not HTTPS_URL_RX.match(args.source_url.strip()):
        print(f"INVALID_SOURCE_URL: '{args.source_url}' must start with https://", file=sys.stderr)
        return 2
    for field_name, field_val in (("short", short_s), ("caption", caption_s), ("why", why_s)):
        m = HONORIFIC_BAD_RX.search(field_val)
        if m:
            print(
                f"HONORIFIC_BAD: {field_name} contains '{m.group(0).strip()}' — use 'đồng chí' for named historical figures",
                file=sys.stderr,
            )
            return 2
    if args.photo_kind != "archival" and not validate_exact_day_label(args.photo_date.strip()):
        print(
            f"PHOTO_DATE_REQUIRED: --photo-kind {args.photo_kind} requires exact DD/MM/YYYY --photo-date",
            file=sys.stderr,
        )
        return 2
    if args.scope == "vn_event_foreign" and len(args.vn_event_reason.strip()) < 12:
        print(
            "NON_VN_UNJUSTIFIED: --scope vn_event_foreign requires --vn-event-reason naming a major Vietnamese event",
            file=sys.stderr,
        )
        return 2
    display_date = args.date_display.strip()
    if display_date:
        if not validate_exact_day_label(display_date):
            print(f"DATE_TOO_BROAD: '{display_date}' must be exact DD/MM/YYYY or day range", file=sys.stderr)
            return 2
    elif not re.match(r"^\d{4}-\d{2}-\d{2}$", args.date.strip()):
        print(f"DATE_TOO_BROAD: '{args.date}' must be exact YYYY-MM-DD (or pass exact --date-display)", file=sys.stderr)
        return 2

    src_sha = sha256_file(src)
    crop = parse_crop(args.crop)
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)
        cw, ch = im.size
        if crop is not None:
            cw = int(cw * (crop[2] - crop[0]))
            ch = int(ch * (crop[3] - crop[1]))
        if min(cw, ch) < MIN_CROP_SIDE:
            print(f"RESOLUTION_TOO_LOW: cropped min side {min(cw, ch)}px < {MIN_CROP_SIDE}px", file=sys.stderr)
            return 2
        if args.matte:
            fit_im, matte_rect = matte_square(im, crop, size=512, oy_frac=args.oy_frac)
            sq512 = Image.new("RGB", (512, 512), (232, 220, 192))
            sq512.paste(fit_im, (matte_rect[0], matte_rect[1]))
        else:
            fit_im, matte_rect = None, None
            sq512 = crop_square(im, crop, size=512, oy_frac=args.oy_frac)
    phash = dhash64(sq512)

    ledger: list[dict] = []
    if args.ledger.is_file():
        ledger = json.loads(args.ledger.read_text(encoding="utf-8"))

    # Strict zero-duplicate guards: word_id, event_id, source sha256, near-duplicate dhash
    same_day_hits: list[str] = []
    for row in ledger:
        if row.get("date_iso") == args.date:
            same_day_hits.append(f"{row.get('word_id')} ({row.get('event_id')})")
        if row.get("word_id") == args.word_id:
            print(f"DUPLICATE_WORD: '{args.word_id}' already mapped to {row.get('event_id')}", file=sys.stderr)
            return 2
        if row.get("event_id") == args.event_id:
            print(f"DUPLICATE_EVENT: '{args.event_id}' already mapped to {row.get('word_id')}", file=sys.stderr)
            return 2
        if row.get("source_sha256") == src_sha:
            print(f"DUPLICATE_SHA256: same photo already used by {row.get('word_id')} ({row.get('event_id')})", file=sys.stderr)
            return 2
        old_h = row.get("dhash64")
        if old_h:
            dist = (int(phash, 16) ^ int(old_h, 16)).bit_count()
            if dist <= args.hamming_max:
                print(f"NEAR_DUPLICATE_IMAGE: Hamming={dist} <= {args.hamming_max} vs {row.get('word_id')} ({row.get('event_id')})", file=sys.stderr)
                return 2

    img_dir = args.out_dir / "img"
    thumb_dir = args.out_dir / "thumb"
    img_dir.mkdir(parents=True, exist_ok=True)
    thumb_dir.mkdir(parents=True, exist_ok=True)

    if args.matte and fit_im is not None and matte_rect is not None:
        mx, my, mw, mh = matte_rect
        full_img = Image.new("RGB", (512, 512), (232, 220, 192))
        full_img.paste(apply_sepia_35mm(fit_im, seed=args.seed), (mx, my))
        ImageDraw.Draw(full_img).rectangle([mx, my, min(511, mx + mw), min(511, my + mh)], outline=(92, 74, 56), width=1)
    else:
        full_img = apply_sepia_35mm(sq512, seed=args.seed)
    if args.stamp_badge:
        badge_text = display_date or f"{args.date[8:10]}/{args.date[5:7]}/{args.date[0:4]}"
        full_img = stamp_qs_badge(full_img, badge_text)
    thumb_img = full_img.resize((256, 256), Image.Resampling.LANCZOS)

    full_path = img_dir / f"{args.word_id}.webp"
    thumb_path = thumb_dir / f"{args.word_id}.webp"
    full_img.save(full_path, format="WEBP", quality=78, method=4)
    thumb_img.save(thumb_path, format="WEBP", quality=72, method=4)

    entry = {
        "event_id": args.event_id,
        "date_iso": args.date,
        "word_id": args.word_id,
        "location": args.location,
        "short_vi": args.short.strip(),
        "caption_vi": args.caption,
        "why_vi": args.why,
        "source_note": args.source_note.strip(),
        "photo_kind": args.photo_kind,
        "photo_date": args.photo_date.strip(),
        "subject_scope": args.scope,
        "vn_event_reason": args.vn_event_reason.strip(),
        "source_url": args.source_url,
        "license": args.license,
        "style": "EN-ART-M4-sepia-35mm",
        "source_sha256": src_sha,
        "dhash64": phash,
        "img_bytes": full_path.stat().st_size,
        "thumb_bytes": thumb_path.stat().st_size,
    }
    ledger.append(entry)
    ledger.sort(key=lambda r: (r["date_iso"], r["event_id"]))
    args.ledger.parent.mkdir(parents=True, exist_ok=True)
    args.ledger.write_text(json.dumps(ledger, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(
        f"OK word={args.word_id} event={args.event_id} "
        f"img={entry['img_bytes']}B thumb={entry['thumb_bytes']}B dhash={phash}"
    )
    if same_day_hits:
        print(
            f"SAME_DAY_WARN: date {args.date} already used by {', '.join(same_day_hits)} — verify raw images are NOT the same scene re-cropped",
            file=sys.stderr,
        )
    if args.date.strip().endswith("-01-01") and not args.source_note.strip():
        print(
            f"PLACEHOLDER_DATE_WARN: {args.date} ends in -01-01 (common archive year-only placeholder) — verify exact day and document in --source-note",
            file=sys.stderr,
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
