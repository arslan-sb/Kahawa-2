#!/usr/bin/env python3
"""Convert Luganda Whisper fine-tunes to CTranslate2 int8 for faster-whisper (build time, needs internet).

  .venv-build/bin/python scripts/convert_asr.py            # both candidates
  .venv-build/bin/python scripts/convert_asr.py --only waxal

Output: app/models/<name>-ct2/ (gitignored) with model.bin, tokenizer.json, preprocessor_config.json and
kahawa_model.json (source repo, licence, forced language token found in generation_config).
The tokenizer is saved locally so faster-whisper never tries to fetch one at runtime (offline rule).
"""
import argparse
import json
import os
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
os.environ["HF_HUB_OFFLINE"] = "0"
try:
    from dotenv import load_dotenv
    load_dotenv(ROOT / ".env")
except ImportError:
    pass

CANDIDATES = {
    # WAXAL Luganda: conversational speech, CC-BY-4.0. Card: WER 21.6 / CER 5.5 on WAXAL test (filtered). No language token.
    "waxal": ("waxal-benchmarking/whisper-small-waxal-lug", "whisper-small-waxal-lug-ct2", "CC-BY-4.0"),
    # Common Voice 16.1 + FLEURS read speech, Apache-2.0. No WER on the card. No forced language token.
    "allandclive": ("allandclive/whisper-small-luganda", "whisper-small-luganda-ct2", "Apache-2.0"),
}


def convert(repo, outname, licence):
    import ctranslate2
    from transformers import GenerationConfig, WhisperProcessor
    out = ROOT / "models" / outname
    out.parent.mkdir(parents=True, exist_ok=True)
    token = os.getenv("HF_TOKEN") or None
    print(f"== {repo} -> {out.relative_to(ROOT)}")
    ctranslate2.converters.TransformersConverter(repo, load_as_float16=False).convert(
        str(out), quantization="int8", force=True)
    proc = WhisperProcessor.from_pretrained(repo, token=token)
    proc.tokenizer.save_pretrained(out)          # writes tokenizer.json (fast tokenizer) + vocab files
    proc.feature_extractor.save_pretrained(out)  # preprocessor_config.json (n_mels etc.)
    lang_tok = None
    try:
        g = GenerationConfig.from_pretrained(repo, token=token)
        forced = getattr(g, "forced_decoder_ids", None) or []
        id2lang = {v: k for k, v in (getattr(g, "lang_to_id", None) or {}).items()}
        for pos, tid in forced:
            if pos == 1 and tid is not None:
                lang_tok = id2lang.get(tid, str(tid))
        lang_tok = lang_tok or getattr(g, "language", None)
    except Exception as e:
        print(f"   (no generation_config: {e})")
    meta = {"source_repo": repo, "licence": licence, "converted": date.today().isoformat(),
            "quantization": "int8", "forced_language_token": lang_tok,
            "set_KAHAWA_ASR_LG_LANGUAGE_to": (lang_tok or "").strip("<|>")}
    (out / "kahawa_model.json").write_text(json.dumps(meta, indent=2) + "\n")
    need = ["model.bin", "tokenizer.json", "preprocessor_config.json"]
    missing = [f for f in need if not (out / f).exists()]
    size = sum(f.stat().st_size for f in out.iterdir()) / 2**20
    print(f"   {size:.0f} MiB, forced language token: {lang_tok or 'none'}" + (f"  MISSING {missing}" if missing else "  ok"))
    return not missing


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", choices=list(CANDIDATES))
    a = ap.parse_args()
    ok = all(convert(*CANDIDATES[k]) for k in ([a.only] if a.only else CANDIDATES))
    sys.exit(0 if ok else 1)
