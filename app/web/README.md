# Field Voice – web frontend (Next.js)

Separate frontend for the Field Voice demo. The Python backend (`app/`, FastAPI on :8000) is unchanged;
this app only calls its existing API. `next.config.ts` proxies `/api/*` and `/data/demo_audio/*` to
`http://127.0.0.1:8000`, so everything stays on localhost and works offline (no CDN, fonts from the local `geist` package).

## Run (two terminals, from the repo root)

    HF_HUB_OFFLINE=1 .venv/bin/uvicorn app.main:app --port 8000     # backend
    cd web && npm run build && npm start                             # frontend on http://localhost:3000

`npm install` needs internet once (setup time). For development use `npm run dev`.
Point to another backend with `FIELDVOICE_API=http://host:port`.

## Pages
- `/demo` – farmer phone + officer dashboard side by side (use this for the video)
- `/phone` – Noor's basic phone (simulated call + SMS) with presenter tools
- `/officer` – inbox with evidence words, triage signals, answer library
