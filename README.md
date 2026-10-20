# Kahawa platform (private)

Kahawa, powered by Field Voice: offline voice reports on coffee pests and diseases for Luganda- and English-speaking
farmers in central Uganda. AI transcribes and sorts; an extension officer decides.

**Status (2026-10-20, end of day):** Luganda MVP built and tested for the investor/donor demo on Thursday 2026-10-22
(branch `feature/luganda-mvp`). Code freeze Wednesday 12:00. Details: [`docs/PROGRESS.md`](docs/PROGRESS.md).

## Where things are
- `app/`: the product: FastAPI backend, Next.js demo UI (`app/web/`) and plain-HTML fallback screens (`app/static/`).
  **How to set up, run, demo and test: [`app/README.md`](app/README.md).**
- `app/docs/evidence.md`: every measured number with its caveats. `app/docs/models.md`: models, data, licences.
- `docs/PROGRESS.md`: done / still to do / open decisions / where to start tomorrow. `docs/PLAN.md`: build plan with
  checkboxes. `docs/DEVLOG.md`: day-by-day log of what was built, decided and found.
- `CLAUDE.md`: project rules (offline, safety, data honesty) for anyone, human or AI, working on the code.
- `landing/`: landing page for [kahawa.site](https://kahawa.site) (static HTML, no build).

## Quick start (Linux/macOS; full steps in `app/README.md`)
```bash
cd app
cp .env.example .env                 # add HF_TOKEN and SUNBIRD_API_TOKEN
# once, with internet:
./scripts/setup.sh                   # app venv + English speech model
./scripts/setup_build.sh && .venv-build/bin/python scripts/convert_asr.py --only allandclive   # Luganda speech model
.venv-build/bin/python scripts/make_lg_audio.py                                                # Luganda prompts + demo clips
# offline from here on:
HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python scripts/check_demo_lg.py   # picks the 6 demo clip buttons
HF_HUB_OFFLINE=1 .venv/bin/uvicorn app.main:app --port 8000
# second terminal: the demo UI (npm ci needs internet once)
cd web && npm ci && npm run build && npm start
# open http://localhost:3000/demo (phone + officer side by side); fallback: http://localhost:8000/demo.html
```

Landing page preview: `python3 -m http.server -d landing 8099` → http://localhost:8099

## Branches
- `main`: state before the Luganda MVP.
- `feature/luganda-mvp`: the Luganda MVP for the 2026-10-22 demo.

## Note on content
Calls are simulated in the browser (no telephony yet). All demo data (farmers, villages, reports, voices) is
synthetic; there are no real farmer recordings yet. Luganda text and agronomy are drafts pending native-speaker and
agronomist review.

## Licence
Proprietary. Copyright 2026 Kahawa team. All rights reserved. See LICENSE.
The original offline pipeline (hackathon build, Swahili) remains MIT-licensed and public in
[3xpp/kahawa](https://github.com/3xpp/kahawa) (tag `hackathon-submission`).
