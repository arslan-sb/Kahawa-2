"""Offline ASR baseline: FLEURS sw_ke test (read speech), first N clips.

Uses the app's own ASR (app/asr.py) so the numbers match production settings.
Read-speech baseline, NOT farm-call accuracy.

Run from repo root:
    HF_HUB_OFFLINE=1 .venv/bin/python scripts/eval_fleurs_sw.py --n 20
"""
import os

os.environ["HF_HUB_OFFLINE"] = "1"

import argparse
import csv
import re
import sys
import time
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import jiwer  # noqa: E402

from app import asr  # noqa: E402

FLEURS = ROOT / "data/fleurs/data/sw_ke"
OUT = ROOT / "docs/eval/fleurs_sw_ke_test20.csv"


def normalize(text: str) -> str:
    """Lowercase, strip punctuation, collapse whitespace (applied to ref and hyp alike)."""
    text = unicodedata.normalize("NFKC", text).lower()
    text = "".join(" " if unicodedata.category(ch).startswith(("P", "S")) else ch for ch in text)
    return re.sub(r"\s+", " ", text).strip()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=20)
    ap.add_argument("--out", default=str(OUT))
    args = ap.parse_args()

    rows = []
    with open(FLEURS / "test.tsv", encoding="utf-8") as f:
        for line in f:
            cols = line.rstrip("\n").split("\t")
            rows.append((cols[0], cols[1], cols[3]))
            if len(rows) >= args.n:
                break

    asr.load(asr.model_name("sw"))  # load model once, outside the timing
    refs, hyps, results = [], [], []
    total_audio = total_proc = 0.0
    for i, (cid, wav, ref_norm) in enumerate(rows, 1):
        path = FLEURS / "audio/test" / wav
        t0 = time.perf_counter()
        r = asr.transcribe(str(path), "sw")
        dt = time.perf_counter() - t0
        ref, hyp = normalize(ref_norm), normalize(r["transcript"])
        w = jiwer.wer(ref, hyp) if hyp else 1.0
        refs.append(ref)
        hyps.append(hyp)
        total_audio += r["duration_s"]
        total_proc += dt
        results.append({"id": cid, "duration_s": r["duration_s"], "seconds": round(dt, 2),
                        "wer": round(w, 3), "ref": ref, "hyp": hyp})
        print(f"[{i:2d}/{len(rows)}] id={cid} dur={r['duration_s']:.1f}s proc={dt:.1f}s wer={w:.2f}", flush=True)

    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    with open(args.out, "w", newline="", encoding="utf-8") as f:
        wr = csv.DictWriter(f, fieldnames=["id", "duration_s", "seconds", "wer", "ref", "hyp"])
        wr.writeheader()
        wr.writerows(results)

    wer = jiwer.wer(refs, hyps)
    cer = jiwer.cer(refs, hyps)
    rtfs = [r["seconds"] / r["duration_s"] for r in results if r["duration_s"] > 0]
    print("\n=== FLEURS sw_ke test (read speech) — NOT farm-call accuracy ===")
    print(f"clips            : {len(results)}")
    print(f"audio total      : {total_audio:.1f} s")
    print(f"processing total : {total_proc:.1f} s")
    print(f"corpus WER       : {wer:.3f} ({wer*100:.1f}%)")
    print(f"corpus CER       : {cer:.3f} ({cer*100:.1f}%)")
    print(f"mean RTF         : {sum(rtfs)/len(rtfs):.3f} (processing time / audio duration)")
    print(f"per-clip CSV     : {Path(args.out).relative_to(ROOT) if Path(args.out).is_relative_to(ROOT) else args.out}")


if __name__ == "__main__":
    main()
