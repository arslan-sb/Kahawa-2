# Kahawa platform (Field Voice core) — Luganda MVP

## Current goal
**Investor/donor demo on Thursday 2026-10-22.** A working Luganda + English voice-report system for coffee
**pests and diseases** (central Uganda, Robusta), with **dataset capture** (every audio + transcript + label saved).
Step-by-step plan with checkboxes: **`docs/PLAN.md`**. Work through it in order; tick boxes as you finish.
Code freeze: **Wednesday 2026-10-21, 12:00**. After the freeze only bug fixes for the demo script.

**No real telephony for this MVP** (no paid gateway). The phone call is **simulated** in the browser phone
(`web/` `/phone`, fallback `static/phone.html`): same call flow as a real IVR (keypad + voice note + SMS inbox). Real telephony
(Africa's Talking for Uganda, or Twilio) is the first post-funding milestone; keep call handling behind one module
(`app/app/callflow.py`) so a gateway can be plugged in later without touching the pipeline.

The previous Swahili/Kenya hackathon rules are archived in `docs/CLAUDE.hackathon-swahili.md`.
The hackathon brief (`app/docs/agri.pdf`) governs only the frozen submission, not this MVP.

## Repo rules
- All new work: arslan-sb/Kahawa-2 (`origin`). Never push to 3xpp/kahawa (frozen, tag `hackathon-submission`)
  or 3xpp/kahawa-platform (old history).
- The core lives in `app/` (MIT snapshot of 3xpp/kahawa@d020baf, see `app/LICENSE-MIT`). Run commands from `app/`.
- `landing/` = kahawa.site. Don't touch it before Thursday unless asked.
- **Demo UI = `app/web/` (Next.js, `http://localhost:3000/demo`)**, brought up to date with the Luganda backend on
  2026-10-20 at Arslan's request. It only proxies to the backend on localhost (offline). **Fallback = `app/static/`**
  (served by the backend at :8000, no build): keep both working and in step; any UI fix goes into both until after Thursday.

## What the MVP does (the demo journey)
1. **Simulated call** on the phone screen (`web/` `/phone`; fallback `static/phone.html`; looks like a basic phone with a keypad):
   consent to recording (1 yes / 2 no) → language (1 Luganda / 2 English) → first call only: phone type
   (1 can open pictures/links, 2 basic phone) → "describe the problem after the beep" (record up to 60 s, or upload a
   file, or type) → trees affected (1 few / 2 many / 3 almost all) → since when (1 this week / 2 this month / 3 longer)
   → "you'll get an SMS". Prompts are played as audio (Luganda prompt files) with text on screen.
2. Backend saves the raw audio unchanged to `data/calls/<call_id>.<ext>`, optionally makes an 8 kHz
   "phone-line" copy (`phone_line=1`, simulates real call quality) → ASR (model picked by the language key)
   → lexicon extraction → `decide()` → SMS row.
3. SMS (shown in the phone's inbox): an **officer-approved** answer from the fixed library (Luganda + English). On branch
   `feature/visual-aid`: phones that show pictures then get the problem's **Visual Aid** picture (`app/data/visual_aids/`,
   only `ready` pictures of approved answers; no link in the SMS any more). Basic phones get text only.
   Otherwise the fail-safe SMS, and the report goes to the officer queue with an **escalation report**.
4. Officer dashboard (`web/` `/officer`; fallback `static/officer.html`): queue, evidence words, severity, escalation report (copy/print),
   triage signals, answer library, **transcript correction + label**, and a **Dataset** tab (stats + export).

## Hard rules
### Safety (never cut)
- The farmer only ever receives text from the fixed answer library with status `approved`. No generated text to farmers.
- Auto-answer ONLY if: ASR confidence ok AND problem came from the **lexicon** (exact, despaced-exact, or the single
  nearest fuzzy alias with score >= 90) AND an approved answer exists. Anything else → fail-safe + officer queue.
- Near-match (fuzzy) → the phone asks "Did you say …? 1 yes / 2 no" before any answer (existing `confirm`).
- Problems flagged `escalate_always` in the lexicon (coffee wilt disease) always create a **high-priority** officer
  report, even when an approved interim answer is sent.
- Fail-safe SMS (fixed, both languages):
  - lg: **"Tewali kuddamu kukakasiddwa. Omukozi w'ebyobulimi ajja kukukubira essimu."** (DRAFT, needs native check)
  - en: **"No checked answer yet. The extension officer will call you."**
- Triage view = **"early-warning triage signal"** (≥3 reports, same problem + village, same ISO week).
  Never call it outbreak detection or a diagnosis.
- Officer UI shows village, never the farmer's name or phone number.

### HARD RULE: offline
The core runs fully OFFLINE on the demo laptop (CPU only). No cloud calls at runtime. Demo runs with Wi-Fi off.
- `HF_HUB_OFFLINE=1`. No OpenAI/remote LLM calls. Never use Ollama `*:cloud` models.
  Qwen (`qwen2.5:1.5b`, localhost) only fills missing fields, enum-validated; invalid → `unknown`.
- `app/app/offline.py` must be the FIRST import in every entry point (onnxruntime telemetry). Keep `onnxruntime<1.29`.
- Verify with `app/scripts/no_egress_check.sh`: must print "NO EGRESS: 0 outbound attempts".
- Build-time only (never imported by the app): Sunbird translation/TTS, dataset downloads, model conversion.
  They run in `app/.venv-build` (`scripts/setup_build.sh`, `requirements-build.txt`) and need internet + `HF_TOKEN`.

### Data and honesty
- Every audio clip and report has a `source`: `web` (browser phone, someone speaking), `external:<dataset>`
  (public speech), `synthetic` (TTS). Shown as a badge in the UI and kept in every export.
  There are **no real farmer calls yet** — never present any clip as one.
- Audio IS kept now (it was deleted in the hackathon build): only after the consent key, with `consent_version`.
  `data/calls/` and `data/external/` are gitignored. Never commit audio or real phone numbers.
- Public speech data: only openly licensed sets (WAXAL CC-BY-4.0, FLEURS CC-BY-4.0, Common Voice CC0,
  SALT CC-BY-SA-4.0 gated). Never scrape radio/YouTube. Store the licence per clip; export can filter by licence.
- ASR evals use **test splits only**, and every model is scored on every source: each model has a home-field corpus
  (WAXAL model → WAXAL; allandclive model → FLEURS/Common Voice). Report both, with that caveat (`scripts/eval_asr_lg.py`).
- Lexicon, answers and problem list are **drafts** (Claude-written, Luganda unchecked, agronomy unchecked).
  Mark them `review: "pending native speaker + agronomist"`. Never claim they are reviewed.
- Demo/eval sentences must not be written from the lexicon (circular). Take them from SALT/WAXAL transcripts,
  or write them first and freeze them before tuning the lexicon (`data/eval_reports_lg.json`).
- SMS text must be GSM-7 only (no `ŋ`: write `ng'`). `scripts/test_gsm7.py` checks every answer.

## Problems enum (pests & diseases only — DRAFT, confirm with UCDA/NaCORI)
Chosen from NARO's 2024 survey of Robusta farms in central Uganda (Olango et al., *Uganda J. Agric. Sci.*) and the UCDA
Robusta Coffee Handbook (2019): `coffee_wilt_disease` (escalate_always), `black_coffee_twig_borer` (most damaging pest),
`coffee_red_blister` (most severe disease), `leaf_caterpillars` (tailed caterpillars + skeletonisers), `coffee_berry_borer`,
`coffee_leaf_rust`, `unknown_other`. Drought, nutrition, root mealybug etc. → `unknown_other` → officer.
Lexicons: `data/lexicon_lg.json`, `data/lexicon_en.json` (+ archived `lexicon_sw.json`). Answers: `data/answers.json`
(cultural measures only, never pesticide names: "talk to the extension officer before spraying"; sources per answer).
**Exception (Arslan, 2026-10-20):** the leaf rust Visual Aid picture is sent as provided, incl. a copper fungicide + dose;
agronomist review pending. No other picture or text may name a pesticide.

## Models
| Role | Model | Notes |
|---|---|---|
| ASR Luganda | **`allandclive/whisper-small-luganda`** (Apache-2.0), CTranslate2 int8, `app/models/whisper-small-luganda-ct2` (gitignored, `scripts/convert_asr.py`) | Chosen 2026-10-18 over the WAXAL model (`app/docs/evidence.md`). No language token. Gate `MIN_AVG_LOGPROB_LG=-0.5` |
| ASR English | faster-whisper `small` int8, `language="en"` | existing; also the language check: P(English) ≥ 0.8 after pressing Luganda → English model, < 0.2 after pressing English → Luganda (`KAHAWA_LANG_CHECK`) |
| Field fill | Ollama `qwen2.5:1.5b` | optional, `USE_LLM` |
Config via env (`app/.env.example`): `KAHAWA_ASR_LG`, `KAHAWA_ASR_EN`, `KAHAWA_DEFAULT_LANG`, `MIN_AVG_LOGPROB`, `MAX_NO_SPEECH`.

## Running
Full instructions for humans: `app/README.md`. Short version (from `app/`):
- Once, with internet: `cp .env.example .env` (add `HF_TOKEN`), `./scripts/setup.sh` (app venv `.venv`, Python 3.12,
  English Whisper small), then the Luganda model: `./scripts/setup_build.sh && .venv-build/bin/python scripts/convert_asr.py --only allandclive`.
- Run: `HF_HUB_OFFLINE=1 .venv/bin/uvicorn app.main:app --port 8000` → `/phone.html`, `/officer.html`, `/demo.html`.
  Dev switches: `PRELOAD_ASR=0`, `USE_LLM=0`, `RESET_DB=1`, `KAHAWA_DB=<file>`.
- Install packages with `uv pip install --python .venv/bin/python …`. `.venv-build` / `.venv-tts` = build-time only.
- Tests: `scripts/test_extract.py`, `test_failsafe.py`, `test_patterns.py`, `test_gsm7.py`, then `B=http://localhost:8000 scripts/smoke.sh`.
- Docker (`compose.offline.yml`, `Dockerfile`, `deploy_gcloud.sh`) is NOT updated for the Luganda model yet: run natively.
- For the demo, the phone can run on a real smartphone on the same LAN/hotspot (`--host 0.0.0.0`); mic recording needs
  HTTPS or localhost, so the fallback there is "upload a file".

## API contract (new and changed routes; full list in `app/app/main.py`)
```
POST /api/call/start            {farmer_id}                        -> {call_id, first_call, prompts}
POST /api/call/key              {call_id, step, key}               -> {next_step, prompt}   # consent, lang, phone_type, trees, since
POST /api/call/report           multipart: call_id + (audio | text) [+ phone_line=1]
                                -> {report_id, transcript, fields, evidence_spans, confidence, severity,
                                    reply_local, reply_en, failsafe, lang}
GET  /api/prompts/{lang}/{step}.wav                                -> prompt audio (data/prompts/)
GET  /api/reports/{id}/escalation                                  -> escalation report (markdown + JSON)
PUT  /api/reports/{id}/label    {problem, severity, label_basis}   -> officer label (ground truth)
PUT  /api/calls/{id}/transcript {text}                             -> corrected transcript
GET  /api/dataset/stats                                            -> counts/hours by source, lang, labelled, corrected
GET  /api/dataset/export?licence=...                               -> zip: manifest.jsonl + audio/
GET  /i/{problem}                                                  -> 3-step infographic page
```
Field rename across backend + `static/` + `web/`: `text_sw`→`text_local`, `reply_sw`→`reply_local`,
`confirm_sw`→`confirm_local`, plus `lang` (`lg`|`en`) on farmers, reports, answers, SMS.

## How to work
- Follow `docs/PLAN.md` in order. One step = one commit with a clear message. Run and show output after every change.
- Anything taking > 30 min longer than its plan estimate: stop and tell Arslan.
- Before the freeze: `scripts/smoke.sh`, `pytest app/tests`, `scripts/test_gsm7.py`, `scripts/no_egress_check.sh`.
- Never demo anything that hasn't run twice. Keep a recorded backup video of the full journey.
- Cut list if late (cut from the top): 1. infographic page (send text only) 2. Qwen fill 3. dataset export zip
  (keep stats) 4. phone-line 8 kHz option 5. severity keypad questions.
  **Never cut:** fail-safe, consent before recording, audio + transcript saved per call, source labels, WER evidence, offline.
