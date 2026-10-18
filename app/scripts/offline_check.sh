#!/usr/bin/env bash
# Offline proof: run with Wi-Fi OFF. Starts a FRESH server on :8001 (models load from local disk),
# runs the smoke test + one real audio clip + one Qwen call, and logs everything.
# Usage:  nmcli radio wifi off; ./scripts/offline_check.sh; nmcli radio wifi on
cd "$(dirname "$0")/.."
LOG=docs/eval/offline_check.log
PORT=8001
exec > >(tee "$LOG") 2>&1

echo "=== Offline check $(date '+%F %T')"
echo "--- network state"
nmcli radio wifi
ip route | grep default || echo "no default route"
if curl -s -m 5 -o /dev/null https://huggingface.co; then
  echo "!!! INTERNET REACHABLE - this is NOT an offline run. Turn Wi-Fi off and retry."; exit 1
fi
echo "internet: unreachable (OK)"

echo "--- starting fresh server on :$PORT (HF_HUB_OFFLINE=1, new DB)"
HF_HUB_OFFLINE=1 RESET_DB=1 .venv/bin/uvicorn app.main:app --port $PORT > /tmp/fieldvoice_offline_server.log 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null' EXIT
for i in $(seq 1 60); do curl -s localhost:$PORT/health >/dev/null && break; sleep 1; done
curl -s localhost:$PORT/health || { echo "!!! server did not start"; tail -20 /tmp/fieldvoice_offline_server.log; exit 1; }
echo

echo "--- smoke test"
B=http://localhost:$PORT ./scripts/smoke.sh || echo "!!! smoke test FAILED"

echo "--- real audio: SYNTHETIC_D1.wav through Whisper (offline)"
curl -s -X POST localhost:$PORT/api/admin/reset >/dev/null
curl -s -H 'content-type: application/json' -d '{"farmer_id":"F001"}' localhost:$PORT/api/call/consent >/dev/null
curl -s -F farmer_id=F001 -F audio=@data/demo_audio/SYNTHETIC_D1.wav localhost:$PORT/api/call/report \
  | python3 -c "import json,sys; d=json.load(sys.stdin); print('transcript:', d['asr']['transcript']); print('problem:', d['fields']['problem'], '| needs_confirmation:', d.get('needs_confirmation'), '| failsafe:', d['failsafe'])"

echo "--- local Qwen (Ollama) fills a missing crop"
curl -s -F farmer_id=F001 -F 'text=Mimea yangu ina shida, majani yanaanguka.' localhost:$PORT/api/call/report \
  | python3 -c "import json,sys; d=json.load(sys.stdin); print('crop:', d['fields']['crop'], '(source:', d['source']['crop'] + ')', '| failsafe:', d['failsafe'])"

echo "=== done $(date '+%T') - log saved to $LOG"
