#!/usr/bin/env bash
# Build-time environment (.venv-build): download datasets, convert ASR models, run ASR evals. Needs internet.
#   ./scripts/setup_build.sh
set -euo pipefail
cd "$(dirname "$0")/.."
[ -d .venv-build ] || uv venv --python 3.12 .venv-build
uv pip install --python .venv-build/bin/python torch --index-url https://download.pytorch.org/whl/cpu
uv pip install --python .venv-build/bin/python -r requirements-build.txt
.venv-build/bin/python -c "import datasets, transformers, ctranslate2, faster_whisper; print('build env ok')"
