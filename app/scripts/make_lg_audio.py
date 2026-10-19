"""BUILD-TIME ONLY (needs internet + SUNBIRD_API_TOKEN in .env): make SYNTHETIC Luganda audio with Sunbird AI TTS.

    .venv-build/bin/python scripts/make_lg_audio.py                 # prompts + 20 eval/demo clips
    .venv-build/bin/python scripts/make_lg_audio.py --only prompts  # or: --only clips ; --force to redo ; --list-voices

Writes (16 kHz mono int16 WAV, gitignored, with a README naming every file as SYNTHETIC):
  data/prompts/lg/<step>.wav                 IVR prompts from data/prompts.json (played by the browser phone)
  data/demo_audio/lg/SYNTHETIC_LG_<id>.wav   the 20 Luganda sentences of the frozen eval set data/eval_reports_lg.json
Then run the offline check: HF_HUB_OFFLINE=1 .venv/bin/python scripts/check_demo_lg.py

Never imported by the app (CLAUDE.md: offline at runtime). API: POST https://api.sunbird.ai/tasks/audio/speech
(sunbird-orpheus-tts). Sunbird's docs state no terms/licence for the output: check before using it outside the demo.
"""
import argparse
import io
import json
import os
import sys
import time
from datetime import date
from pathlib import Path

import requests

APP = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP))
from app import audio as au  # noqa: E402  (numpy + PyAV only, no network)

API = os.getenv("SUNBIRD_API_BASE", "https://api.sunbird.ai")
PROMPT_DIR = APP / "data" / "prompts" / "lg"
CLIP_DIR = APP / "data" / "demo_audio" / "lg"
RATE = 16000


def token() -> str:
    try:
        from dotenv import load_dotenv
        load_dotenv(APP / ".env", override=False)
    except ImportError:
        pass
    t = (os.getenv("SUNBIRD_API_TOKEN") or "").strip()
    if not t:
        sys.exit("SUNBIRD_API_TOKEN is empty: put your Sunbird API token in app/.env (https://api.sunbird.ai, account page).")
    return t


def tts(session, text: str, voice: str, seed: int) -> bytes:
    body = {"text": text, "voice": voice, "language": "lug", "response_mode": "url", "seed": seed}
    for attempt in range(5):
        r = session.post(f"{API}/tasks/audio/speech", json=body, timeout=180)
        if r.status_code in (401, 403):
            sys.exit(f"Sunbird refused the token ({r.status_code}): {r.text[:300]}\n"
                     "Tokens can expire: get a fresh one on your Sunbird account page and update app/.env.")
        if r.status_code in (429, 500, 502, 503, 504):
            wait = 5 * (attempt + 1)
            print(f"  {r.status_code}, retry in {wait}s", flush=True)
            time.sleep(wait)
            continue
        if r.status_code != 200:
            sys.exit(f"Sunbird error {r.status_code}: {r.text[:500]}")
        url = r.json().get("audio_url")
        if not url:
            sys.exit(f"no audio_url in Sunbird reply: {r.text[:500]}")
        a = requests.get(url, timeout=120)
        a.raise_for_status()
        return a.content
    sys.exit("Sunbird kept failing (rate limit / server error); try again later.")


def save(raw: bytes, path: Path) -> float:
    x = au.decode(io.BytesIO(raw), RATE)
    path.parent.mkdir(parents=True, exist_ok=True)
    au.write_wav(str(path), x, RATE)
    return len(x) / RATE


def readme(path: Path, title: str, rows: list, extra: str = ""):
    lines = [f"# SYNTHETIC — {title}", "",
             "Generated speech, NOT a real person or farmer. Sunbird AI TTS (sunbird-orpheus-tts) via "
             f"`{API}/tasks/audio/speech`, language `lug`, on {date.today().isoformat()} by `scripts/make_lg_audio.py`.",
             "Text written by the team/Claude without a native speaker (review pending). "
             "Sunbird's docs state no terms/licence for TTS output: check before use outside the demo.",
             "Format: 16 kHz mono int16 WAV. Source label in the app/dataset: `synthetic`.", ""]
    if extra:
        lines += [extra, ""]
    lines += ["| file | voice | seconds | text |", "|---|---|---|---|"]
    lines += [f"| `{f}` | {v} | {s:.1f} | {t} |" for f, v, s, t in rows]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", choices=["prompts", "clips"])
    ap.add_argument("--force", action="store_true", help="regenerate files that already exist")
    ap.add_argument("--list-voices", action="store_true")
    a = ap.parse_args()
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {token()}", "Content-Type": "application/json",
                      "accept": "application/json"})
    if a.list_voices:
        r = s.get(f"{API}/tasks/voice/speakers", params={"language": "lug"}, timeout=60)
        print(r.status_code, r.text[:2000])
        return
    cfg = json.loads((APP / "data" / "demo_scripts_lg.json").read_text(encoding="utf-8"))
    voices, pvoice = cfg["voices"], cfg["prompt_voice"]

    if a.only in (None, "prompts"):
        steps = json.loads((APP / "data" / "prompts.json").read_text(encoding="utf-8"))["steps"]
        rows = []
        for i, (step, p) in enumerate(steps.items()):
            out = PROMPT_DIR / f"{step}.wav"
            if out.exists() and not a.force:
                print(f"skip {out.name} (exists)")
            else:
                print(f"prompt {step}: {p['lg'][:60]}", flush=True)
                save(tts(s, p["lg"], pvoice, 1234 + i), out)
            rows.append((out.name, pvoice, au.decode(str(out), RATE).size / RATE, p["lg"]))
        readme(PROMPT_DIR / "README.md", "Luganda IVR prompts", rows,
               "The confirm question ('Oyogedde nti: …?') names the problem, so it stays text-only.")

    if a.only in (None, "clips"):
        reports = [r for r in json.loads((APP / "data" / "eval_reports_lg.json").read_text(encoding="utf-8"))["reports"]
                   if r["id"].startswith("L")]
        rows = []
        for i, r in enumerate(reports):
            v = voices[i % len(voices)]
            out = CLIP_DIR / f"SYNTHETIC_LG_{r['id']}.wav"
            if out.exists() and not a.force:
                print(f"skip {out.name} (exists)")
            else:
                print(f"clip {r['id']} ({v}): {r['text'][:60]}", flush=True)
                save(tts(s, r["text"], v, 1234 + i), out)
            rows.append((out.name, v, au.decode(str(out), RATE).size / RATE, r["text"]))
        readme(CLIP_DIR / "README.md", "Luganda demo/eval voice notes", rows,
               "Text = the 20 Luganda sentences of the frozen eval set `data/eval_reports_lg.json` (ids L01–L20). "
               "Which clip plays which demo role: `clips.json`, written by `scripts/check_demo_lg.py`.")
    print("done. Next (offline): HF_HUB_OFFLINE=1 .venv/bin/python scripts/check_demo_lg.py")


if __name__ == "__main__":
    main()
