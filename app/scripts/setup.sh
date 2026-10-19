#!/usr/bin/env bash
# One-time setup (needs internet ONCE). Afterwards Field Voice runs fully offline.
#   ./scripts/setup.sh
set -euo pipefail
cd "$(dirname "$0")/.."

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }

say "1/4 Python virtual environment (.venv)"
if command -v uv >/dev/null; then
  [ -d .venv ] || uv venv --python 3.12 .venv
  uv pip install --python .venv/bin/python -r requirements.txt
else
  PY=$(command -v python3.12 || command -v python3)
  "$PY" -c 'import sys; assert sys.version_info >= (3, 10), "need Python 3.10+"'
  [ -d .venv ] || "$PY" -m venv .venv
  .venv/bin/python -m pip install --upgrade pip -q
  .venv/bin/python -m pip install -r requirements.txt
fi

say "2/4 Whisper small (int8, CPU) -> ~/.cache/huggingface (~470 MB)"
HF_HUB_OFFLINE=0 ORT_DISABLE_TELEMETRY=1 .venv/bin/python -c "
from faster_whisper import WhisperModel
WhisperModel('small', device='cpu', compute_type='int8')
print('whisper small: ok')"

say "3/4 Qwen2.5 1.5B via Ollama (~1 GB)"
if ! command -v ollama >/dev/null; then
  echo "Ollama is not installed. Install it from https://ollama.com/download, then re-run this script."
  exit 1
fi
if ! curl -s -m 3 http://127.0.0.1:11434/api/tags >/dev/null; then
  echo "Ollama is installed but not running. Start it with 'ollama serve' (or the desktop app), then re-run."
  exit 1
fi
ollama pull qwen2.5:1.5b

say "4/4 Offline self-check (no network used)"
HF_HUB_OFFLINE=1 ORT_DISABLE_TELEMETRY=1 .venv/bin/python -c "
from app import asr, extract
asr.load(asr.model_name('en'))
r = extract.extract('Ebikoola biriko obuwunga bwa kyenvu e Lukolo', use_llm=False, lang='lg')
assert r['fields']['problem'] == 'coffee_leaf_rust', r
print('English Whisper loads from disk: ok | Luganda word list: ok')
try:
    asr.load(asr.model_name('lg')); print('Luganda speech model: ok')
except asr.ModelMissing as e:
    print('Luganda speech model: MISSING ->', e)
    print('  run: ./scripts/setup_build.sh && .venv-build/bin/python scripts/convert_asr.py --only allandclive')"
curl -s http://127.0.0.1:11434/api/tags | grep -q 'qwen2.5:1.5b' && echo "qwen2.5:1.5b available locally: ok"

say "offline-ready"
echo "Start:  HF_HUB_OFFLINE=1 .venv/bin/uvicorn app.main:app --port 8000"
echo "Open:   http://localhost:8000/phone.html   and   http://localhost:8000/officer.html"
