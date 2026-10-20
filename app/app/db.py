"""SQLite storage. Rebuilt from the seed JSON files in data/ when empty or on reset."""
import json
import os
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
DB_PATH = Path(os.getenv("KAHAWA_DB", str(DATA / "fieldvoice.db")))  # KAHAWA_DB: tests / scratch runs

SCHEMA = """
CREATE TABLE IF NOT EXISTS farmers(farmer_id TEXT PRIMARY KEY, name TEXT, village TEXT, phone TEXT,
  consented INTEGER DEFAULT 0, consent_at TEXT, lang TEXT, phone_type TEXT);
CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY, farmer_id TEXT, created_at TEXT, obs_date TEXT,
  village TEXT, crop TEXT, problem TEXT, symptom_tags TEXT, transcript TEXT, transcript_norm TEXT,
  evidence_spans TEXT, source TEXT, asr TEXT, confidence TEXT, failsafe INTEGER, reason TEXT,
  status TEXT, answer_id TEXT, synthetic INTEGER, input TEXT, confirmation TEXT, lang TEXT, priority TEXT,
  severity TEXT, severity_why TEXT,
  label_problem TEXT, label_severity TEXT, label_basis TEXT, labelled_at TEXT);
CREATE TABLE IF NOT EXISTS answers(id TEXT PRIMARY KEY, problem TEXT, kind TEXT, status TEXT,
  text_local TEXT, text_en TEXT, source TEXT, edited INTEGER DEFAULT 0, updated_at TEXT, lang TEXT,
  steps_local TEXT, steps_en TEXT);
CREATE TABLE IF NOT EXISTS sms(id INTEGER PRIMARY KEY AUTOINCREMENT, farmer_id TEXT, created_at TEXT,
  kind TEXT, text_local TEXT, text_en TEXT, report_id TEXT, lang TEXT,
  channel TEXT DEFAULT 'sms', media TEXT);  -- channel visual_aid: picture guide (media = problem), see visual_aid.py
-- One row per call (simulated today, real phone line later). Audio is kept only after consent.
CREATE TABLE IF NOT EXISTS calls(call_id TEXT PRIMARY KEY, farmer_id TEXT, started_at TEXT, ended_at TEXT,
  step TEXT, source TEXT, lang TEXT, consent_version TEXT, consent_at TEXT, refused INTEGER DEFAULT 0,
  phone_type TEXT, trees TEXT, since TEXT, report_id TEXT, audio_path TEXT, audio_sha256 TEXT,
  audio_bytes INTEGER, duration_s REAL, sample_rate INTEGER, mime TEXT, audio_8k_path TEXT,
  -- dataset fields (PLAN T2): every audio clip is one dataset row
  licence TEXT, asr_model TEXT, transcript_machine TEXT, transcript_corrected TEXT, corrected_at TEXT,
  speaker_hash TEXT, split TEXT, external_id TEXT);
"""
# Bump when SCHEMA changes: an older data/fieldvoice.db (gitignored, rebuilt from seed JSON) is rebuilt at startup.
SCHEMA_VERSION = 9
DEFAULT_LANG = os.getenv("KAHAWA_DEFAULT_LANG", "lg")
JSON_COLS = ("symptom_tags", "evidence_spans", "source", "asr", "severity_why", "steps_local", "steps_en")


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
    if DB_PATH.exists() and not reset:
        with conn() as c:
            reset = c.execute("PRAGMA user_version").fetchone()[0] != SCHEMA_VERSION
    with conn() as c:
        if reset:  # drop tables instead of deleting the file (works on read-only-delete mounts too)
            for (t,) in c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").fetchall():
                c.execute(f"DROP TABLE {t}")
        c.executescript(SCHEMA)
        c.execute(f"PRAGMA user_version={SCHEMA_VERSION}")
        if c.execute("SELECT COUNT(*) FROM farmers").fetchone()[0]:
            return
        farmers = _load("farmers.json", [{"farmer_id": "F001", "name": "Nakato", "village": "Lukolo",
                                          "phone": "+000-demo-001"}])
        for f in farmers:
            # Seed farmers already gave consent; the demo farmer (F001) gets the consent prompt on her first call.
            c.execute("INSERT INTO farmers(farmer_id, name, village, phone, consented, consent_at, lang, phone_type)"
                      " VALUES(?,?,?,?,?,?,?,?)",
                      (f["farmer_id"], f["name"], f["village"], f.get("phone"),
                       0 if f["farmer_id"] == "F001" else 1, None, f.get("lang", DEFAULT_LANG), f.get("phone_type")))
        for a in _load("answers.json", []):
            c.execute("INSERT INTO answers(id, problem, kind, status, text_local, text_en, source, edited, updated_at, lang,"
                      " steps_local, steps_en) VALUES(?,?,?,?,?,?,?,0,?,?,?,?)",
                      (a["id"], a["problem"], a.get("kind", "advice"), a["status"], a["text_local"],
                       a["text_en"], a.get("source"), now(), a.get("lang", DEFAULT_LANG),
                       json.dumps(a["steps_local"], ensure_ascii=False) if a.get("steps_local") else None,
                       json.dumps(a["steps_en"], ensure_ascii=False) if a.get("steps_en") else None))
    _seed_reports()
    ext = DATA / "external" / "manifest.jsonl"  # public speech clips (scripts/import_external.py), if downloaded
    if ext.exists() and os.getenv("KAHAWA_IMPORT_EXTERNAL", "1") == "1":
        from app import dataset
        dataset.import_external(ext)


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
        pipeline.process(r["farmer_id"], {"transcript": r["text_local"], "asr_ok": True, "input": "seed",
                                          "lang": r.get("lang")},
                         use_llm=False, synthetic=True, created_at=created, send_sms=False,
                         report_id=r["id"])


