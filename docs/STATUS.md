# Kahawa platform – status report

As of 2026-10-12, `main` @ 9c2ad87. Factual snapshot for planning. Paths are relative to the repo root.

## 1. Repo map

| Path | What it is |
|---|---|
| `CLAUDE.md` | Project rules: offline hard rule, MVP, API contract, repo rules |
| `README.md`, `LICENSE` | Repo overview; proprietary licence (all rights reserved) |
| `landing/index.html` | Landing page for kahawa.site (static HTML/CSS + ~0.7 KB inline JS, no build) |
| `landing/img/` | `hero.webp`, `hero-800.webp`, `og-image.jpg` (1200×630) |
| `docs/sources.md` | Citations for figures used on the landing page |
| `app/` | Core imported from 3xpp/kahawa@d020baf (MIT, `app/LICENSE-MIT`). Run everything from here |
| `app/app/` | FastAPI backend: `main.py` (routes), `asr.py`, `extract.py`, `pipeline.py`, `db.py` (878 lines) |
| `app/static/` | Plain-HTML UI served by the backend: `phone.html`, `officer.html`, `demo.html`, `index.html` |
| `app/web/` | Next.js 16 / React 19 UI (`/phone`, `/officer`, `/demo`), proxies `/api/*` to the backend |
| `app/data/` | Lexicon, answer library, farmers, seed + eval reports, demo scripts, demo audio (all SYNTHETIC) |
| `app/scripts/` | `setup.sh`, `smoke.sh`, `offline_check.sh`, 3 eval scripts, `make_demo_audio.py`, `deploy_gcloud.sh` |
| `app/docs/` | `evidence.md`, `models.md`, team handover, eval outputs (`docs/eval/`) |
| `app/Dockerfile` | Self-contained image: backend + `static/`, Whisper baked in, `USE_LLM=0` |
| `app/requirements.txt` | fastapi, uvicorn[standard], python-multipart, faster-whisper, httpx, jiwer, rapidfuzz |

## 2. What works today (end to end)

| Feature | Implemented in |
|---|---|
| Simulated basic-phone call: consent prompt, voice note / upload / typed text, SMS inbox | `app/static/phone.html`, `app/web/components/phone.tsx` |
| Consent required before any report (403 without it) | `app/app/main.py` (`/api/call/report`) |
| Swahili speech to text: Whisper small int8 CPU, `language="sw"`, VAD on | `app/app/asr.py` (`transcribe`) |
| Language gate: Swahili only if P(sw) ≥ 0.7 (`MIN_SW_PROB`), otherwise fail-safe | `app/app/asr.py` (`detect_language`) |
| Transcript confidence check (avg logprob > −1.0, no-speech < 0.6) | `app/app/asr.py` |
| Lexicon matching with evidence spans (exact, despaced, fuzzy ≥ 88) | `app/app/extract.py` (`extract_rules`) |
| Qwen 2.5 1.5B fills missing fields only, enum-validated; never answers farmers | `app/app/extract.py` (`llm_fill`) |
| Decision: auto-answer only with trusted transcript + lexicon evidence + approved answer | `app/app/pipeline.py` (`decide`) |
| Near-match (score ≥ 90): farmer confirms first, "Je, ulisema…? 1 Ndiyo / 2 Hapana" | `pipeline.py` (`decide`, `confirm`) |
| Fail-safe SMS "Hakuna jibu lililothibitishwa bado. Afisa atakupigia." + officer queue | `pipeline.py` (`decide`) |
| Early-warning triage signals (≥ 3 reports, same problem + village + ISO week) | `pipeline.py` (`patterns`), `clusters` |
| Officer dashboard: queue (village, not name), evidence words, signals, release, warning | `app/static/officer.html`, `app/web/components/officer.tsx` |
| Answer library: approve / edit (sw + en), draft vs approved | `main.py` (`PUT /api/answers/{id}`), `db.py` |
| Single release to one farmer (approved answers only) | `main.py` (`/api/reports/{id}/release`) |
| Village warning to all farms in a village (approved warnings only) | `main.py` (`/api/warnings`) |
| Stacked reply: officer ticks eligible reports, eligibility re-checked server-side | `pipeline.py` (`stacks`, `stack_eligibility`, `send_stack`) |
| Audio is not stored; only the transcript is kept | `main.py` (temp file deleted) |

SMS and calls are **simulated**: SMS rows go into SQLite and show on the phone screen. No telephony gateway exists.

