# Kahawa platform (private)

Kahawa, powered by Field Voice: offline voice reports on coffee pests and diseases for Luganda- and English-speaking
farmers in central Uganda. AI transcribes and sorts; an extension officer decides.

## Where things are
- `app/`: the product (FastAPI backend + plain-HTML phone and officer screens). **How to set up and run: [`app/README.md`](app/README.md).**
- `docs/PROGRESS.md`: what is done, what is not verified yet, what remains. `docs/PLAN.md`: day-by-day build plan.
- `CLAUDE.md`: project rules (offline, safety, data honesty) for anyone, human or AI, working on the code.
- `landing/`: landing page for [kahawa.site](https://kahawa.site) (static HTML, no build).

## Quick start (details and the Luganda model in `app/README.md`)
```bash
cd app
cp .env.example .env               # add HF_TOKEN
./scripts/setup.sh                 # once, needs internet
./scripts/setup_build.sh && .venv-build/bin/python scripts/convert_asr.py --only allandclive   # Luganda model, once
HF_HUB_OFFLINE=1 .venv/bin/uvicorn app.main:app --port 8000
# open http://localhost:8000/phone.html and http://localhost:8000/officer.html
```

Landing page preview: `python3 -m http.server -d landing 8099` → http://localhost:8099

## Branches
- `main`: state before the Luganda MVP.
- `feature/luganda-mvp`: the Luganda MVP for the 2026-10-22 demo (work in progress).

## Note on content
All demo data (farmers, villages, reports, voices) is synthetic. Luganda text is a draft pending native-speaker review.

## Licence
Proprietary. Copyright 2026 Kahawa team. All rights reserved. See LICENSE.
The original offline pipeline (hackathon build, Swahili) remains MIT-licensed and public in
[3xpp/kahawa](https://github.com/3xpp/kahawa) (tag `hackathon-submission`).
