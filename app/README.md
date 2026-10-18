# Kahawa, powered by Field Voice

**Offline Swahili voice reports for smallholder coffee farmers. AI sorts, a human officer decides.**
Built for the World Bank *Small AI for Development* Hackathon 2026, Challenge 04: Agriculture.

A farmer like Noor calls from a basic phone in the evening and describes what she sees on her coffee, in Swahili. On the cooperative's CPU laptop, with no internet, speech recognition (Whisper small) and a Swahili lexicon sort the report into a fixed list of coffee problems, with the exact evidence words. She gets an **officer-approved** answer from a fixed library within seconds, or, when anything is unclear, the fail-safe *"Hakuna jibu lililothibitishwa bado. Afisa atakupigia."* (no checked answer yet, the officer will call you). The extension officer sees one dashboard instead of hundreds of voice notes: reports with evidence words, early-warning triage signals, and a stacked reply. Only the officer releases answers.

> **Please note**
> - **Synthetic data, simulated call.** All farmers, reports and demo voices are SYNTHETIC (voices made with Meta MMS-TTS). The phone screen simulates a normal GSM call + SMS; in reality Noor needs no app and no internet.
> - **Hosted copy is for judges only. The real deployment runs offline** on the cooperative's laptop (see *Hosted demo* below).

**Team:** Omar · Arslan · Daniel · Tawonga

**Quick start**
```bash
./scripts/setup.sh                                                   # once, needs internet; ends with "offline-ready"
HF_HUB_OFFLINE=1 RESET_DB=1 .venv/bin/uvicorn app.main:app --port 8000
# open http://localhost:8000/demo.html  (or /phone.html + /officer.html)
```

**Demo flow:** consent → clip **D5** (exact Swahili words → instant checked answer) → **D1** (Whisper mishears → *"Je, ulisema…?"* → 1 Ndiyo) → **D4** (unclear → fail-safe) → officer: triage signal → village warning → SMS on the phone. Details below.

**Evidence:** [docs/evidence.md](docs/evidence.md) (ASR on FLEURS, extractor: 0 confident-wrong answers, language gate, end-to-end tests) · [docs/models.md](docs/models.md) (models, sizes, licences, what our data does not cover)

**Licence:** our code is [MIT](LICENSE). Third-party models and datasets keep their own licences, listed in [docs/models.md](docs/models.md). The synthetic demo audio in `data/demo_audio/` was generated with Meta MMS-TTS (`facebook/mms-tts-swh`, **CC-BY-NC 4.0, non-commercial**).

## Setup (needs internet once)

