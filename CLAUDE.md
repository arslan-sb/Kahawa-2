# Kahawa platform (Field Voice core)

## Current status
- Production repo of the Kahawa startup, continuing the Field Voice core built for World Bank Challenge 04 (Agriculture).
- The hackathon submission is frozen in 3xpp/kahawa (tag `hackathon-submission`).
- Landing page kahawa.site lives in `landing/`.

Sources for the core's scope: `app/docs/Handover…md` (team idea) and `app/docs/agri.pdf` (official brief, rules, judging). **If they conflict, the PDF wins.**

## Repo rules
- 3xpp/kahawa = frozen hackathon submission (public, MIT, tag `hackathon-submission`). Never push to it or rewrite its history.
- All new work happens in arslan-sb/Kahawa-2 (`git@github.com:arslan-sb/Kahawa-2.git`), fresh history started from 3xpp/kahawa-platform@165e729.
- 3xpp/kahawa-platform = previous repo, holds the old history. Don't push new work there.
- The core lives in `app/`: a snapshot of 3xpp/kahawa@d020baf (MIT, see `app/LICENSE-MIT`). Run commands from `app/`.
- The landing page (kahawa.site) lives in `landing/`.

## HARD RULE: offline
The core runs fully OFFLINE on this laptop (Dell Latitude, CPU only). No cloud calls at runtime. Demo runs with Wi-Fi off.
- Run with `HF_HUB_OFFLINE=1`. Models: faster-whisper `small` int8 (HF cache), Ollama `qwen2.5:1.5b` on localhost only.
- Never use Ollama `*:cloud` models. No OpenAI/remote LLM calls. No translation model.
- Run natively, from `app/`: `cd app && HF_HUB_OFFLINE=1 .venv/bin/uvicorn app.main:app --port 8000`.
- `app/.venv` = app (Python 3.12, use `uv pip install --python .venv/bin/python …`). `.venv-tts` = build-time only (MMS-TTS demo audio), never imported by the app.
- onnxruntime >= 1.29 phones home (Microsoft OneDS telemetry, after the first Silero VAD run). `app/app/offline.py` forces `ORT_DISABLE_TELEMETRY=1` and must be the FIRST import (before faster_whisper/onnxruntime) in any entry point.
- `app/requirements.txt` pins `onnxruntime<1.29` as a second layer. Proof: `app/docs/eval/egress_before.md`.
- Verify zero outbound connections with `app/scripts/no_egress_check.sh` (native, :8032) or `--docker`: it must print "NO EGRESS: 0 outbound attempts" (failed attempts count too).
- Cooperative laptop mode = `cd app && docker compose -f compose.offline.yml up -d` (backend + Qwen on an internal network with no route out, UI at 127.0.0.1:8000).

## Core journey
1. `app/static/phone.html` – Noor's basic phone, **simulated** call: consent prompt on first call, records a Swahili voice note (MediaRecorder), gets a confirmation; later an "SMS" appears on this screen. Fallbacks: upload an audio file, or type the transcript.
2. ASR: faster-whisper small, int8, CPU, `language="sw"`, `beam_size=3`, `vad_filter=True`, `condition_on_previous_text=False`.
3. Extraction: PRIMARY = deterministic Swahili lexicon + rules (`app/data/lexicon_sw.json`) → crop, problem, symptom_tags, location (fixed list of fictional Ondera villages), date, plus `evidence_spans` (exact words matched). Qwen2.5:1.5b via Ollama ONLY fills missing fields, enum-validated; invalid → `"unknown"`.
   Problems enum: `coffee_leaf_rust, coffee_berry_disease, coffee_berry_borer, antestia_bug, drought_stress, waterlogging, nutrient_deficiency, unknown_other`.
   Swahili aliases e.g. "kutu ya kahawa", "madoa ya njano", "unga wa machungwa", "matunda yanakauka", "mashimo kwenye matunda", "ukame", "majani yananyauka".
4. Matching: if an officer-approved answer exists for that problem, send it right away from the FIXED answer library (Swahili + English). The farmer never gets generated free text.
   Auto-answer ONLY if ASR confidence ok AND problem came from the **lexicon** (exact, despaced-exact, or near-match score >= 90 that is the single nearest alias) AND answer status is `approved`. Near-match 88-89 or a problem filled in by Qwen goes to the officer queue plus the fail-safe.
5. Pattern view = **"early-warning triage signal"**: ≥3 reports, same problem + village, same ISO week. Never call it outbreak detection.
6. `app/static/officer.html` – report queue (village, not name), transcript + extracted fields with evidence words, patterns, approve/edit an answer from the library, send a warning to affected farms. Only the officer releases answers.
7. FAIL-SAFE (pass/fail): low confidence, unknown problem or no approved answer → fixed message
   **"Hakuna jibu lililothibitishwa bado. Afisa atakupigia."** (No checked answer yet, the officer will call you.)
8. Seed data: ~8 SYNTHETIC reports, clearly labelled synthetic, so the pattern view isn't empty.

## API contract
```
POST /api/call/consent         {farmer_id}                       -> {ok}
POST /api/call/report          multipart: farmer_id + (audio | text) -> {report_id, transcript, fields, evidence_spans, confidence, reply_sw, reply_en, failsafe}
GET  /api/reports                                                -> [report] (village, never name)
GET  /api/patterns                                               -> [{problem, village, week, count, report_ids}]
GET  /api/answers ; PUT /api/answers/{id}                        -> fixed library; officer edits/approves
POST /api/reports/{id}/release {answer_id}                       -> SMS to that farmer
POST /api/warnings             {problem, village, answer_id}     -> SMS to all farms in that village
GET  /api/sms/{farmer_id}                                        -> [sms]
```
Storage: SQLite `app/data/fieldvoice.db` (gitignored, rebuilt from seed JSON).

## Evidence
- `app/scripts/eval_fleurs_sw.py`: 20 clips, google/fleurs `sw_ke` test, WER with jiwer, offline from `app/data/fleurs/`. Label: "read-speech baseline, not farm-call accuracy".
- Extractor accuracy on the labelled synthetic reports (typed + TTS→ASR; TTS→ASR is "synthetic voice, optimistic").
- Results → `app/docs/evidence.md`. Model sizes + licences + "offline after side-load" + **what the data does not cover** → `app/docs/models.md`.
- Demo audio: `app/data/demo_audio/SYNTHETIC_*.wav` from Meta MMS-TTS (`facebook/mms-tts-swh`, CC-BY-NC-4.0, build-time only). Nobody on the team speaks Swahili natively; say so.
- Swahili is Noor's *national* language; name a less-supported one (e.g. Kikuyu) as the honest next step.

## How to work
- Run and show output after every change. Commit after each working step.
- Final check: full journey works with Wi-Fi OFF.
- Never cut: fail-safe, offline, WER evidence, synthetic labels.
