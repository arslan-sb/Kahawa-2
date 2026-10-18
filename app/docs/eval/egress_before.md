# Outbound network egress – before fix (2026-10-12)

## Method
- Host: Dell Latitude, Wi-Fi ON (so attempts are visible), Linux, Python 3.12.13 (uv-managed).
- Venvs (both rebuilt 2026-10-12 from `requirements.txt` with uv, unpinned): onnxruntime **1.31.0**, faster-whisper 1.2.1,
  ctranslate2 4.8.2, huggingface-hub 2.2.0, av 19.0.1, numpy 2.5.4. (The NEW venv previously held onnxruntime 1.30.0 /
  huggingface-hub 1.33.0; its python symlink was broken, so it was rebuilt.)
- Server: `HF_HUB_OFFLINE=1 RESET_DB=1 uvicorn app.main:app --host 127.0.0.1 --port 8021|8022` under
  `strace -f -tt -k -e trace=connect,sendto,sendmsg,sendmmsg`, plus `ss -tnp` polled every 0.2 s.
- Steps (timestamped): `scripts/smoke.sh` section by section (text only, no audio), consent, demo clips D1–D5
  (`data/demo_audio/SYNTHETIC_D*.wav`, audio → faster-whisper with `vad_filter=True`), then 60 s idle.
- Counted: every connect()/DNS query to a non-loopback destination, including failed/in-progress ones.
- rDNS: `getent hosts` and `dig -x` returned nothing for all IPs below. Forward DNS of the queried name today:
  `mobile.events.data.microsoft.com` → CNAME `mobile.events.data.trafficmanager.net` → `onedscolprd*.cloudapp.azure.com` (Azure).

## NEW – kahawa-platform/app (port 8021)
| time | step | tid | dest | port | result | library (stack) | DNS name | rDNS |
|---|---|---|---|---|---|---|---|---|
| 22:56:03.599/.613 | D2 (9.1 s after D1 = first VAD use) | 51938/51937 | 127.0.0.53 | 53 | A + AAAA query sent | libc getaddrinfo ← onnxruntime_pybind11_state.so (bg thread) | mobile.events.data.microsoft.com | – |
| 22:56:03.645 | D2 | 51936 | 20.184.175.4 | 443 | EINPROGRESS → TLS established, 2309 B sent | onnxruntime_pybind11_state.so (std::thread bg worker) | mobile.events.data.microsoft.com | none |

Total: 1 outbound TCP connect, 2 DNS queries. Smoke sections 0–6, D1, D3–D5 and the 60 s idle: none.
All other connects were loopback (Ollama 127.0.0.1:11434) or nscd (absent).

## OLD – field-voice-old 61cd187 (port 8022)
| time | step | tid | dest | port | result | library (stack) | DNS name | rDNS |
|---|---|---|---|---|---|---|---|---|
| 22:58:46.031/.044 | D3 (9.1 s after D1) | 55281/55280 | 127.0.0.53 | 53 | A + AAAA query sent | libc getaddrinfo ← onnxruntime_pybind11_state.so | mobile.events.data.microsoft.com | – |
| 22:58:46.148 | D3 | 55279 | 52.168.117.175 | 443 | EINPROGRESS → TLS established, 2309 B sent | onnxruntime_pybind11_state.so | mobile.events.data.microsoft.com | none |
| 22:58:46.844 | D3 | 55338/55337 | 127.0.0.53 | 53 | A + AAAA query sent | libc getaddrinfo ← onnxruntime_pybind11_state.so | mobile.events.data.microsoft.com | – |
| 22:58:46.886 | D3 | 55336 | 52.168.117.175 | 443 | EINPROGRESS → TLS established, 2309 B sent | onnxruntime_pybind11_state.so | mobile.events.data.microsoft.com | none |

Total: 2 outbound TCP connects, 4 DNS queries. OLD behaves the same as NEW (same onnxruntime build).

## Source
- `onnxruntime_pybind11_state.so` (1.29.0+) contains a OneDS/1DS telemetry client: collector
  `https://mobile.events.data.microsoft.com/OneCollector/1.0`, an embedded libcurl/OpenSSL, CI detection
  (`GITHUB_ACTIONS`, `TF_BUILD`, ...), env var `ORT_DISABLE_TELEMETRY`, and an offline queue
  `~/.cache/Microsoft/DeveloperTools/.onnxruntime/onnxruntime.db` (SQLite `events` table) + `deviceid`.
- Trigger: the first onnxruntime InferenceSession (faster-whisper Silero VAD, `vad_filter=True`); upload ≈ 9 s later
  from a native background thread. smoke.sh is text-only and does not load onnxruntime.
- Static check of wheels (strings): collector URL / `ORT_DISABLE_TELEMETRY` absent in 1.20.1, 1.22.1, 1.23.2, 1.24.4,
  1.25.1, 1.26.0, 1.27.0, 1.28.0; present in 1.29.0, 1.30.0, 1.31.0.

## Minimal repro (`repro.py`, scratch)
Import onnxruntime + faster_whisper, run `faster_whisper.vad.get_speech_timestamps` on SYNTHETIC_D1.wav 3× in the main
thread, 3× in a second thread, then once every 5 s for 60 s; `strace -f -e trace=connect,sendto`.
Baseline (1.31.0, two runs): 2 and 2 outbound connects to 443 (20.42.73.31/.26; 104.46.162.231), 4 DNS queries each.

## Candidate fixes (same repro, 60 s each)
| fix | ORT | outbound connects before → after | DNS queries before → after |
|---|---|---|---|
| a) `onnxruntime.disable_telemetry_events()` before any session | 1.31.0 | 2 → **1** (not fixed) | 4 → 2 |
| a) same | 1.30.0 | 12 → **6** (not fixed) | 12 → 6 |
| b) env `ORT_DISABLE_TELEMETRY=1` (shell, before start) | 1.31.0 | 2 → **0** (2 runs) | 4 → 0 |
| b) `os.environ["ORT_DISABLE_TELEMETRY"]="1"` in Python before `import onnxruntime` | 1.31.0 | 2 → **0** | 4 → 0 |
| a)+b) together | 1.31.0 | 2 → 0 | 4 → 0 |
| b) env `ORT_DISABLE_TELEMETRY=1` | 1.30.0 | 12 → **0** | 12 → 0 |
| c) pin onnxruntime 1.28.0 (no env) | 1.28.0 | 0 | 0 |
| c) pin 1.22.1 / 1.20.1 (no env) | – | 0 / 0 | 0 / 0 |
| b) env on the full server journey (smoke + D1–D5 + 60 s idle) | 1.31.0 | NEW 1 → **0**, OLD 2 → **0** | 2 → 0, 4 → 0 |

With `ORT_DISABLE_TELEMETRY=1` the offline queue `onnxruntime.db` was not modified (mtime unchanged).
