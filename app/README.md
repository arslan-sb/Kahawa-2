# Kahawa, powered by Field Voice: Luganda MVP

**Offline voice reports on coffee pests and diseases for Luganda- and English-speaking farmers in central Uganda.
AI transcribes and sorts; a human extension officer decides.**

A farmer calls (today: a **simulated** call in the browser), presses keys for consent, language and phone type, and
describes what she sees on her coffee. On a CPU laptop with no internet, a Luganda speech model and a Luganda/English
word list sort the report into six Robusta pests and diseases, with the exact evidence words. She gets an
**officer-approved** answer by SMS (plus a 3-step picture page if her phone opens links), or, when anything is
unclear, the fail-safe (*"No checked answer yet. The extension officer will call you."*). Coffee wilt always goes to
the officer as high priority. Every call's audio is kept (after consent) to build a Luganda dataset.

> **Please note**
> - **Simulated call, synthetic data.** No real telephony yet; farmers, villages, seed reports and demo voices are
>   SYNTHETIC. There are no real farmer recordings yet.
> - **Luganda text is a draft** (prompts, answers, word list): written without a native speaker, pending review.
> - Status: [`../docs/PROGRESS.md`](../docs/PROGRESS.md). Plan: [`../docs/PLAN.md`](../docs/PLAN.md).
>   Numbers and caveats: [`docs/evidence.md`](docs/evidence.md). Models, data, licences: [`docs/models.md`](docs/models.md).

All commands below run from `app/`.