Requirements: Linux/macOS, Python 3.10+ (or [uv](https://docs.astral.sh/uv/)), [Ollama](https://ollama.com/download) running.

```bash
git clone <repo-url> field-voice && cd field-voice
./scripts/setup.sh        # venv + requirements + Whisper small + qwen2.5:1.5b, ends with "offline-ready"
```
Downloads about 1.5 GB of models into `~/.cache/huggingface` and Ollama's store, never into the repo.

## Run (offline)

```bash
HF_HUB_OFFLINE=1 RESET_DB=1 .venv/bin/uvicorn app.main:app --port 8000
```
- Noor's phone: http://localhost:8000/phone.html
- Officer dashboard: http://localhost:8000/officer.html

Use `localhost`, not the LAN IP: browsers only allow the microphone on localhost or https.
`RESET_DB=1` rebuilds the SQLite DB from the synthetic seed data. Leave it out to keep data between restarts.

## Demo flow (about 2 minutes)

1. **Phone:** click *Call* → consent prompt (Swahili) → *1 – Kubali*.
2. Record a voice note, or open **Demo fallbacks** and send clip **D5**: exact words "kutu ya kahawa" → the **approved answer** arrives immediately.
3. Send **D1**: Whisper mishears it slightly, so the phone asks *"Je, ulisema: kutu ya majani ya kahawa? 1 Ndiyo / 2 Hapana"*. Press 1 → answer; press 2 → fail-safe.
4. Send **D4** (vague, quiet) → the language check is unsure (Swahili p=0.50) → **fail-safe**: *"Hakuna jibu lililothibitishwa bado. Afisa atakupigia."* (no checked answer yet, the officer will call you). The officer sees "language unclear".
5. **Officer:** the queue shows the transcript with the evidence words highlighted. The *Early-warning triage signals* panel shows ≥3 rust reports from Ondera Juu this week → *Send warning*.
6. **Phone → SMS tab:** the warning appears.

Without a browser: `./scripts/smoke.sh` runs the whole journey through the API.
Offline proof: `nmcli radio wifi off && ./scripts/offline_check.sh; nmcli radio wifi on` (log in `docs/eval/`).

## Cooperative laptop mode (no network)
For a co-op laptop that must never talk to the internet. Build once with internet (pip, Whisper, Alpine/socat),
then start it any time, Wi-Fi on or off:
```bash
docker compose -f compose.offline.yml up -d --build   # first time, with internet
docker compose -f compose.offline.yml up -d           # afterwards
# open http://127.0.0.1:8000/demo.html  (or /phone.html + /officer.html)
```
- The backend and Qwen (Ollama, models mounted read-only from `/usr/share/ollama/.ollama/models`) sit on an
  **internal** Docker network with no gateway: any outbound connect fails with "network unreachable".
- Only a tiny socat proxy also joins a normal network, to publish `127.0.0.1:8000` on this laptop (not the LAN).
- Reports persist in the `kahawa-data` volume (`docker compose -f compose.offline.yml down -v` resets it).

Prove it makes **0 outbound attempts** (strace on every `connect()` during smoke test, demo clips D1-D5 and 30 s idle):
```bash
./scripts/no_egress_check.sh            # native .venv, port 8032
./scripts/no_egress_check.sh --docker   # same run inside a --network none container
```
Failed attempts count too (ENETUNREACH, refused, DNS queries, name-service lookups). Exit 0 prints
`NO EGRESS: 0 outbound attempts`; a built-in self-test first proves the detector catches a test connect.

## Hosted demo on Google Cloud Run (optional)

The product runs **offline on the cooperative's laptop**. A Cloud Run copy is only a convenience for judges and teammates: it uses https, so the microphone works from any browser.
The Docker image bakes in Whisper small (no downloads at runtime) and runs **without Qwen** (`USE_LLM=0`). Qwen only filled missing fields for the officer and never answered farmers, so the safety behaviour is the same.

```bash
# once: install gcloud (https://cloud.google.com/sdk/docs/install), then
gcloud auth login
./scripts/deploy_gcloud.sh <YOUR_PROJECT_ID>          # region defaults to europe-west3 (Frankfurt)
```
The script enables Run, Cloud Build and Artifact Registry, builds the Dockerfile in Cloud Build, deploys the service `kahawa` (2 vCPU, 2 GiB, max 1 instance, public), prints the URLs and runs `smoke.sh` against them.
Notes: all data is SYNTHETIC; the demo DB resets whenever the instance restarts. Anyone with the URL can use the demo, including "Reset demo data". To delete it: `gcloud run services delete kahawa --region europe-west3`.

Test the same image locally:
```bash
docker build -t kahawa . && docker run --rm -p 127.0.0.1:8090:8080 kahawa      # → http://localhost:8090
docker run --rm --network none kahawa                                            # starts fine with no network at all
```

## Changing the design (no backend needed)

The UI is plain HTML/CSS/JS with no build step, no framework and no CDN (it must work offline):

| File | What it is |
|---|---|
| `static/phone.html` | Noor's simulated basic phone. CSS is in the `<style>` block at the top; colours are variables in `:root`. |
| `static/officer.html` | Officer dashboard. Same structure: `<style>` at the top, `:root` colour variables. |
| `static/index.html` | Start page linking both. |

Just edit and reload the browser; the server serves `static/` directly.
Please keep the element `id`s and the `fetch("/api/...")` calls unchanged; those are the contract with the backend (listed in `CLAUDE.md` → *API contract*). Don't add external fonts or CDNs: the demo runs with Wi-Fi off.

## Project layout

```
app/        backend: main.py (API), asr.py (Whisper), extract.py (lexicon + Qwen), pipeline.py (matching, fail-safe, patterns), db.py (SQLite)
static/     UI (see above)
data/       lexicon_sw.json, answers.json (fixed answer library), farmers.json, seed/eval reports (SYNTHETIC), demo_audio/ (SYNTHETIC voices)
scripts/    setup.sh, smoke.sh, offline_check.sh, eval_fleurs_sw.py, eval_extractor.py, make_demo_audio.py
docs/       evidence.md, models.md, team handover (official brief kept locally, not in the repo)
```

## Evidence and models

- [docs/evidence.md](docs/evidence.md): ASR on FLEURS sw_ke (read-speech baseline), extractor accuracy on synthetic reports (0 confident-wrong answers), end-to-end checks.
- [docs/models.md](docs/models.md): model sizes and licences, "offline after side-load", and what our data does not cover.

## Safety design in one paragraph

The AI only transcribes and sorts. Answers come from a fixed, officer-approved library; nothing generated is ever sent to a farmer. Exact evidence words → answer. A near-match → the farmer confirms first. Anything unclear (not clearly Swahili, low confidence, unknown problem, AI guess, no approved answer) → fail-safe message + officer queue. Patterns are labelled *early-warning triage signals*, not outbreak detection. The officer sees the village, never the farmer's name; consent is asked on the first call.
