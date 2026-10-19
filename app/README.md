# Kahawa, powered by Field Voice: Luganda MVP

**Offline voice reports on coffee pests and diseases for Luganda- and English-speaking farmers in central Uganda.
AI transcribes and sorts; a human extension officer decides.**

A farmer calls (today: a **simulated** call in the browser), presses keys for consent, language and phone type, and
describes what she sees on her coffee. On a CPU laptop with no internet, a Luganda speech model and a Luganda/English
word list sort the report into six Robusta pests and diseases, with the exact evidence words. She gets an
**officer-approved** answer by SMS, or, when anything is unclear, the fail-safe (*"No checked answer yet. The extension
officer will call you."*). Coffee wilt always goes to the officer as high priority. Every call's audio is kept
(after consent) to build a Luganda dataset.

> **Please note**
> - **Simulated call, synthetic data.** No real telephony yet; farmers, villages and seed reports are SYNTHETIC.
>   There are no real farmer recordings yet.
> - **Luganda text is a draft** (prompts, answers, word list): written without a native speaker, pending review.
> - Status, done and remaining work: [`../docs/PROGRESS.md`](../docs/PROGRESS.md). Build plan: [`../docs/PLAN.md`](../docs/PLAN.md).

All commands below run from `app/`.

## 1. Requirements
- Linux or macOS, [uv](https://docs.astral.sh/uv/) (or Python 3.12), `ffmpeg`, ~4 GB free disk.
- Optional: [Ollama](https://ollama.com/download) with `qwen2.5:1.5b` (only fills missing fields for the officer).
- For the one-time model download: internet and a Hugging Face account
  (token with read access; accept the terms of the gated `Sunbird/salt` dataset if you want to import it).

## 2. Setup (once, needs internet)
```bash
cp .env.example .env                # then put your HF_TOKEN (and optional SUNBIRD_API_TOKEN) in .env
./scripts/setup.sh                  # app venv (.venv) + English Whisper small (+ Qwen if Ollama runs)

# Luganda speech model (build env with CPU torch, ~2 GB, then ~1 GB download per model)
./scripts/setup_build.sh            # .venv-build, build-time only
.venv-build/bin/python scripts/convert_asr.py --only allandclive   # -> models/whisper-small-luganda-ct2 (241 MiB)
```
Models go to `models/` and `~/.cache/huggingface`, never into git. After this the app needs no internet.

Luganda demo audio (SYNTHETIC, Sunbird TTS; needs `SUNBIRD_API_TOKEN` in `.env`), then the offline check:
```bash
.venv-build/bin/python scripts/make_lg_audio.py      # -> data/prompts/lg/*.wav + data/demo_audio/lg/SYNTHETIC_LG_L*.wav
HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python scripts/check_demo_lg.py   # 2 runs per clip; picks the 6 demo clips
```
The first writes the IVR prompt audio and the 20 Luganda sentences of the frozen eval set as speech (gitignored,
each folder gets a README marking every file SYNTHETIC). The second plays every clip through the real app offline
(temp database), writes `data/demo_audio/lg/clips.json` (the presenter's clip buttons) and `docs/eval/demo_lg.md`.

Optional (evaluation only, not needed to run the demo):
```bash
.venv-build/bin/python scripts/import_external.py --source all --n 150   # public Luganda speech: FLEURS, WAXAL, SALT
.venv-build/bin/python scripts/convert_asr.py --only waxal               # second model, for comparison
HF_HUB_OFFLINE=1 .venv/bin/python scripts/eval_asr_lg.py --n 30          # WER table -> docs/eval/asr_lg.md
```

## 3. Run (offline)
```bash
HF_HUB_OFFLINE=1 .venv/bin/uvicorn app.main:app --port 8000
```
- Farmer's phone: http://localhost:8000/phone.html
- Officer dashboard: http://localhost:8000/officer.html
- Both side by side: http://localhost:8000/demo.html

Use `localhost`, not the LAN IP: browsers only allow the microphone on localhost or https.
The database rebuilds itself from the seed files when the schema changed; add `RESET_DB=1` to start clean.
Useful switches (also in `.env`): `PRELOAD_ASR=0` (faster restarts, models load on the first voice note),
`USE_LLM=0` (no Qwen), `KAHAWA_DB=/tmp/x.db` (scratch database).
If the Luganda model is missing the app still runs: Luganda voice notes then get the fail-safe with the reason
"speech model not installed".

## 4. Demo flow (about 3 minutes)
1. **Phone → Kuba Kahawa (Call):** 1 agree to recording → 1 Luganda → phone type (1 opens links / 2 basic).
2. **Record** a voice note, or in **Presenter tools** play a **synthetic Luganda clip** (D1–D6, saved with source
   `synthetic`), or pick a sample sentence (e.g. *Twig borer (lg)*) and *Send as a call*.
   Tick **Phone-line quality** to transcribe an 8 kHz copy, like a real call.
3. Answer the two keypad questions (trees affected, since when) → the **checked answer** shows and arrives as SMS.
4. *Near-match* sample → the phone asks *"Oyogedde nti …? 1 Yee / 2 Nedda"* before answering.
5. *Vague* sample → **fail-safe** SMS; the report waits in the officer's inbox with the reason.
6. *Coffee wilt* sample → interim advice SMS, but the report is marked **High priority** for the officer.
7. **Officer:** inbox (village only, evidence words, language, model), *Triage signals* (twig borer in Kizinga) →
   send the village warning; *Answer library* → approve a draft (red blister) live.

## 5. Tests
```bash
HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python scripts/test_extract.py
HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python scripts/test_failsafe.py
HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python scripts/test_patterns.py
.venv/bin/python scripts/test_gsm7.py                       # every SMS: GSM-7 characters, <= 2 segments
HF_HUB_OFFLINE=1 .venv/bin/python scripts/eval_extractor.py --set lg --no-llm   # frozen Luganda/English eval set
HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python -m pytest -q tests   # decisions, severity, dataset, picture page (27)
# full API journey (43 checks), against a running server:
B=http://localhost:8000 ./scripts/smoke.sh
```
Offline proof: `nmcli radio wifi off && ./scripts/offline_check.sh; nmcli radio wifi on`, and
`./scripts/no_egress_check.sh` must print `NO EGRESS: 0 outbound attempts`.

Officer extras: escalation report (Copy / Print) on every report, **Dataset** tab (stats + export zip),
picture page per problem at `/i/<code>` (cwd, bctb, blister, cat, cbb, rust; `?lang=en`).

## 6. Project layout
```
app/        main.py (API), callflow.py (simulated IVR steps), asr.py (speech-to-text per language), audio.py (8 kHz
            phone-line copy), extract.py (word lists + Qwen), pipeline.py (matching, fail-safe, escalation, patterns), db.py
static/     phone.html (farmer), officer.html (officer), demo.html, common.js/css — plain HTML, no build, no CDN
data/       lexicon_lg.json, lexicon_en.json, answers.json, prompts.json, farmers.json, seed_reports.json,
            eval_reports_lg.json (frozen eval set), demo_scripts_lg.json (demo roles); gitignored: calls/ (audio per call),
            external/ (public speech), prompts/ and demo_audio/lg/ (generated synthetic audio)
models/     converted speech models (gitignored)
scripts/    setup.sh, setup_build.sh, import_external.py, convert_asr.py, eval_asr_lg.py, eval_extractor.py,
            make_lg_audio.py (TTS, build-time), check_demo_lg.py, eval_lang_check.py,
            test_*.py, smoke.sh, offline_check.sh, no_egress_check.sh
docs/       evidence.md (all numbers + caveats), models.md, eval/ outputs
web/        Next.js UI from the hackathon: FROZEN, not updated for the Luganda MVP
```
Archived Swahili hackathon pieces still in the repo: `lexicon_sw.json`, `eval_reports_sw.json`, `eval_fleurs_sw.py`,
`make_demo_audio.py`. The frozen hackathon submission is `3xpp/kahawa` (tag `hackathon-submission`).

## 7. Not updated for the Luganda MVP yet
- `Dockerfile`, `compose.offline.yml`, `scripts/deploy_gcloud.sh`: still bake/mount only Whisper small, so Luganda voice
  notes would get the fail-safe there. Run natively (section 3) for the demo.
- `web/` (Next.js): uses the old field names.

## Safety design in one paragraph
The AI only transcribes and sorts. Answers come from a fixed, officer-approved library; nothing generated is ever sent to
a farmer. Exact evidence words + approved answer → answer. A near-match → the farmer confirms first. Anything unclear (low
speech confidence, unknown problem, AI guess, no approved answer) → fail-safe message + officer queue. Coffee wilt is
always escalated. Patterns are *early-warning triage signals*, not outbreak detection. The officer sees the village, never
the farmer's name; consent is asked before anything is recorded.

**Licence:** our code is [MIT](LICENSE-MIT) (core) / proprietary (repo, see `../LICENSE`). Models and datasets keep their
own licences, listed in [docs/models.md](docs/models.md) and [docs/evidence.md](docs/evidence.md).
