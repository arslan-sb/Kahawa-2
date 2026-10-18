"""Extractor accuracy on the SYNTHETIC labelled eval set (data/eval_reports_sw.json).

Two inputs:  typed  = the script text (extractor alone)
             tts_asr = MMS-TTS synthetic audio -> Whisper -> extractor (synthetic voice, optimistic)
Two modes:   rules  = lexicon only;  rules+llm = Qwen fills missing crop/problem.
Safety metric: "confident wrong" = lexicon found evidence words but the problem is wrong
(those are the only cases that could auto-answer a farmer).
Usage: .venv/bin/python scripts/eval_extractor.py [--no-asr] [--no-llm]
"""
import argparse
import json
import os
import sys
from pathlib import Path

os.environ.setdefault("HF_HUB_OFFLINE", "1")
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from app import extract  # noqa: E402

AUDIO = ROOT / "data" / "demo_audio" / "eval"


def score(rows):
    n = len(rows)
    out = {"n": n}
    for k in ("problem", "crop", "location"):
        out[f"{k}_acc"] = round(sum(r["pred"][k] == r["gold"][k] for r in rows) / n, 3)
    real = [r for r in rows if r["gold"]["problem"] != "unknown_other"]
    lex = [r for r in rows if r["src"] in ("lexicon", "lexicon_fuzzy")]
    out["fuzzy_wrong"] = f"{sum(r['pred']['problem'] != r['gold']['problem'] for r in rows if r['src'] == 'lexicon_fuzzy')}/{sum(r['src'] == 'lexicon_fuzzy' for r in rows)}"
    out["problem_found_by_lexicon"] = f"{sum(r['src'] in ('lexicon', 'lexicon_fuzzy') for r in real)}/{len(real)}"
    out["confident_wrong"] = f"{sum(r['pred']['problem'] != r['gold']['problem'] for r in lex)}/{len(lex)}"
    out["unknown_sent_to_officer"] = (
        f"{sum(r['src'] not in ('lexicon', 'lexicon_fuzzy') for r in rows if r['gold']['problem'] == 'unknown_other')}"
        f"/{sum(r['gold']['problem'] == 'unknown_other' for r in rows)}")
    return out


def run(items, texts, use_llm):
    rows = []
    for it, text in zip(items, texts):
        ex = extract.extract(text, use_llm=use_llm)
        f = ex["fields"]
        pred = {"problem": f["problem"], "crop": f["crop"] if f["crop"] else "unknown", "location": f["location"]}
        gold = dict(it["gold"])
        gold.setdefault("location", None)
        rows.append({"id": it["id"], "text": text, "gold": gold, "pred": pred, "src": ex["source"]["problem"]})
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-asr", action="store_true")
    ap.add_argument("--no-llm", action="store_true")
    args = ap.parse_args()
    items = json.loads((ROOT / "data" / "eval_reports_sw.json").read_text(encoding="utf-8"))["reports"]

    inputs = {"typed": [it["text_sw"] for it in items]}
    if not args.no_asr:
        from app import asr
        hyp = []
        for it in items:
            wav = AUDIO / f"SYNTHETIC_{it['id']}.wav"
            hyp.append(asr.transcribe(str(wav))["transcript"] if wav.exists() else "")
        inputs["tts_asr"] = hyp

    results, details = {}, {}
    for name, texts in inputs.items():
        for mode in (["rules"] if args.no_llm else ["rules", "rules+llm"]):
            rows = run(items, texts, use_llm=(mode == "rules+llm"))
            results[f"{name} / {mode}"] = score(rows)
            details[f"{name} / {mode}"] = rows

    out_dir = ROOT / "docs" / "eval"
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "extractor_results.json").write_text(
        json.dumps({"summary": results, "rows": details}, ensure_ascii=False, indent=1), encoding="utf-8")

    cols = ["n", "problem_acc", "crop_acc", "location_acc", "problem_found_by_lexicon",
            "confident_wrong", "fuzzy_wrong", "unknown_sent_to_officer"]
    print("| input / mode | " + " | ".join(cols) + " |")
    print("|---" * (len(cols) + 1) + "|")
    for k, v in results.items():
        print(f"| {k} | " + " | ".join(str(v[c]) for c in cols) + " |")
    for k, rows in details.items():
        bad = [r for r in rows if r["pred"]["problem"] != r["gold"]["problem"]]
        print(f"\n{k}: {len(bad)} problem errors")
        for r in bad:
            print(f"  {r['id']} gold={r['gold']['problem']} pred={r['pred']['problem']} ({r['src']}) :: {r['text'][:80]}")


if __name__ == "__main__":
    main()
