"""Offline check of the SYNTHETIC Luganda clips through the real app (PLAN T4 "Done when").

    HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python scripts/check_demo_lg.py            # 2 runs, clean + phone-line
    HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python scripts/check_demo_lg.py --runs 1 --no-phone-line

Every clip in data/demo_audio/lg/ goes through a full simulated call in-process (temp DB, temp call folder: the
demo database is not touched): keypad -> voice note (source=synthetic) -> offline ASR -> lexicon -> decide().
Writes:
  data/demo_audio/lg/clips.json  the 6 demo roles (data/demo_scripts_lg.json): first candidate whose clean-audio outcome
                                 is the expected one in EVERY run; the phone's presenter buttons read this file
  docs/eval/demo_lg.md           all clips, all runs (report this, not only the picks: picking = selection)
Exit 1 if a role has no working clip.
"""
import argparse
import json
import os
import sys
import tempfile
from pathlib import Path

os.environ.setdefault("USE_LLM", "0")
os.environ["KAHAWA_IMPORT_EXTERNAL"] = "0"
os.environ["PRELOAD_ASR"] = "0"
APP = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP))
os.chdir(APP)
from app import offline  # noqa: E402,F401  (first)
from app import dataset, db, main  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

CLIP_DIR = APP / "data" / "demo_audio" / "lg"
KEYS = {"consent": "1", "lang": "1", "phone_type": "1"}


def outcome(r: dict) -> str:
    if r.get("needs_confirmation"):
        return "confirm:" + str((r.get("fields") or {}).get("problem"))
    if r.get("failsafe"):
        return "failsafe"
    return "answer:" + str((r.get("fields") or {}).get("problem"))


def one_call(c, wav: Path, phone_line: bool) -> dict:
    v = c.post("/api/call/start", json={"farmer_id": "F002"}).json()
    for _ in range(5):
        if v["step"] == "record":
            break
        v = c.post("/api/call/key", json={"call_id": v["call_id"], "step": v["step"], "key": KEYS[v["step"]]}).json()
    assert v["step"] == "record", v
    data = {"call_id": v["call_id"], "source": "synthetic"}
    if phone_line:
        data["phone_line"] = "true"
    r = c.post("/api/call/report", data=data, files={"audio": (wav.name, wav.read_bytes(), "audio/wav")})
    assert r.status_code == 200, r.text
    r = r.json()
    row = db.call(r["call_id"])
    assert row["source"] == "synthetic" and row["licence"].startswith("SYNTHETIC"), row
    return {"outcome": outcome(r), "transcript": (r.get("asr") or {}).get("transcript", ""), "reason": r.get("reason", ""),
            "priority": db.report(r["report_id"]).get("priority")}


