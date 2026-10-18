#!/usr/bin/env python3
"""Luganda ASR comparison: WER / CER / real-time factor per model x source x audio (clean 16 kHz vs 8 kHz phone line).

Uses the app's own ASR code (app/asr.py), offline, on clips from data/external/manifest.jsonl (import_external.py).
  HF_HUB_OFFLINE=1 .venv/bin/python scripts/eval_asr_lg.py --n 50
  ... --models models/whisper-small-waxal-lug-ct2 models/whisper-small-luganda-ct2 --sources fleurs waxal salt

Home-field caveat (state it with the numbers): the WAXAL model was trained on WAXAL (other utterances, same
corpus); the allandclive model on FLEURS + Common Voice train splits. Each looks better on its own corpus.
Only test splits are used. Read speech / picture descriptions, NOT farm calls.
Outputs: docs/eval/asr_lg.csv (per clip) and docs/eval/asr_lg.md (summary table).
"""
import argparse
import csv
import json
import re
import sys
import time
import unicodedata
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from app import offline  # noqa: E402,F401
from app import asr  # noqa: E402
import jiwer  # noqa: E402

DEFAULT_MODELS = ["models/whisper-small-waxal-lug-ct2", "models/whisper-small-luganda-ct2"]


def normalize(t: str) -> str:
    """Lowercase, unify apostrophes (Luganda ng' / n'), drop other punctuation, collapse spaces."""
    t = unicodedata.normalize("NFKC", t or "").lower()
    t = re.sub(r"[‘’ʼ`´]", "'", t)
    t = "".join(" " if (unicodedata.category(ch).startswith(("P", "S")) and ch != "'") else ch for ch in t)
    return re.sub(r"\s+", " ", t).strip()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", nargs="+", default=DEFAULT_MODELS)
    ap.add_argument("--sources", nargs="+", default=["fleurs", "waxal", "salt"])
    ap.add_argument("--n", type=int, default=50, help="clips per source")
    ap.add_argument("--variants", nargs="+", default=["clean", "8k"])
    ap.add_argument("--language", default="", help="Whisper language token for the fine-tunes ('' = none)")
    a = ap.parse_args()

    man = ROOT / "data/external/manifest.jsonl"
    if not man.exists():
        sys.exit("no data/external/manifest.jsonl - run scripts/import_external.py first")
    rows = [json.loads(l) for l in man.read_text(encoding="utf-8").splitlines() if l.strip()]
    by_src = defaultdict(list)
    for r in rows:
        if r["split"] == "test" and r["source"] in a.sources:
            by_src[r["source"]].append(r)
    clips = [r for s in a.sources for r in by_src[s][:a.n]]
    print("clips:", {s: min(len(by_src[s]), a.n) for s in a.sources})

    out_csv = ROOT / "docs/eval/asr_lg.csv"
    out_csv.parent.mkdir(parents=True, exist_ok=True)
    results = []
    for m in a.models:
        try:
            asr.load(m)
        except Exception as e:
            print(f"!! skip {m}: {e}")
            continue
        for v in a.variants:
            for i, r in enumerate(clips, 1):
                path = ROOT / (r["path"] if v == "clean" else r["path_8k"])
                t0 = time.perf_counter()
                h = asr.transcribe(str(path), "lg", model=m, language=a.language or None)
                dt = time.perf_counter() - t0
                ref, hyp = normalize(r["transcript"]), normalize(h["transcript"])
                results.append({"model": m, "variant": v, "source": r["source"], "id": r["id"],
                                "duration_s": r["duration_s"], "seconds": round(dt, 2), "asr_ok": h["asr_ok"],
                                "avg_logprob": h["avg_logprob"], "ref": ref, "hyp": hyp})
                if i % 10 == 0:
                    print(f"  {Path(m).name} {v} {i}/{len(clips)}", flush=True)

    with open(out_csv, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(results[0]) if results else ["model"])
        w.writeheader()
        w.writerows(results)

    groups = defaultdict(list)
    for r in results:
        groups[(r["model"], r["variant"], r["source"])].append(r)
    lines = ["| Model | Audio | Source | Clips | WER | CER | RTF | Trusted (asr_ok) |", "|---|---|---|---|---|---|---|---|"]
    for (m, v, s), g in sorted(groups.items()):
        refs, hyps = [x["ref"] for x in g], [x["hyp"] or "" for x in g]
        wer, cer = jiwer.wer(refs, hyps), jiwer.cer(refs, hyps)
        rtf = sum(x["seconds"] for x in g) / max(1e-9, sum(x["duration_s"] for x in g))
        ok = sum(x["asr_ok"] for x in g) / len(g)
        lines.append(f"| {Path(m).name} | {'16 kHz' if v == 'clean' else '8 kHz phone line'} | {s} | {len(g)} | "
                     f"{wer * 100:.1f}% | {cer * 100:.1f}% | {rtf:.2f} | {ok * 100:.0f}% |")
    md = ("# Luganda ASR comparison\n\nTest splits only. Read speech (FLEURS, SALT) and picture descriptions (WAXAL), "
          "**not farm calls**. 8 kHz = simulated phone line (band-pass, no codec). Home-field caveat: the WAXAL model "
          "was trained on other WAXAL utterances, the allandclive model on FLEURS + Common Voice train splits.\n\n"
          + "\n".join(lines) + f"\n\nPer clip: `docs/eval/asr_lg.csv`. Language token: `{a.language or 'none'}`.\n")
    (ROOT / "docs/eval/asr_lg.md").write_text(md, encoding="utf-8")
    print(md)


if __name__ == "__main__":
    main()
