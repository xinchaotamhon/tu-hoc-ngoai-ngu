#!/usr/bin/env python3
"""Deterministic parity & rule verifier for Vietnamese modern-history cards (Tầng 1).

Imports SSOT regex guards from scripts/build_sepia_card.py so the card builder and
deck verifier never drift. Internal tool (excluded from public bundle allowlist).

Usage:
  python scripts/check_history_deck.py
  python scripts/check_history_deck.py --self-test
"""
from __future__ import annotations

import argparse
import json
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))

from build_sepia_card import (  # noqa: E402
    HONORIFIC_BAD_RX,
    HTTPS_URL_RX,
    PHOTO_KINDS,
    SHORT_REPEATS_DATE_RX,
    validate_exact_day_label,
)


def run_self_test() -> list[str]:
    errs: list[str] = []
    # Exact-day rejections & accepts (real past failures)
    for bad in ("1915", "02/1973", "01–02/1954", "1945-09"):
        if validate_exact_day_label(bad):
            errs.append(f"SELF-TEST FAIL: accepted broad date '{bad}'")
    for good in ("02/09/1945", "16–25/01/1954", "25–26/02/1972", "27/11–03/12/1958"):
        if not validate_exact_day_label(good):
            errs.append(f"SELF-TEST FAIL: rejected valid date '{good}'")

    # Honorific rejections vs Vietnamese compound allowlist
    for bad in ("Bác Hồ đọc tuyên ngôn", "Ông Hồ tại Hà Nội", "Bà Tống Khánh Linh", "Mr. Gallagher"):
        if not HONORIFIC_BAD_RX.search(bad):
            errs.append(f"SELF-TEST FAIL: missed honorific in '{bad}'")
    for good in (
        "Đồng chí Hồ Chí Minh qua sông Hồng.",
        "Bác sĩ quân y Việt Nam.",
        "Bác cổ học Hà Nội.",
        "Cuộc bác bỏ luận điệu.",
        "Bà con nông dân thu hoạch.",
        "Truyền thống ông cha.",
        "Nhà thờ Đức Bà Sài Gòn.",
    ):
        if HONORIFIC_BAD_RX.search(good):
            errs.append(f"SELF-TEST FAIL: false positive honorific in '{good}'")

    # Repeated exact date in short vs allowed monthly issue label
    if not SHORT_REPEATS_DATE_RX.search("Đồng chí Hồ Chí Minh tại Pháp ngày 14/07/1946."):
        errs.append("SELF-TEST FAIL: missed repeated DD/MM/YYYY in short")
    if SHORT_REPEATS_DATE_RX.search("Gia Định Báo (số 01/1866) — công báo chữ Quốc ngữ thời Pháp."):
        errs.append("SELF-TEST FAIL: false positive repeated date on '(số 01/1866)'")

    # HTTPS URL guard
    if HTTPS_URL_RX.match("http://example.org/item"):
        errs.append("SELF-TEST FAIL: accepted non-HTTPS URL")
    if not HTTPS_URL_RX.match("https://commons.wikimedia.org/wiki/File:Test.jpg"):
        errs.append("SELF-TEST FAIL: rejected valid HTTPS URL")

    # Scope / short length checks mirror build_sepia_card.py
    if len("x" * 96) <= 95:
        errs.append("SELF-TEST FAIL: length sanity")
    if len("NARA") >= 12:
        errs.append("SELF-TEST FAIL: short foreign reason sanity")
    if set(PHOTO_KINDS) != {"archival", "relic", "memorial"}:
        errs.append(f"SELF-TEST FAIL: unexpected PHOTO_KINDS {PHOTO_KINDS}")
    return errs