def main_():
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs", type=int, default=2)
    ap.add_argument("--no-phone-line", action="store_true")
    ap.add_argument("--dir", type=Path, default=CLIP_DIR, help="clip folder (default data/demo_audio/lg)")
    ap.add_argument("--out", type=Path, default=APP / "docs" / "eval" / "demo_lg.md")
    ap.add_argument("--ids", help="only run these clip ids (e.g. L01,L02); reuse the saved results for the others")
    a = ap.parse_args()
    clip_dir = a.dir
    cache = a.out.with_suffix(".json")
    wavs = sorted(clip_dir.glob("SYNTHETIC_LG_*.wav"))
    only = set(a.ids.split(",")) if a.ids else None
    if not wavs:
        sys.exit("no clips in data/demo_audio/lg/: run scripts/make_lg_audio.py first (build-time, needs internet)")
    cfg = json.loads((APP / "data" / "demo_scripts_lg.json").read_text(encoding="utf-8"))
    gold = {r["id"]: r for r in json.loads((APP / "data" / "eval_reports_lg.json").read_text(encoding="utf-8"))["reports"]}

    tmp = Path(tempfile.mkdtemp(prefix="kahawa-demo-check-"))
    db.DB_PATH = tmp / "check.db"
    db.init(reset=True)
    main.CALLS_DIR = tmp / "data" / "calls"
    dataset.APP_DIR = tmp
    c = TestClient(main.app)
    conds = ["clean"] + ([] if a.no_phone_line else ["phone_line"])
    res = json.loads(cache.read_text(encoding="utf-8")) if only and cache.exists() else {}  # id -> cond -> [runs]
    for w in wavs:
        cid = w.stem.replace("SYNTHETIC_LG_", "")
        if only is not None and cid not in only:
            continue
        res[cid] = {k: [] for k in conds}
        for run in range(a.runs):
            for k in conds:
                o = one_call(c, w, k == "phone_line")
                res[cid][k].append(o)
                print(f"{cid} run{run + 1} {k:10s} {o['outcome']:34s} | {o['transcript'][:60]} | {o['reason'][:50]}", flush=True)

    def fits(role, out):
        """role["expect"]: acceptable outcomes in order of preference; "confirm" alone = asks for any real problem."""
        for e in role["expect"]:
            if e == "confirm" and out.startswith("confirm:") and out != "confirm:unknown_other":
                return True
            if out == (e if e == "failsafe" else f"{e}:{role['problem']}"):
                return True
        return False

    def rank(role, x):  # first expect-option that every clean run fits, then candidate order
        for i, e in enumerate(role["expect"]):
            if all(fits({**role, "expect": [e]}, o["outcome"]) for o in res[x]["clean"]):
                return i
        return None

    picks, missing = [], []
    for role in cfg["roles"]:
        ok = [(rank(role, x), n, x) for n, x in enumerate(role["candidates"]) if x in res]
        ok = sorted(t for t in ok if t[0] is not None)
        if not ok:
            missing.append(role["role"])
            continue
        x = ok[0][2]
        pl = res[x].get("phone_line")
        picks.append({"role": role["role"], "id": f"LG_{x}", "eval_id": x, "title": role["title"],
                      "file": f"lg/SYNTHETIC_LG_{x}.wav", "text": gold[x]["text"], "expect": role["expect"],
                      "clean": res[x]["clean"][0]["outcome"],
                      "phone_line": (pl[0]["outcome"] if pl and len({o["outcome"] for o in pl}) == 1 else
                                     "varies" if pl else None),
                      "runs": a.runs})
    (clip_dir / "clips.json").write_text(json.dumps({"_note": "Written by scripts/check_demo_lg.py: measured with "
                                                     "the real offline ASR. SYNTHETIC voices, not farmers.",
                                                     "clips": picks}, ensure_ascii=False, indent=1), encoding="utf-8")

    res = dict(sorted(res.items()))
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
    lines = ["# Luganda demo clips: SYNTHETIC TTS -> offline ASR -> lexicon -> decide", "",
             f"`scripts/check_demo_lg.py`, {a.runs} run(s) per condition. Text = frozen eval set (L01–L20), "
             "Sunbird TTS voices (clean, studio-like: optimistic vs real phone calls). Same author wrote text and lexicon.", "",
             "| id | gold | " + " | ".join(conds) + " | transcript (clean, run 1) |", "|---|---|" + "---|" * len(conds) + "---|"]
    n_ok = {k: 0 for k in conds}
    for cid, r in res.items():
        g = gold.get(cid, {}).get("gold", {}).get("problem", "?")
        cells = []
        for k in conds:
            outs = {o["outcome"] for o in r[k]}
            cell = outs.pop() if len(outs) == 1 else "varies: " + "/".join(sorted({o["outcome"] for o in r[k]}))
            good = cell in (f"answer:{g}", f"confirm:{g}") or \
                   (cell == "failsafe" and g in ("unknown_other", "coffee_red_blister", "leaf_caterpillars"))
            n_ok[k] += good
            cells.append(cell + ("" if good else " ✗"))
        lines.append(f"| {cid} | {g} | " + " | ".join(cells) + f" | {r['clean'][0]['transcript'][:90]} |")
    lines += ["", "OK = answer for the gold problem, a confirm question naming the gold problem, or the fail-safe for "
              "unknown/draft-answer problems (red blister and caterpillars have no approved answer yet). "
              "WRONG = an answer or confirm naming another problem (the dangerous case).", ""]
    for k in conds:
        first = [r[k][0]["outcome"] for r in res.values()]
        golds = [gold.get(c, {}).get("gold", {}).get("problem") for c in res]
        n_ans = sum(o == f"answer:{g}" for o, g in zip(first, golds))
        n_conf = sum(o == f"confirm:{g}" for o, g in zip(first, golds))
        n_wrong = sum(o.split(":")[0] in ("answer", "confirm") and o.split(":", 1)[1] != g for o, g in zip(first, golds))
        lines.append(f"- {k}: {n_ok[k]}/{len(res)} OK; direct answer {n_ans}, asks to confirm {n_conf}, "
                     f"fail-safe {first.count('failsafe')}, WRONG {n_wrong}")
    lines += ["", "Demo picks (clips.json): " + ", ".join(f"{p['role']}={p['eval_id']}" for p in picks)
              + (f"; NO working clip for {', '.join(missing)}" if missing else "")]
    out = a.out
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines[-len(conds) - 2:]))
    print(f"wrote {clip_dir / 'clips.json'} and {out}")
    sys.exit(1 if missing else 0)


if __name__ == "__main__":
    main_()