## 3. API (`app/app/main.py`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Liveness |
| GET | `/api/farmers` | Farmer list for the phone picker (id, **name**, village) |
| GET | `/api/call/status/{farmer_id}` | Consent state + village |
| POST | `/api/call/consent` | Record consent |
| POST | `/api/call/report` | Audio or text report → transcript, fields, evidence, decision, reply |
| POST | `/api/reports/{rid}/confirm` | Farmer's 1/2 answer to a near-match question |
| GET | `/api/sms/{farmer_id}` | Farmer's SMS inbox |
| GET | `/api/reports` | Officer queue |
| GET | `/api/patterns` | Triage signals |
| GET | `/api/clusters` | Reports grouped and ranked by farms |
| GET | `/api/registry` | Village/problem registry (no names or phone numbers) |
| GET | `/api/answers` | Answer library |
| PUT | `/api/answers/{aid}` | Edit text / set approved or draft |
| GET | `/api/stacks` | Open reports grouped for a stacked reply, with eligibility reasons |
| POST | `/api/stacks/send` | Send one approved advice answer to selected eligible reports |
| POST | `/api/reports/{rid}/release` | Send an approved answer to one farmer |
| POST | `/api/warnings` | Send an approved warning to every farm in a village |
| POST | `/api/admin/reset` | Rebuild the DB from seed data |
| GET | `/data/demo_audio/*`, `/*` | Static demo audio and `app/static/` UI |

**Broadcast:** PR #2's bulk broadcast endpoint was never merged; the stacked reply replaced it. There is no `/api/broadcast` route. A POST to an unknown path hits the static mount, which only serves GET.

**No authentication on any endpoint**, including `admin/reset`, answer edits and sends.

## 4. Data and models

| Asset | Content |
|---|---|
| `data/lexicon_sw.json` | 7 problems (152 aliases), 16 symptoms (66), 3 crops (10), 5 villages (10), 5 date words (8) |
| `data/answers.json` | 9 answers. Approved: rust, berry borer, berry disease (advice); rust and berry-borer warnings. Draft: antestia, drought, waterlogging, nutrient |
| `data/farmers.json` | 12 synthetic farmers in 5 fictional villages (Ondera Juu, Ondera Chini, Kilimani, Mto Safi, Nyakio) |
| `data/seed_reports.json` | 10 synthetic reports (all flagged `synthetic`) |
| `data/eval_reports_sw.json` | 30 synthetic labelled eval reports |
| `data/demo_audio/` | `SYNTHETIC_D1–D5.wav` + eval audio, made with MMS-TTS |
| SQLite `data/fieldvoice.db` | Runtime DB, gitignored, rebuilt with `RESET_DB=1` |

| Model | Role | Size | Licence |
|---|---|---|---|
| faster-whisper `small` (Systran) | ASR, int8 CPU | 464 MiB | MIT (HF card) |
| Qwen2.5-1.5B-Instruct (Ollama `qwen2.5:1.5b`) | Fills missing fields only | 986 MB | Apache-2.0 |
| Meta MMS-TTS `facebook/mms-tts-swh` | Build-time synthetic demo audio only | 278 MiB | **CC-BY-NC-4.0** |
| Google FLEURS `sw_ke` test | ASR benchmark only | 333 MB tar | CC-BY-4.0 |

Models are not in git. `app/scripts/setup.sh` downloads them, then runs an offline self-check.

## 5. Tests and evidence

**No unit tests exist** (no pytest, no Next.js tests). Checks are shell scripts plus evals:

| Check | Covers | Latest result |
|---|---|---|
| `scripts/smoke.sh` | API journey: approved answer, fail-safe, near-match yes/no, triage signal, village warning, SMS inbox, stacked reply | Ran from `app/` on 2026-10-06: exit 0. It stops on HTTP errors but **does not assert values**; results are printed for a human to read |
| `scripts/offline_check.sh` | Refuses to run while the internet is reachable; then fresh server, smoke, D1 audio, Qwen fill | Not run since the import (needs Wi-Fi off). Earlier log in `app/docs/eval/` |
| D1–D5 audio | Real audio path | 2026-10-06 from `app/`: D1/D2 near-match → confirm, D3/D4 fail-safe, D5 approved. Matches evidence.md |
| `eval_fleurs_sw.py` | ASR on 20 FLEURS read-speech clips | WER 76.8 %, CER 18.7 %, RTF 0.41 (read speech, not farm calls) |
| `eval_extractor.py` | 30 synthetic reports, typed and TTS→ASR | 0 confident-wrong in all 4 runs; problem accuracy 0.667 typed, 0.567 synthetic voice |
| `eval_language.py` | Swahili gate vs English and Dholuo | At 0.7: 3/20 real Swahili rejected, 6/20 Dholuo accepted, 0/20 English accepted |

Full numbers and caveats: `app/docs/evidence.md`.

## 6. Known problems and risks

