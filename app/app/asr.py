"""Offline speech-to-text with faster-whisper (CPU, int8). One model per call language.

The language comes from the caller's key press (1 Luganda / 2 English), so there is no language detection
gate any more (the Swahili gate of the hackathon build is gone). The confidence gate stays: below it the
transcript is not trusted enough to auto-answer.

Models (env, see .env.example):
  KAHAWA_ASR_LG  Luganda: path to a CTranslate2 dir (scripts/convert_asr.sh) or a model name
  KAHAWA_ASR_EN  English: faster-whisper name, default "small"
  KAHAWA_ASR_LG_LANGUAGE  Whisper language token for the Luganda fine-tune; empty = none/auto.
                          Luganda is not a stock Whisper language; the fine-tunes we use were trained without one.
"""
from app import offline  # noqa: F401  must precede faster_whisper (onnxruntime telemetry off)

import os
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel

from app import audio as au

APP_DIR = Path(__file__).resolve().parent.parent
MIN_AVG_LOGPROB = float(os.getenv("MIN_AVG_LOGPROB", "-1.0"))
MAX_NO_SPEECH = float(os.getenv("MAX_NO_SPEECH", "0.6"))
# Per-language override (Luganda: -0.5, chosen from per-clip WER vs confidence in docs/eval/asr_lg.csv)
MIN_AVG_LOGPROB_BY_LANG = {"lg": float(os.getenv("MIN_AVG_LOGPROB_LG", "-0.5"))}
LANG_NAMES = {"lg": "Luganda", "en": "English", "sw": "Swahili"}
_models: dict = {}


class ModelMissing(RuntimeError):
    pass


def model_name(lang: str) -> str:
    if lang == "lg":
        return os.getenv("KAHAWA_ASR_LG", "models/whisper-small-luganda-ct2")  # chosen in docs/eval/asr_lg.md
    if lang == "en":
        return os.getenv("KAHAWA_ASR_EN", "small")
    return os.getenv("WHISPER_MODEL", "small")  # sw: archived hackathon build


def language_token(lang: str):
    if lang == "lg":
        return os.getenv("KAHAWA_ASR_LG_LANGUAGE") or None
    return lang  # "en", "sw": stock Whisper languages


def _resolve(name: str) -> str:
    """Relative paths are relative to app/. Anything without a slash is a faster-whisper model name."""
    if "/" in name and not name.startswith(("Systran/", "openai/")):
        p = Path(name) if Path(name).is_absolute() else APP_DIR / name
        if not (p / "model.bin").exists():
            raise ModelMissing(f"speech model not installed: {p} (run scripts/convert_asr.sh)")
        return str(p)
    return name


def load(name: str | None = None):
    name = name or model_name(os.getenv("KAHAWA_DEFAULT_LANG", "lg"))
    if name not in _models:
        _models[name] = WhisperModel(_resolve(name), device="cpu", compute_type="int8")
    return _models[name]


def decode(path: str) -> np.ndarray:
    """16 kHz mono float32. Own decoder: faster-whisper 1.2.1's passes an arg PyAV 19 removed."""
    return au.decode(path, 16000)


def transcribe(path: str, lang: str = "lg", model: str | None = None, language="__default__") -> dict:
    name = model or model_name(lang)
    token = language_token(lang) if language == "__default__" else language
    a = decode(path)
    segments, info = load(name).transcribe(
        a,
        language=token,
        task="transcribe",
        beam_size=3,
        vad_filter=True,
        condition_on_previous_text=False,
    )
    segs = list(segments)
    text = " ".join(s.text.strip() for s in segs).strip()
    if segs:
        avg_logprob = sum(s.avg_logprob for s in segs) / len(segs)
        no_speech = max(s.no_speech_prob for s in segs)
    else:
        avg_logprob, no_speech = -99.0, 1.0
    ok = bool(text) and avg_logprob > MIN_AVG_LOGPROB_BY_LANG.get(lang, MIN_AVG_LOGPROB) and no_speech < MAX_NO_SPEECH
    return {
        "transcript": text,
        "avg_logprob": round(avg_logprob, 3),
        "no_speech_prob": round(no_speech, 3),
        "duration_s": round(info.duration, 1),
        "asr_ok": ok,
        "asr_model": name,
        "lang": lang,
        "language": lang,
        "language_name": LANG_NAMES.get(lang, lang),
        "language_token": token,
        "lang_ok": True,  # language chosen by the caller, not detected
    }
