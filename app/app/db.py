"""SQLite storage. Rebuilt from the seed JSON files in data/ when empty or on reset."""
import json
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
DB_PATH = DATA / "fieldvoice.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS farmers(farmer_id TEXT PRIMARY KEY, name TEXT, village TEXT, phone TEXT,
  consented INTEGER DEFAULT 0, consent_at TEXT);
CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY, farmer_id TEXT, created_at TEXT, obs_date TEXT,
  village TEXT, crop TEXT, problem TEXT, symptom_tags TEXT, transcript TEXT, transcript_norm TEXT,
  evidence_spans TEXT, source TEXT, asr TEXT, confidence TEXT, failsafe INTEGER, reason TEXT,
  status TEXT, answer_id TEXT, synthetic INTEGER, input TEXT, confirmation TEXT);
CREATE TABLE IF NOT EXISTS answers(id TEXT PRIMARY KEY, problem TEXT, kind TEXT, status TEXT,
  text_sw TEXT, text_en TEXT, source TEXT, edited INTEGER DEFAULT 0, updated_at TEXT);
CREATE TABLE IF NOT EXISTS sms(id INTEGER PRIMARY KEY AUTOINCREMENT, farmer_id TEXT, created_at TEXT,
  kind TEXT, text_sw TEXT, text_en TEXT, report_id TEXT);