1. **Outbound connections from onnxruntime.** onnxruntime 1.30.0 (faster-whisper's VAD) opened HTTPS connections to Microsoft Azure addresses (e.g. 52.168.112.67, 20.42.65.91), seen after the smoke test had run. They come from native code; Python's audit hook saw nothing. This breaks the "no cloud calls" rule. The submitted 3xpp/kahawa venv has the same version. Candidate fix: `onnxruntime.disable_telemetry_events()` (untested).
2. **No authentication.** Anyone who can reach the API can reset the DB, approve or edit answers, and send SMS. Fine for a local demo; a blocker for any hosted pilot.
3. **Farmer names exposed by `/api/farmers`.** The officer UIs show village only, but the API returns names.
4. **Simulated telephony.** No GSM/SMS gateway or voice-call integration; real calls are untested (8 kHz codec audio, noise).
5. **Low recall.** The lexicon misses 10/27 typed and 13/27 synthetic-voice problems. Misses cost officer time, never a wrong answer.
6. **Weak gates.** Whisper small mislabels 14/20 Dholuo clips as Swahili; the gate at 0.7 still passes 6/20. They end safely (no evidence words → fail-safe).
7. **Synthetic data only.** All farmers, reports and voices are synthetic, written by non-native speakers. **Native-speaker and agronomy review of the lexicon and answer library is still pending.**
8. **CC-BY-NC demo voices.** MMS-TTS clips are non-commercial; they must not ship in a commercial product.
9. **Eval contamination.** The lexicon was widened once after seeing aggregate recall; a fresh held-out set is needed.
10. **Hard-coded values.** Thresholds are constants: `FUZZY_MIN=88`, `FUZZY_AUTO=90`, `MIN_AVG_LOGPROB=-1.0`, `MAX_NO_SPEECH=0.6`. Only `MIN_SW_PROB` is an env var. Default `farmer_id="F001"`, fixed Ollama URL/model defaults, 15 s LLM timeout.
11. **No persistence plan.** The Docker image uses `RESET_DB=1`, so data resets on every restart.
12. **Stacked reply effort.** Click-count estimate only; no stopwatch test with users yet.

## 7. Deployment

**What exists**
- `app/Dockerfile`: backend + `static/` UI, Whisper baked in, offline at runtime, `USE_LLM=0`, port 8080.
- `app/scripts/deploy_gcloud.sh`: builds that image in Cloud Build and deploys Cloud Run service `kahawa` (europe-west3, max 1 instance, public, no auth).
- `app/web/`: Next.js app. Its rewrites proxy `/api/*` and `/data/demo_audio/*` to `FIELDVOICE_API` (default `http://127.0.0.1:8000`).
- Live today: `app.kahawa.site` serves a Next.js build behind Cloudflare. **Which host and account deploy it is unknown; it is not deployed from this repo.** `kahawa.site` has no DNS record.

**Missing to deploy `app/`**
- A build/deploy path for `web/` (no Dockerfile or host config), plus `FIELDVOICE_API` pointing at a reachable backend.
- Decide one hosted UI (Next.js `web/` or `static/`); the Dockerfile only ships `static/`.
- Auth, persistent storage, and the onnxruntime fix before any non-demo use.

**Missing to deploy `landing/`**
- A static host (e.g. Cloudflare Pages), the build-output dir set to `landing/`, and a DNS record for `kahawa.site`.
- Real contact inbox for `support@kahawa.site`.

## 8. Landing page claims vs code

| Landing claim | Reality in code |
|---|---|
| "Processing runs on the cooperative's laptop without internet" | True for the pipeline design, but onnxruntime makes outbound connections (risk 1). The live demo is hosted, not on a laptop |
| "Calls and SMS use the normal mobile network" | Not built: calls and SMS are simulated (risk 4). The matrix correctly lists "real phone calls" under "To validate" |
| "Village-only dashboard, no farmer names" | UIs: yes. API: `/api/farmers` returns names, with no auth (risk 3) |
| "Only the officer releases answers" | Pre-approved library answers are sent automatically on an exact match, without a per-report officer click. Accurate as "only officer-approved answers are sent" |
| "The approved answer goes out by SMS within seconds" | Typed: instant. Audio: CPU ASR, RTF 0.41 plus model load; web proxy allows up to 120 s |
| "Near match? … Only a 'yes' gets the approved answer" | Matches `pipeline.confirm` |
| Fail-safe triggers (language, low confidence, unknown problem, no approved answer) | Matches `asr.py` + `pipeline.decide` |
| "0 confident-wrong answers, 30 synthetic reports" | Matches `app/docs/evidence.md` |
| "Consent on the first call", "Group replies" (listed as Designed) | Both implemented (403 without consent; stacked reply) |
| "Kahawa provides: … onboarding, pilot measurement" | No measurement or export tooling in code; onboarding is a service, not software |
| "Officer can also warn a whole village" | Matches `/api/warnings` |
