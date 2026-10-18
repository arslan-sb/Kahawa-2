"""Build-time only: generate SYNTHETIC Swahili demo/eval audio with Meta MMS-TTS.

Run (from repo root):
    HF_HUB_OFFLINE=1 .venv-tts/bin/python scripts/make_demo_audio.py

Model: facebook/mms-tts-swh (CC-BY-NC-4.0). Not a real farmer's voice.
Output: data/demo_audio/SYNTHETIC_D*.wav and data/demo_audio/eval/SYNTHETIC_E*.wav,
16 kHz mono int16.
"""
import json
import time
from math import gcd
from pathlib import Path

import numpy as np
import torch
from scipy.io import wavfile
from scipy.signal import resample_poly
from transformers import AutoTokenizer, VitsModel

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = DATA / "demo_audio"
OUT_EVAL = OUT / "eval"
MODEL_ID = "facebook/mms-tts-swh"
TARGET_SR = 16000
SEED = 1234
SPEAKING_RATE = 0.8  # slower than default (1.0): Whisper transcribed key words better in a D1-D5 check

README = """# SYNTHETIC demo audio

SYNTHETIC — generated with Meta MMS-TTS (facebook/mms-tts-swh, CC-BY-NC-4.0) from team-written scripts.
Not a real farmer's voice. Used only to test/demo the pipeline offline; nobody on the team speaks Swahili natively.

Regenerate: `HF_HUB_OFFLINE=1 .venv-tts/bin/python scripts/make_demo_audio.py`
Format: 16 kHz, mono, int16 WAV. Fixed seed ({seed}), speaking_rate {rate}.
Scripts: `data/demo_scripts_sw.json` (D*), `data/eval_reports_sw.json` (E*).

## Files
{files}
"""


def synth(model, tok, text: str) -> np.ndarray:
    inputs = tok(text.lower(), return_tensors="pt")
    with torch.no_grad():
        wav = model(**inputs).waveform[0].cpu().numpy()
    sr = model.config.sampling_rate
    g = gcd(sr, TARGET_SR)
    wav = resample_poly(wav, TARGET_SR // g, sr // g)
    peak = float(np.max(np.abs(wav))) or 1.0
    wav = wav / peak * 0.9
    return (wav * 32767).astype(np.int16)


def main():
    torch.manual_seed(SEED)
    t0 = time.time()
    tok = AutoTokenizer.from_pretrained(MODEL_ID)
    model = VitsModel.from_pretrained(MODEL_ID).eval()
    model.speaking_rate = SPEAKING_RATE
    print(f"model loaded in {time.time() - t0:.1f}s (native sr {model.config.sampling_rate})")

    demos = json.loads((DATA / "demo_scripts_sw.json").read_text())
    evals = json.loads((DATA / "eval_reports_sw.json").read_text())["reports"]
    OUT_EVAL.mkdir(parents=True, exist_ok=True)

    lines = []
    jobs = [(OUT / f"SYNTHETIC_{d['id']}.wav", d) for d in demos] + \
           [(OUT_EVAL / f"SYNTHETIC_{e['id']}.wav", e) for e in evals]
    for path, item in jobs:
        torch.manual_seed(SEED)  # same seed per clip -> each file reproducible on its own
        t = time.time()
        pcm = synth(model, tok, item["text_sw"])
        wavfile.write(path, TARGET_SR, pcm)
        rel = path.relative_to(OUT)
        dur = len(pcm) / TARGET_SR
        print(f"{rel}: {dur:.1f}s audio, {time.time() - t:.1f}s")
        lines.append(f"- `{rel}` ({dur:.1f}s) — {item['text_sw']}")

    (OUT / "README.md").write_text(README.format(seed=SEED, rate=SPEAKING_RATE, files="\n".join(lines)))
    print(f"done: {len(jobs)} files in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
