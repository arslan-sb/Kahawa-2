"""Small audio helpers shared by the app and the build scripts (no network, numpy + PyAV only)."""
import wave
from pathlib import Path

import av
import numpy as np


def decode(src, rate: int = 16000) -> np.ndarray:
    """Any file/bytes PyAV can open -> mono float32 at `rate`."""
    resampler = av.AudioResampler(format="s16", layout="mono", rate=rate)
    chunks = []
    with av.open(src) as c:
        for frame in c.decode(audio=0):
            for f in resampler.resample(frame):
                chunks.append(f.to_ndarray().reshape(-1))
        for f in resampler.resample(None):
            chunks.append(f.to_ndarray().reshape(-1))
    if not chunks:
        return np.zeros(0, dtype=np.float32)
    return np.concatenate(chunks).astype(np.float32) / 32768.0


def write_wav(path, audio: np.ndarray, rate: int):
    pcm = (np.clip(audio, -1, 1) * 32767).astype(np.int16)
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())


def phone_line(audio16k: np.ndarray, low: float = 300.0, high: float = 3400.0) -> np.ndarray:
    """Simulate a narrow-band phone call: 8 kHz sample rate + 300-3400 Hz band-pass. Returns 8 kHz audio.
    Not a codec model (no AMR artefacts), so real calls will still be somewhat worse."""
    if not len(audio16k):
        return audio16k
    x = audio16k[::2].astype(np.float64)  # 16k -> 8k (band-pass below removes what would alias above 4 kHz)
    spec = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(len(x), d=1 / 8000)
    spec[(freqs < low) | (freqs > high)] = 0
    y = np.fft.irfft(spec, n=len(x))
    peak = float(np.max(np.abs(y))) or 1.0
    return (y / peak * min(0.9, float(np.max(np.abs(x))) or 0.9)).astype(np.float32)


def make_phone_line_copy(src: str, dst: str) -> str:
    write_wav(dst, phone_line(decode(src, 16000)), 8000)
    return dst
