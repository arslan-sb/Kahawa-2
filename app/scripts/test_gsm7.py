#!/usr/bin/env python3
"""Every text that can be sent by SMS must be GSM-7 (basic + extension table) and fit in <= 2 segments.
One non-GSM character (e.g. Luganda 'ŋ', curly quotes ’ “) switches the whole SMS to UCS-2: 70 chars per segment.
    cd app && .venv/bin/python scripts/test_gsm7.py
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
GSM7_BASIC = set("@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà")
GSM7_EXT = set("^{}\\[~]|€\f")  # each counts as 2 septets
MAX_SEGMENTS = 2


def septets(t: str) -> int:
    return sum(2 if ch in GSM7_EXT else 1 for ch in t)


def segments(t: str) -> int:
    n = septets(t)
    return 1 if n <= 160 else -(-n // 153)


def check_text(label, t, failed):
    bad = sorted({ch for ch in t if ch not in GSM7_BASIC and ch not in GSM7_EXT})
    if bad:
        failed.append(f"{label}: non-GSM-7 characters {bad!r}")
    elif segments(t) > MAX_SEGMENTS:
        failed.append(f"{label}: {septets(t)} septets = {segments(t)} segments (max {MAX_SEGMENTS})")
    else:
        print(f"ok {label}: {septets(t)} septets, {segments(t)} segment(s)")


def main():
    failed = []
    from app.infographic import CODE_FOR
    for a in json.loads((ROOT / "data/answers.json").read_text(encoding="utf-8")):
        check_text(f"{a['id']} text_local", a["text_local"], failed)
        check_text(f"{a['id']} text_en", a["text_en"], failed)
        if a["kind"] == "advice" and a["problem"] in CODE_FOR:  # + picture link for phones that open links (T3)
            for base in ("http://localhost:8000", "https://app.kahawa.site"):
                url = f"{base}/i/{CODE_FOR[a['problem']]}"
                check_text(f"{a['id']} text_local + link ({base})", a["text_local"] + f" Ebifaananyi: {url}", failed)
                check_text(f"{a['id']} text_en + link ({base})", a["text_en"] + f" Pictures: {url}", failed)
    from app.pipeline import FAILSAFE_LOCAL
    for lang, t in FAILSAFE_LOCAL.items():
        check_text(f"failsafe {lang}", t, failed)
    for f in failed:
        print("FAIL", f)
    print(f"test_gsm7: {len(failed)} failed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
