"""Offline Swahili speech-to-text with faster-whisper (CPU, int8)."""
from app import offline  # noqa: F401  must precede faster_whisper (onnxruntime telemetry off)

import os

import av
import numpy as np
from faster_whisper import WhisperModel

_model = None

# Below these, the transcript is not trusted enough to auto-answer.
MIN_AVG_LOGPROB = -1.0
MAX_NO_SPEECH = 0.6


def load():
    global _model
    if _model is None:
        _model = WhisperModel(os.getenv("WHISPER_MODEL", "small"), device="cpu", compute_type="int8")
    return _model


def decode(path: str) -> np.ndarray:
    """16 kHz mono float32. Own decoder: faster-whisper 1.2.1's passes an arg PyAV 19 removed."""
    resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
    chunks = []
    with av.open(path) as c:
        for frame in c.decode(audio=0):
            for f in resampler.resample(frame):
                chunks.append(f.to_ndarray().reshape(-1))
        for f in resampler.resample(None):
            chunks.append(f.to_ndarray().reshape(-1))
    if not chunks:
        return np.zeros(0, dtype=np.float32)
    return np.concatenate(chunks).astype(np.float32) / 32768.0


# Language gate: only clearly-Swahili audio goes to the Swahili lexicon.
# Threshold chosen from measurements in docs/evidence.md (Swahili vs Luo/English clips).
MIN_SW_PROB = float(os.getenv("MIN_SW_PROB", "0.7"))
LANG_NAMES = {"sw": "Swahili", "en": "English", "sn": "Shona", "yo": "Yoruba", "so": "Somali",
              "ln": "Lingala", "fr": "French", "ar": "Arabic", "am": "Amharic", "hi": "Hindi",
              "pt": "Portuguese", "es": "Spanish", "de": "German", "zu": "Zulu", "ha": "Hausa"}


def detect_language(audio: np.ndarray) -> dict:
    lang, prob, allp = load().detect_language(audio, vad_filter=True, language_detection_segments=2)
    sw = dict(allp).get("sw", 0.0)
    return {
        "language": lang,
        "language_name": LANG_NAMES.get(lang, lang),
        "language_prob": round(prob, 3),
        "sw_prob": round(sw, 3),
        "top_languages": [[l, round(p, 3)] for l, p in allp[:3]],
        "lang_ok": lang == "sw" and sw >= MIN_SW_PROB,
    }


def transcribe(path: str) -> dict:
    audio = decode(path)
    lang = detect_language(audio) if len(audio) else {"lang_ok": False, "language": "none",
                                                       "language_name": "no speech", "sw_prob": 0.0}
    segments, info = load().transcribe(
        audio,
        # Swahili: force sw. Other language: let Whisper use what it heard (a hint for the officer only).
        language="sw" if lang["lang_ok"] else None,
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
    ok = bool(text) and avg_logprob > MIN_AVG_LOGPROB and no_speech < MAX_NO_SPEECH
    return {
        "transcript": text,
        "avg_logprob": round(avg_logprob, 3),
        "no_speech_prob": round(no_speech, 3),
        "duration_s": round(info.duration, 1),
        "asr_ok": ok,
        **lang,
    }