"""
JSON_COLS = ("symptom_tags", "evidence_spans", "source", "asr")


def now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def conn() -> sqlite3.Connection:
    c = sqlite3.connect(DB_PATH)
    c.row_factory = sqlite3.Row
    return c


def row(r) -> dict:
    d = dict(r)
    for k in JSON_COLS:
        if k in d and d[k] is not None:
            try:
                d[k] = json.loads(d[k])
            except json.JSONDecodeError:
                pass  # answers.source is plain text
    for k in ("failsafe", "synthetic", "consented", "edited"):
        if k in d and d[k] is not None:
            d[k] = bool(d[k])
    return d


def _load(name: str, default):
    p = DATA / name
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default


def init(reset: bool = False):
    if reset and DB_PATH.exists():
        DB_PATH.unlink()
    with conn() as c:
        c.executescript(SCHEMA)
        if c.execute("SELECT COUNT(*) FROM farmers").fetchone()[0]:
            return
        farmers = _load("farmers.json", [{"farmer_id": "F001", "name": "Noor", "village": "Ondera Juu",
                                          "phone": "+000-demo-001"}])
        for f in farmers:
            # Seed farmers already gave consent; Noor (F001) gets the consent prompt on her first call.
            c.execute("INSERT INTO farmers VALUES(?,?,?,?,?,?)",
                      (f["farmer_id"], f["name"], f["village"], f.get("phone"),
                       0 if f["farmer_id"] == "F001" else 1, None))
        for a in _load("answers.json", []):
            c.execute("INSERT INTO answers VALUES(?,?,?,?,?,?,?,0,?)",
                      (a["id"], a["problem"], a.get("kind", "advice"), a["status"], a["text_sw"],
                       a["text_en"], a.get("source"), now()))
    _seed_reports()


def _seed_time(days_ago: int, now: datetime) -> datetime:
    """'days_ago' back from now, but never before this ISO week's Monday: the demo's triage signal
    (>=3 reports, same problem + village + ISO week) must appear on any weekday, including Mondays.
    Clamped seeds keep their order (older stays earlier) and are never in the future."""
    t = now - timedelta(days=days_ago)
    monday = (now - timedelta(days=now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
    if t < monday:
        t = min(monday + timedelta(minutes=max(1, 60 - 10 * days_ago)), now - timedelta(seconds=days_ago))
    return t


def _seed_reports():
    from app import pipeline  # avoid import cycle
    seed = _load("seed_reports.json", {"reports": []})
    now = datetime.now()
    for r in seed["reports"]:
        created = _seed_time(r.get("days_ago", 0), now)
        pipeline.process(r["farmer_id"], {"transcript": r["text_sw"], "asr_ok": True, "input": "seed"},
                         use_llm=False, synthetic=True, created_at=created, send_sms=False,
                         report_id=r["id"])


# ---- queries -------------------------------------------------------------

def farmer(fid: str):
    with conn() as c:
        r = c.execute("SELECT * FROM farmers WHERE farmer_id=?", (fid,)).fetchone()
    return row(r) if r else None


def farmers():
    with conn() as c:
        return [row(r) for r in c.execute("SELECT farmer_id, name, village, consented FROM farmers ORDER BY farmer_id")]


def set_consent(fid: str):
    with conn() as c:
        c.execute("UPDATE farmers SET consented=1, consent_at=? WHERE farmer_id=?", (now(), fid))


def insert_report(d: dict):
    vals = {k: (json.dumps(v, ensure_ascii=False) if k in JSON_COLS else v) for k, v in d.items()}
    with conn() as c:
        c.execute(f"INSERT INTO reports({','.join(vals)}) VALUES({','.join('?' * len(vals))})",
                  list(vals.values()))


def reports():
    # Officer view: village, never the farmer's name.
    with conn() as c:
        rs = [row(r) for r in c.execute("SELECT * FROM reports ORDER BY created_at DESC")]
    for r in rs:
        r.pop("farmer_id", None)
    return rs


def report(rid: str):
    with conn() as c:
        r = c.execute("SELECT * FROM reports WHERE id=?", (rid,)).fetchone()
    return row(r) if r else None


def update_report(rid: str, **kw):
    with conn() as c:
        c.execute(f"UPDATE reports SET {','.join(k + '=?' for k in kw)} WHERE id=?", [*kw.values(), rid])


def next_report_id() -> str:
    with conn() as c:
        n = c.execute("SELECT COUNT(*) FROM reports WHERE input!='seed'").fetchone()[0]
    return f"R{n + 1:03d}"


def answers():
    with conn() as c:
        return [row(r) for r in c.execute("SELECT * FROM answers ORDER BY problem, kind")]


def answer(aid: str):
    with conn() as c:
        r = c.execute("SELECT * FROM answers WHERE id=?", (aid,)).fetchone()
    return row(r) if r else None


def approved_answer(problem: str, kind: str = "advice"):
    with conn() as c:
        r = c.execute("SELECT * FROM answers WHERE problem=? AND kind=? AND status='approved' LIMIT 1",
                      (problem, kind)).fetchone()
    return row(r) if r else None


def update_answer(aid: str, **kw):
    kw["updated_at"] = now()
    with conn() as c:
        c.execute(f"UPDATE answers SET {','.join(k + '=?' for k in kw)} WHERE id=?", [*kw.values(), aid])


def send_sms(fid: str, kind: str, text_sw: str, text_en: str, report_id: str | None = None) -> int:
    with conn() as c:
        cur = c.execute("INSERT INTO sms(farmer_id, created_at, kind, text_sw, text_en, report_id) VALUES(?,?,?,?,?,?)",
                        (fid, now(), kind, text_sw, text_en, report_id))
        return cur.lastrowid


def sms_for(fid: str):
    with conn() as c:
        return [row(r) for r in c.execute("SELECT * FROM sms WHERE farmer_id=? ORDER BY id DESC", (fid,))]


def all_reports():
    """Internal use (clusters, registry): includes farmer_id. Never return this to the officer UI."""
    with conn() as c:
        return [row(r) for r in c.execute("SELECT * FROM reports ORDER BY created_at DESC")]


def registry():
    # Registry built from calls: no names, only what the cooperative needs to reach the farm.
    with conn() as c:
        fs = [row(r) for r in c.execute("SELECT farmer_id, village, consented, consent_at FROM farmers ORDER BY farmer_id")]
        stats = {r["farmer_id"]: (r["n"], r["last"]) for r in c.execute(
            "SELECT farmer_id, COUNT(*) n, MAX(created_at) last FROM reports GROUP BY farmer_id")}
        crops = {}
        for r in c.execute("SELECT DISTINCT farmer_id, crop FROM reports WHERE crop IS NOT NULL AND crop!='unknown'"):
            crops.setdefault(r["farmer_id"], []).append(r["crop"])
    for f in fs:
        n, last = stats.get(f["farmer_id"], (0, None))
        f.update(reports=n, last_report_at=last, crops=sorted(crops.get(f["farmer_id"], [])))
    return fs


def farmers_in(village: str):
    with conn() as c:
        return [r["farmer_id"] for r in c.execute("SELECT farmer_id FROM farmers WHERE village=?", (village,))]
