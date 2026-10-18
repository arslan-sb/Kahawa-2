# Kahawa / Field Voice - self-contained image (Cloud Run or any Docker host).
# Whisper small is baked in at build time, so the running container never downloads anything.
# Qwen (Ollama) is NOT in the image: USE_LLM=0. It only ever filled missing fields for the
# officer and never answered farmers (see docs/evidence.md), so the safety behaviour is unchanged.
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 HF_HOME=/models
WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

# Download Whisper small (int8, CPU) into the image (~470 MB). Needs internet at BUILD time only.
RUN python -c "from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8')"

COPY app ./app
COPY static ./static
COPY data ./data
COPY scripts ./scripts

# Runtime: offline, fresh synthetic demo DB on every start, no Ollama.
ENV HF_HUB_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 ORT_DISABLE_TELEMETRY=1 RESET_DB=1 USE_LLM=0 PORT=8080
EXPOSE 8080
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]
