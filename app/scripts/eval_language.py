"""ARCHIVED (Swahili hackathon build): the language gate was removed; the caller now picks the
language with a key press (app/callflow.py). Kept for the record of docs/evidence.md.

Language gate evaluation: is the call clearly Swahili?

Gate = Whisper's top language is 'sw' AND P(sw) >= threshold.
Measures, per threshold: Swahili wrongly rejected (-> extra officer calls) vs
non-Swahili wrongly accepted (-> Swahili lexicon run on another language).
Data (offline after download): FLEURS sw_ke / luo_ke (Dholuo, a Kenyan home language Whisper
does not support) / en_us test clips in data/fleurs, plus our SYNTHETIC MMS-TTS clips.
Usage: .venv/bin/python scripts/eval_language.py [--n 20]
"""
import sys
print('archived: Swahili language gate no longer exists (see docstring)'); sys.exit(0)
import argparse
import csv
import glob
import json
import os
import sys
from pathlib import Path

os.environ.setdefault("HF_HUB_OFFLINE", "1")
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from app import asr  # noqa: E402


def fleurs(lang, n):
    base = ROOT / "data" / "fleurs" / "data" / lang
    rows = list(csv.reader(open(base / "test.tsv", encoding="utf-8"), delimiter="\t"))
    files = [base / "audio" / "test" / r[1] for r in rows]
    return [str(f) for f in files if f.exists()][:n]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=20)
    args = ap.parse_args()
    sets = {
        "Swahili – FLEURS sw_ke (real speakers)": ("sw", fleurs("sw_ke", args.n)),
        "Swahili – SYNTHETIC MMS-TTS (D1-D5, E01-E30)": ("sw", sorted(glob.glob(str(ROOT / "data/demo_audio/**/SYNTHETIC_*.wav"), recursive=True))),
        "Dholuo – FLEURS luo_ke (real speakers)": ("other", fleurs("luo_ke", args.n)),
        "English – FLEURS en_us (real speakers)": ("other", fleurs("en_us", args.n)),
    }
    rows = []
    for name, (truth, files) in sets.items():
        for f in files:
            d = asr.detect_language(asr.decode(f))
            rows.append({"set": name, "truth": truth, "file": Path(f).name, **{k: d[k] for k in ("language", "language_prob", "sw_prob")}})
        got = [r for r in rows if r["set"] == name]
        top = {}
        for r in got:
            top[r["language"]] = top.get(r["language"], 0) + 1
        ps = sorted(r["sw_prob"] for r in got)
        print(f"{name}: n={len(got)} top-language counts={dict(sorted(top.items(), key=lambda x: -x[1]))} "
              f"P(sw) min={ps[0]:.2f} median={ps[len(ps)//2]:.2f} max={ps[-1]:.2f}")

    print("\n| threshold P(sw) >= | real Swahili rejected | synthetic Swahili rejected | Dholuo accepted | English accepted |")
    print("|---|---|---|---|---|")
    table = []
    for t in (0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9):
        def rate(prefix, accept):
            g = [r for r in rows if r["set"].startswith(prefix)]
            ok = [r for r in g if r["language"] == "sw" and r["sw_prob"] >= t]
            k = len(ok) if accept else len(g) - len(ok)
            return f"{k}/{len(g)}"
        line = [t, rate("Swahili – FLEURS", False), rate("Swahili – SYNTHETIC", False),
                rate("Dholuo", True), rate("English", True)]
        table.append(line)
        print("| " + " | ".join(str(x) for x in line) + " |")

    out = ROOT / "docs" / "eval" / "language_gate.json"
    out.write_text(json.dumps({"rows": rows, "table": table}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"\nper-clip results -> {out.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
