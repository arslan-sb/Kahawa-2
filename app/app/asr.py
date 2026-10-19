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


# ---- language double-check: a wrong key press (or an English-speaking farmer who pressed 1) must not ruin the call.
# The stock multilingual Whisper (the English model) knows English well and has no Luganda, so we only ask it one
# question: "is this clearly English?". Thresholds from scripts/eval_lang_check.py; KAHAWA_LANG_CHECK=0 turns it off.
LANG_CHECK = os.getenv("KAHAWA_LANG_CHECK", "1") == "1"
EN_SWITCH = float(os.getenv("KAHAWA_EN_SWITCH", "0.8"))   # pressed Luganda, P(English) >= this -> English model
LG_SWITCH = float(os.getenv("KAHAWA_LG_SWITCH", "0.2"))   # pressed English, P(English) <  this -> Luganda model


def speech_language(chosen: str, p_en: float | None) -> str:
    """Which model to use, given the caller's key and the detector's P(English). Pure function (tested)."""
    if p_en is None or chosen not in ("lg", "en"):
        return chosen
    if chosen == "lg" and p_en >= EN_SWITCH:
        return "en"
    if chosen == "en" and p_en < LG_SWITCH:
        return "lg"
    return chosen


def english_probability(audio: np.ndarray) -> float | None:
    try:
        _, _, allp = load(model_name("en")).detect_language(audio, vad_filter=True, language_detection_segments=2)
        return round(dict(allp).get("en", 0.0), 3)
    except Exception:
        return None  # English model missing: no check, use the key the caller pressed


def transcribe(path: str, lang: str = "lg", model: str | None = None, language="__default__", check=None) -> dict:
    a = decode(path)
    p_en = english_probability(a) if (LANG_CHECK if check is None else check) and model is None and lang in ("lg", "en") else None
    speech = speech_language(lang, p_en)
    name = model or model_name(speech)
    token = language_token(speech) if language == "__default__" else language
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
        "lang": lang,                      # what the caller pressed (SMS language)
        "speech_lang": speech,             # what was transcribed / matched (may differ after the check)
        "p_en": p_en,
        "lang_switched": speech != lang,
        "language": speech,
        "language_name": LANG_NAMES.get(speech, speech),
        "language_token": token,
        "lang_ok": True,  # language chosen by the caller, not detected
    }