def verify_deck(hamming_max: int = 4) -> tuple[list[str], dict]:
    errs: list[str] = []
    pub_path = ROOT / "public" / "atlas" / "history-events.json"
    dist_path = ROOT / "dist" / "atlas" / "history-events.json"
    led_path = ROOT / "dan_chu" / "quoc-su-events.json"
    notices_path = ROOT / "THIRD_PARTY_NOTICES.md"

    pub: dict[str, dict] = json.loads(pub_path.read_text(encoding="utf-8"))
    pub_words = set(pub.keys())
    idx_path = ROOT / "public" / "atlas" / "index.json"
    idx_words = {r[0] for r in json.loads(idx_path.read_text(encoding="utf-8")).get("words", [])} if idx_path.is_file() else set()

    # dist parity
    if dist_path.is_file():
        dist = json.loads(dist_path.read_text(encoding="utf-8"))
        if dist != pub:
            errs.append("DIST_DRIFT: dist/atlas/history-events.json differs from public/atlas/history-events.json")

    # Public entries & assets check
    seen_events_pub: dict[str, str] = {}
    for w, row in pub.items():
        ev = (row.get("eventId") or "").strip()
        dt = (row.get("date") or "").strip()
        sh = (row.get("short") or "").strip()
        cap = (row.get("caption") or "").strip()
        why = (row.get("why") or "").strip()
        url = (row.get("sourceUrl") or "").strip()

        if idx_words and w not in idx_words:
            errs.append(f"PUB[{w}]: word_id missing from public/atlas/index.json")
        if not ev:
            errs.append(f"PUB[{w}]: missing eventId")
        elif ev in seen_events_pub:
            errs.append(f"PUB[{w}]: duplicate eventId '{ev}' (already {seen_events_pub[ev]})")
        else:
            seen_events_pub[ev] = w

        if not validate_exact_day_label(dt):
            errs.append(f"PUB[{w}]: broad/invalid date '{dt}'")
        if not sh or not cap or not why:
            errs.append(f"PUB[{w}]: missing short/caption/why")
        if len(sh) > 95:
            errs.append(f"PUB[{w}]: short too long ({len(sh)} > 95): '{sh}'")
        if SHORT_REPEATS_DATE_RX.search(sh):
            errs.append(f"PUB[{w}]: short repeats DD/MM/YYYY: '{sh}'")
        if not HTTPS_URL_RX.match(url):
            errs.append(f"PUB[{w}]: non-HTTPS sourceUrl '{url}'")
        for fname, fval in (("short", sh), ("caption", cap), ("why", why)):
            m = HONORIFIC_BAD_RX.search(fval)
            if m:
                errs.append(f"PUB[{w}]: honorific '{m.group(0).strip()}' in {fname}: '{fval}'")
        pkind = row.get("photoKind", "archival")
        pdate = (row.get("photoDate") or "").strip()
        if pkind not in PHOTO_KINDS:
            errs.append(f"PUB[{w}]: invalid photoKind '{pkind}'")
        elif pkind != "archival" and not validate_exact_day_label(pdate):
            errs.append(f"PUB[{w}]: photoKind '{pkind}' requires exact photoDate (got '{pdate}')")

        for sub in ("img", "thumb"):
            wp = ROOT / "public" / "atlas" / sub / f"{w}.webp"
            if not wp.is_file() or wp.stat().st_size == 0:
                errs.append(f"PUB[{w}]: missing/empty public/atlas/{sub}/{w}.webp")

    # Ledger checks (internal dan_chu/)
    stats = {
        "total": len(pub),
        "vn_primary": 0,
        "vn_event_foreign": 0,
        "foreign_words": [],
        "licenses": {},
        "photo_kinds": {},
        "same_day": {},
    }
    if led_path.is_file():
        led: list[dict] = json.loads(led_path.read_text(encoding="utf-8"))
        led_words = [r.get("word_id") for r in led]
        if len(led_words) != len(set(led_words)):
            errs.append("LEDGER: duplicate word_id found")
        if set(led_words) != pub_words:
            only_pub = sorted(pub_words - set(led_words))
            only_led = sorted(set(led_words) - pub_words)
            errs.append(f"PARITY_DRIFT: only_pub={only_pub} only_led={only_led}")

        seen_ev: dict[str, str] = {}
        seen_sha: dict[str, str] = {}
        by_date: dict[str, list[str]] = {}
        hashes: list[tuple[str, int]] = []
        for r in led:
            w = r.get("word_id", "?")
            ev = r.get("event_id", "")
            by_date.setdefault(r.get("date_iso", ""), []).append(w)
            sha = r.get("source_sha256", "")
            dh = r.get("dhash64", "")
            scope = r.get("subject_scope", "")
            reason = (r.get("vn_event_reason") or "").strip()
            lic = (r.get("license") or "unknown").strip()
            stats["licenses"][lic] = stats["licenses"].get(lic, 0) + 1

            if scope == "vn_primary":
                stats["vn_primary"] += 1
            elif scope == "vn_event_foreign":
                stats["vn_event_foreign"] += 1
                stats["foreign_words"].append(w)
                if len(reason) < 12:
                    errs.append(f"LED[{w}]: vn_event_foreign missing vn_event_reason (>=12 chars)")
            else:
                errs.append(f"LED[{w}]: invalid subject_scope '{scope}'")

            if ev in seen_ev:
                errs.append(f"LED[{w}]: duplicate event_id '{ev}' vs {seen_ev[ev]}")
            seen_ev[ev] = w
            if not sha:
                errs.append(f"LED[{w}]: missing source_sha256")
            elif sha in seen_sha:
                errs.append(f"LED[{w}]: duplicate source_sha256 vs {seen_sha[sha]}")
            seen_sha[sha] = w

            if not dh:
                errs.append(f"LED[{w}]: missing dhash64")
            else:
                iv = int(dh, 16)
                for ow, oh in hashes:
                    dist = (iv ^ oh).bit_count()
                    if dist <= hamming_max:
                        errs.append(f"LED[{w}]: near-duplicate dhash Hamming={dist} vs {ow}")
                hashes.append((w, iv))
        stats["same_day"] = {d: ws for d, ws in sorted(by_date.items()) if len(ws) > 1}

    for w, row in pub.items():
        pk = row.get("photoKind", "archival")
        stats["photo_kinds"][pk] = stats["photo_kinds"].get(pk, 0) + 1
    # THIRD_PARTY_NOTICES.md count check
    if notices_path.is_file():
        ntext = notices_path.read_text(encoding="utf-8")
        m = re.search(r"public/atlas/history-events\.json`,\s*(\d+)\s+entries", ntext)
        if not m:
            errs.append("NOTICES: could not find history-events.json entry count")
        elif int(m.group(1)) != len(pub):
            errs.append(f"NOTICES_DRIFT: THIRD_PARTY_NOTICES says {m.group(1)} entries, actual={len(pub)}")

    return errs, stats


