#!/usr/bin/env python3
"""Check the language double-check (app/asr.py): P(English) from the stock multilingual Whisper (the English model).
  HF_HUB_OFFLINE=1 .venv/bin/python scripts/eval_lang_check.py --n 100
Luganda clips: data/external manifest (test splits), clean and 8 kHz. English clips: any audio given with --en
(default: web calls in data/calls that were recorded under English, plus files you list).
Prints how many would be switched WRONGLY at the current thresholds (KAHAWA_EN_SWITCH / KAHAWA_LG_SWITCH)."""
import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from app import offline  # noqa: E402,F401
from app import asr  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=100, help="Luganda clips per variant")
    ap.add_argument("--en", nargs="*", default=[], help="English audio files")
    a = ap.parse_args()
    rows = [json.loads(l) for l in (ROOT / "data/external/manifest.jsonl").read_text().splitlines() if l.strip()]
    rows = [r for r in rows if r["split"] == "test"][:: max(1, len(rows) // a.n)][: a.n]
    print(f"thresholds: pressed Luganda -> English if P(en) >= {asr.EN_SWITCH}; pressed English -> Luganda if P(en) < {asr.LG_SWITCH}")
    for variant in ("path", "path_8k"):
        ps = [asr.english_probability(asr.decode(str(ROOT / r[variant]))) for r in rows]
        ps = [p for p in ps if p is not None]
        wrong = sum(p >= asr.EN_SWITCH for p in ps)
        ps.sort()
        print(f"Luganda {'16 kHz' if variant == 'path' else '8 kHz'}: {len(ps)} clips, P(en) median {ps[len(ps)//2]:.3f}, "
              f"max {ps[-1]:.3f} -> wrongly switched to English: {wrong}")
    for f in a.en:
        p = asr.english_probability(asr.decode(f))
        print(f"English {f}: P(en) {p} -> {'stays English' if p is not None and p >= asr.LG_SWITCH else 'WRONGLY switched to Luganda'}"
              f" | pressed Luganda by mistake -> {'switched to English' if p is not None and p >= asr.EN_SWITCH else 'NOT caught'}")


if __name__ == "__main__":
    main()