# ---- queries -------------------------------------------------------------

def farmer(fid: str):
    with conn() as c:
        r = c.execute("SELECT * FROM farmers WHERE farmer_id=?", (fid,)).fetchone()
    return row(r) if r else None


def farmers():
    with conn() as c:
        return [row(r) for r in c.execute("SELECT farmer_id, name, village, consented, lang, phone_type FROM farmers ORDER BY farmer_id")]


def set_consent(fid: str):
    with conn() as c:
        c.execute("UPDATE farmers SET consented=1, consent_at=? WHERE farmer_id=?", (now(), fid))


def insert_report(d: dict):
    vals = {k: (json.dumps(v, ensure_ascii=False) if k in JSON_COLS else v) for k, v in d.items()}
    with conn() as c:
        c.execute(f"INSERT INTO reports({','.join(vals)}) VALUES({','.join('?' * len(vals))})",
                  list(vals.values()))


def reports():
    # Officer view: village, never the farmer's name. call_id + corrected transcript for the dataset block.
    with conn() as c:
        rs = [row(r) for r in c.execute(
            "SELECT r.*, c.call_id AS call_id, c.transcript_corrected AS transcript_corrected,"
            " c.audio_path IS NOT NULL AS has_audio,"
            " (SELECT s.media FROM sms s WHERE s.report_id = r.id AND s.kind = 'visual_aid' ORDER BY s.id DESC LIMIT 1)"
            " AS visual_aid FROM reports r LEFT JOIN calls c ON c.report_id = r.id"
            " ORDER BY r.created_at DESC")]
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


def send_sms(fid: str, kind: str, text_local: str, text_en: str, report_id: str | None = None,
             lang: str | None = None, problem: str | None = None) -> int:
    with conn() as c:
        f = c.execute("SELECT lang, phone_type FROM farmers WHERE farmer_id=?", (fid,)).fetchone()
        if lang is None:
            lang = (f["lang"] if f else None) or DEFAULT_LANG
    # No link in the SMS any more: phones that show pictures get the Visual Aid as a second message (decision 2026-10-20).
    with conn() as c:
        if lang == "en":  # English-speaking farmer: the SMS is the English text (library answers are bilingual)
            text_local = text_en
        ts = now()
        cur = c.execute("INSERT INTO sms(farmer_id, created_at, kind, text_local, text_en, report_id, lang, channel)"
                        " VALUES(?,?,?,?,?,?,?,'sms')", (fid, ts, kind, text_local, text_en, report_id, lang))
        sid = cur.lastrowid
    if kind == "answer" and problem and f and f["phone_type"] == "smart":
        from app import visual_aid
        if visual_aid.for_problem(problem):  # approved answer + ready picture: send it right after the SMS
            cl, ce = visual_aid.caption(problem, lang)
            with conn() as c:
                c.execute("INSERT INTO sms(farmer_id, created_at, kind, text_local, text_en, report_id, lang, channel, media)"
                          " VALUES(?,?,'visual_aid',?,?,?,?,'visual_aid',?)", (fid, ts, cl, ce, report_id, lang, problem))
    return sid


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


def update_farmer(fid: str, **kw):
    with conn() as c:
        c.execute(f"UPDATE farmers SET {','.join(k + '=?' for k in kw)} WHERE farmer_id=?", [*kw.values(), fid])


# ---- calls ---------------------------------------------------------------

def insert_call(d: dict):
    with conn() as c:
        c.execute(f"INSERT INTO calls({','.join(d)}) VALUES({','.join('?' * len(d))})", list(d.values()))


def call(cid: str):
    with conn() as c:
        r = c.execute("SELECT * FROM calls WHERE call_id=?", (cid,)).fetchone()
    return row(r) if r else None


def call_for_report(rid: str):
    with conn() as c:
        r = c.execute("SELECT * FROM calls WHERE report_id=?", (rid,)).fetchone()
    return row(r) if r else None


def update_call(cid: str, **kw):
    if kw:
        with conn() as c:
            c.execute(f"UPDATE calls SET {','.join(k + '=?' for k in kw)} WHERE call_id=?", [*kw.values(), cid])


def calls():
    with conn() as c:
        return [row(r) for r in c.execute("SELECT * FROM calls ORDER BY started_at DESC")]


def farmers_in(village: str):
    with conn() as c:
        return [r["farmer_id"] for r in c.execute("SELECT farmer_id FROM farmers WHERE village=?", (village,))]
