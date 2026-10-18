"""Offline guard: import this FIRST, before faster_whisper / onnxruntime.

onnxruntime >= 1.29 ships Microsoft OneDS telemetry: after the first Silero VAD session
(faster-whisper vad_filter=True) a native thread uploads ~2.3 KB to
mobile.events.data.microsoft.com over TLS. Python audit hooks cannot see it.
ORT_DISABLE_TELEMETRY=1 set before onnxruntime is imported stops it (0 outbound connects);
disable_telemetry_events() alone does not. Proof: docs/eval/egress_before.md.
Second layer: requirements.txt pins onnxruntime<1.29 (no collector in those builds).
"""
import os
import sys

# Rule is "no cloud calls ever": telemetry switches are forced, not defaulted.
os.environ["ORT_DISABLE_TELEMETRY"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
os.environ["DO_NOT_TRACK"] = "1"
# app/.env (gitignored) fills in config; real environment variables win. No network involved.
try:
    from dotenv import load_dotenv

    load_dotenv(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env"), override=False)
except ImportError:
    pass

# Defaulted only: scripts/setup.sh sets HF_HUB_OFFLINE=0 once to download Whisper.
os.environ.setdefault("HF_HUB_OFFLINE", "1")

if "onnxruntime" in sys.modules:
    print("WARNING app.offline: onnxruntime was imported before app.offline; "
          "its telemetry may NOT be disabled. Import app.offline first.", file=sys.stderr)

try:  # second layer, harmless if onnxruntime is absent or the API changes
    import onnxruntime

    onnxruntime.disable_telemetry_events()
except Exception:
    pass
