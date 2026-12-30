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
from PIL import Image, ImageEnhance, ImageOps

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


def validate_exact_day_label(label: str) -> bool:
    """Return True iff label specifies an exact calendar day or exact day-to-day range."""
    return bool(EXACT_DAY_OR_RANGE_RX.match(label.strip()))


def crop_square(im: Image.Image, crop: tuple[float, float, float, float] | None, size: int) -> Image.Image:
    im = im.convert("RGB")
    if crop is not None:
        w, h = im.size
        x0, y0, x1, y1 = crop
        im = im.crop((int(w * x0), int(h * y0), int(w * x1), int(h * y1)))
    sw, sh = im.size
    side = min(sw, sh)
    ox = (sw - side) // 2
    oy = max(0, (sh - side) // 4)  # slight upward bias for dignified headroom
    return im.crop((ox, oy, ox + side, oy + side)).resize((size, size), Image.Resampling.LANCZOS)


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
    ap.add_argument("--out-dir", required=True, type=pathlib.Path)
    ap.add_argument("--ledger", required=True, type=pathlib.Path)
    ap.add_argument("--seed", type=int, default=11)
    ap.add_argument("--hamming-max", type=int, default=4, help="Reject near-duplicate dhash within Hamming distance")
    args = ap.parse_args()

    src = args.input.resolve()
    if not src.is_file():
        print(f"ERROR: missing input file {src}", file=sys.stderr)
        return 1

    # Structural exact-day + compact + factual reason guards: block bloated/incomplete entries
    if not args.short.strip() or not args.caption.strip() or not args.why.strip():
        print("MISSING_FACT: --short, --caption, and --why are all required", file=sys.stderr)
        return 2
    if len(args.short.strip()) > 95:
        print(f"SHORT_TOO_LONG: '{args.short.strip()}' ({len(args.short.strip())} > 95 chars)", file=sys.stderr)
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
        sq512 = crop_square(im, crop, size=512)
    phash = dhash64(sq512)

    ledger: list[dict] = []
    if args.ledger.is_file():
        ledger = json.loads(args.ledger.read_text(encoding="utf-8"))

    # Strict zero-duplicate guards: word_id, event_id, source sha256, near-duplicate dhash
    for row in ledger:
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

    full_img = apply_sepia_35mm(sq512, seed=args.seed)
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
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