## 1. Requirements
- Linux or macOS, [uv](https://docs.astral.sh/uv/) (or Python 3.12), `ffmpeg`, ~4 GB free disk, 8 GB RAM.
- Optional: [Ollama](https://ollama.com/download) with `qwen2.5:1.5b` (only fills missing fields for the officer).
- One-time setup needs internet and:
  - a Hugging Face token with read access (accept the terms of the gated `Sunbird/salt` dataset to import it);
  - a Sunbird AI API token for the Luganda prompt audio and demo clips (https://api.sunbird.ai; tokens can expire).

## 2. Setup (once, needs internet)
```bash
cp .env.example .env                 # put HF_TOKEN and SUNBIRD_API_TOKEN in .env (never commit .env)
./scripts/setup.sh                   # app venv (.venv) + English Whisper small (+ Qwen if Ollama runs)

# Luganda speech model (build env with CPU torch, ~2 GB; then ~1 GB download)
./scripts/setup_build.sh             # .venv-build, build-time only
.venv-build/bin/python scripts/convert_asr.py --only allandclive    # -> models/whisper-small-luganda-ct2 (242 MiB)

# Luganda prompt audio + 20 SYNTHETIC demo voice notes (Sunbird TTS), ~5 min
.venv-build/bin/python scripts/make_lg_audio.py      # -> data/prompts/lg/*.wav, data/demo_audio/lg/SYNTHETIC_LG_L*.wav
```
Models go to `models/` and `~/.cache/huggingface`, generated audio to `data/prompts/` and `data/demo_audio/lg/`
(all gitignored; each audio folder gets a README marking every file SYNTHETIC). **After this the app needs no internet.**

Then, offline, check the demo clips and pick the six presenter buttons (~3 min; rerun after any model or word-list change):
```bash
HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python scripts/check_demo_lg.py
```
It plays every clip through a full simulated call (temporary database, the demo data is not touched), 2 runs × clean
+ 8 kHz, writes `data/demo_audio/lg/clips.json` (the clip buttons) and `docs/eval/demo_lg.md`, and exits with an error
if a demo role has no working clip.

Optional (evaluation only, not needed for the demo):
```bash
.venv-build/bin/python scripts/import_external.py --source all --n 150   # public Luganda speech: FLEURS, WAXAL, SALT
.venv-build/bin/python scripts/convert_asr.py --only waxal               # second model, for comparison
HF_HUB_OFFLINE=1 .venv/bin/python scripts/eval_asr_lg.py --n 30          # WER table -> docs/eval/asr_lg.md
HF_HUB_OFFLINE=1 .venv/bin/python scripts/eval_lang_check.py --n 30 --en data/calls/<an English note>.webm
```

## 3. Run (offline)
```bash
HF_HUB_OFFLINE=1 .venv/bin/uvicorn app.main:app --port 8000
```
Then the demo UI (Next.js), in a second terminal (`npm ci` needs internet once):
```bash
cd web && npm ci && npm run build      # once, and after every UI change
cd web && npm start                    # http://localhost:3000
```
- **Both side by side: http://localhost:3000/demo** (use this on stage)
- Farmer's phone: http://localhost:3000/phone · Officer dashboard: http://localhost:3000/officer

Fallback without Node (same features, plain HTML served by the backend): http://localhost:8000/demo.html,
`/phone.html`, `/officer.html`. Details on the Next.js app: [`web/README.md`](web/README.md).

Startup takes a little while (both speech models load). Use `localhost`, not the LAN IP: browsers only allow the microphone on
localhost or https. On a real smartphone on the same hotspot (`--host 0.0.0.0`, open `http://<laptop-ip>:8000/phone.html`)
use the clip buttons or "Upload an audio file" instead of the mic, and set `KAHAWA_LINK_BASE=http://<laptop-ip>:8000`
so the picture links in the SMS open.

Useful switches (in `.env` or before the command):

| Switch | Effect |
|---|---|
| `RESET_DB=1` | start from the synthetic seed data (the database also rebuilds itself when the schema changed) |
| `PRELOAD_ASR=0` | faster restarts; models load on the first voice note |
| `USE_LLM=0` | no Qwen |
| `KAHAWA_LANG_CHECK=0` | turn the English/Luganda language check off (use only the key the farmer pressed) |
| `KAHAWA_DB=/tmp/x.db` | scratch database |
| `KAHAWA_IMPORT_EXTERNAL=0` | don't load the public Luganda clips into a fresh database |

If the Luganda model is missing, the app still runs: Luganda voice notes get the fail-safe with the reason
"speech model not installed".

### Troubleshooting
- **`[Errno 98] address already in use`**: an old server still runs. `ss -ltnp 'sport = :8000'` shows it;
  stop it (`fuser -k 8000/tcp`, or `docker compose -f compose.offline.yml down` if it is the old Docker setup), or use `--port 8001`.
- **Old screens or Swahili text**: restart the server (the database rebuilds on start) and hard-reload the page.
- **No clip buttons on the phone** ("No Luganda clips yet"): run `make_lg_audio.py`, then `check_demo_lg.py`.
- **English speech came out as Luganda words**: press **2 = English** at the language step. The language check also
  switches automatically when it is ≥ 80% sure; the officer view then says "speech was English (farmer pressed Luganda)".
- **Microphone does not work**: open the page via `localhost`, allow the mic, or use the clip buttons / file upload.

## 4. Demo flow (about 5 minutes)
Start with `RESET_DB=1`. Phone on the left, officer on the right (http://localhost:3000/demo).
1. **Luganda call:** phone → *Kuba Kahawa (Call)* → 1 agree to recording → 1 Luganda → 1 opens links.
   Prompts play as Luganda audio, text on screen.
2. **Voice note:** in **Presenter tools**, play a synthetic clip (each button says what it will do):
   - **D2 Twig borer** or **D3 Berry borer** → direct answer → the checked-answer SMS arrives, and ~2.5 s later the
     **Visual Aid** picture (phones that show pictures; tap it to open, Back returns to the call) → answer the two keypad
     questions (trees, since when). Switch the presenter's phone type to "2 · Basic phone" (new farmer) to show text only.
   - **D1 Coffee wilt** → *"Oyogedde nti …? 1 Yee / 2 Nedda"* → press 1 → interim advice SMS, report **High priority**.
   - **D6 Unclear** → **fail-safe** SMS; the report waits in the officer inbox with the reason and an escalation report.
3. **English call, live:** press 2 = English and speak, e.g. *"There are small holes in the coffee cherries and many
   fallen berries."* → English answer (berry borer). Rehearse your wording: looser phrasing (e.g. "many fall down")
   gets the fail-safe. Or use the *Berry borer (en)* sample in Presenter tools → *Send as a call*.
4. **Officer:** inbox (village only, evidence words, severity, model, language), escalation report (Copy / Print /
   play voice note), **correct the transcript + label** the report, *Triage signals* (twig borer in Kizinga) → village
   warning, *Answer library* → approve a draft (red blister) live.
5. **Dataset tab:** clips and hours by source (`web`, `synthetic`, `external:*`) and licence; export zip.

Fallbacks on stage: typed text in Presenter tools (same pipeline, no speech step), then the plain-HTML screens at
http://localhost:8000/demo.html, then the backup video.

## 5. Tests
```bash
HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python scripts/test_extract.py
HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python scripts/test_failsafe.py
HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python scripts/test_patterns.py
.venv/bin/python scripts/test_gsm7.py                            # every SMS: GSM-7 characters, <= 2 segments
HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python -m pytest -q tests  # decisions, severity, language check, dataset, picture page (37)
HF_HUB_OFFLINE=1 .venv/bin/python scripts/eval_extractor.py --set lg --no-llm   # frozen Luganda/English eval set
HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python scripts/check_demo_lg.py           # demo clips through the real ASR
# full API journey (43 checks), against a running server:
B=http://localhost:8000 ./scripts/smoke.sh
```
Offline proof: `nmcli radio wifi off && ./scripts/offline_check.sh; nmcli radio wifi on`, and
`./scripts/no_egress_check.sh` must print `NO EGRESS: 0 outbound attempts`.

## 6. Project layout
```
app/        main.py (API), callflow.py (simulated IVR steps), asr.py (speech-to-text per language + language check),
            audio.py (8 kHz phone-line copy), extract.py (word lists + Qwen), pipeline.py (matching, fail-safe,
            severity, escalation, triage signals), dataset.py (dataset rows, stats, export), infographic.py (/i/<code>), db.py
static/     phone.html (farmer + presenter tools), officer.html (officer), demo.html, common.js/css — plain HTML, no build, no CDN
data/       lexicon_lg.json, lexicon_en.json, answers.json, prompts.json, farmers.json, seed_reports.json,
            eval_reports_lg.json (frozen eval set), demo_scripts_lg.json (demo roles)
            visual_aids/ (Visual Aid pictures, manifest.json with status per picture; web/ = phone-sized copies
            from scripts/make_visual_aids.py; only `ready` pictures of approved answers are sent, docs/PLAN-visual-aid.md)
            gitignored: calls/ (audio per call), external/ (public speech), prompts/ + demo_audio/lg/ (synthetic audio)
models/     converted speech models (gitignored)
scripts/    setup.sh, setup_build.sh, convert_asr.py, import_external.py, make_lg_audio.py (build-time),
            check_demo_lg.py, eval_asr_lg.py, eval_extractor.py, eval_lang_check.py,
            test_*.py, smoke.sh, offline_check.sh, no_egress_check.sh
tests/      pytest: test_decide.py, test_dataset.py, test_infographic.py
docs/       evidence.md (all numbers + caveats), models.md (models, data, licences), eval/ outputs
web/        Next.js demo UI (phone + officer), proxies to the backend on :8000; see web/README.md
```
Archived Swahili hackathon pieces still in the repo: `lexicon_sw.json`, `eval_reports_sw.json`, `eval_fleurs_sw.py`,
`make_demo_audio.py`, `data/demo_audio/SYNTHETIC_D*.wav`. The frozen hackathon submission is `3xpp/kahawa`
(tag `hackathon-submission`).

## 7. Not updated for the Luganda MVP yet
- `Dockerfile`, `compose.offline.yml`, `scripts/deploy_gcloud.sh`: still bake/mount only Whisper small, so Luganda voice
  notes would get the fail-safe there. Run natively (section 3) for the demo.
- English prompts have no audio (text on screen only).

## Safety design in one paragraph
The AI only transcribes and sorts. Answers come from a fixed, officer-approved library; nothing generated is ever sent to
a farmer. Exact evidence words + approved answer → answer. A near-match → the farmer confirms first. Anything unclear (low
speech confidence, unknown problem, AI guess, no approved answer) → fail-safe message + officer queue. Coffee wilt is
always escalated. Patterns are *early-warning triage signals*, not outbreak detection. The officer sees the village, never
the farmer's name; consent is asked before anything is recorded. Every clip carries its source (`web`, `synthetic`,
`external:<dataset>`) and licence.

**Licence:** our code is [MIT](LICENSE-MIT) (core) / proprietary (repo, see `../LICENSE`). Models and datasets keep their
own licences, listed in [docs/models.md](docs/models.md).