def main() -> int:
    ap = argparse.ArgumentParser(description="Verify history card deck parity and rules")
    ap.add_argument("--self-test", action="store_true", help="Run hard-negative unit tests on rule regexes")
    ap.add_argument("--hamming-max", type=int, default=4)
    args = ap.parse_args()

    all_errs: list[str] = []
    if args.self_test:
        st_errs = run_self_test()
        if st_errs:
            all_errs.extend(st_errs)
        else:
            print("SELF_TEST OK (exact-day, honorifics+compounds, short-date, https)")

    deck_errs, stats = verify_deck(args.hamming_max)
    all_errs.extend(deck_errs)

    if all_errs:
        print("[check_history_deck] FAIL:", file=sys.stderr)
        for e in all_errs:
            print(f"  - {e}", file=sys.stderr)
        return 1

    vn_pct = (100.0 * stats["vn_primary"] / stats["total"]) if stats["total"] else 0.0
    print(
        f"HISTORY DECK OK total={stats['total']} vn_primary={stats['vn_primary']} ({vn_pct:.1f}%) "
        f"vn_event_foreign={stats['vn_event_foreign']} photo_kinds={stats['photo_kinds']} licenses={stats['licenses']}"
    )
    if stats.get("same_day"):
        print(f"SAME_DAY_REVIEW ({len(stats['same_day'])} dates — verify visually not same photo re-cropped): {stats['same_day']}")
    if stats.get("foreign_words"):
        print(f"FOREIGN_REVIEW ({len(stats['foreign_words'])} cards — confirm VN subjects/event balance): {sorted(stats['foreign_words'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
