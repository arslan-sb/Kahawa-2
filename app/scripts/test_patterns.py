#!/usr/bin/env python3
"""Tests for the early-warning triage signal (pipeline.patterns: >= PATTERN_MIN reports, same problem +
village + ISO week) and for the "village, never name" rule on /api/reports and /api/patterns.
Plain Python, no pytest.

Prints "ok <case>" / "FAIL <case>: expected .. got .." per case, exits 1 if any case fails.
Isolated temp DB (never data/fieldvoice.db), no Ollama, no audio/ASR (typed transcripts). Run from anywhere:
    cd app && HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python scripts/test_patterns.py
"""
import json
import os
import re
import shutil
import sys
import tempfile
from datetime import datetime
from pathlib import Path

os.environ["USE_LLM"] = "0"
APP = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP))
from app import offline  # noqa: E402,F401  (must be first: disables onnxruntime telemetry)
from app import db, pipeline  # noqa: E402

RUST_LUKOLO = "Ebikoola biriko obuwunga bwa kyenvu e Lukolo"
RUST_KIZINGA = "Ebikoola biriko obuwunga bwa kyenvu e Kizinga"
WED_W41 = datetime(2026, 10, 7, 9, 0)    # Wednesday, 2026-W41
SUN_W41 = datetime(2026, 10, 11, 18, 0)  # Sunday, last day of 2026-W41
MON_W42 = datetime(2026, 10, 12, 8, 0)   # Monday, first day of 2026-W42
FAILED = 0


def check(case, expected, got):
    global FAILED
    if expected == got:
        print(f"ok {case}")
    else:
        FAILED += 1
        print(f"FAIL {case}: expected {expected!r} got {got!r}")


def add(fid, text, created_at):
    r = pipeline.process(fid, {"transcript": text, "asr_ok": True, "input": "typed"},
                         use_llm=False, send_sms=False, created_at=created_at)
    return r["report_id"]


def clear_reports():
    with db.conn() as c:
        c.execute("DELETE FROM reports")


def strings(v):
    """Every string in a JSON value: dict keys and values, list items, recursively."""
    if isinstance(v, str):
        yield v
    elif isinstance(v, dict):
        for k, x in v.items():
            yield from strings(k)
            yield from strings(x)
    elif isinstance(v, list):
        for x in v:
            yield from strings(x)


tmp = tempfile.mkdtemp()
try:
    db.DB_PATH = Path(tmp) / "test_patterns.db"
    db.init(reset=True)

    # 3 reports, same problem + village + ISO week -> exactly one early-warning triage signal
    clear_reports()
    ids = [add(fid, RUST_LUKOLO, WED_W41) for fid in ("F001", "F002", "F003")]
    ps = pipeline.patterns()
    check("3 same week: one triage signal", 1, len(ps))
    if ps:
        p = ps[0]
        check("3 same week: problem", "coffee_leaf_rust", p["problem"])
        check("3 same week: village", "Lukolo", p["village"])
        check("3 same week: week", "2026-W41", p["week"])
        check("3 same week: count", 3, p["count"])
        check("3 same week: report_ids", sorted(ids), sorted(p["report_ids"]))
        check("3 same week: label", "early-warning triage signal", p["label"])

    # Below the threshold: no signal
    clear_reports()
    for fid in ("F001", "F002"):
        add(fid, RUST_LUKOLO, WED_W41)
    check("2 reports: no triage signal", [], pipeline.patterns())

    # Same 3 reports straddling the ISO week boundary (Sun W41 / Mon W42): no signal
    clear_reports()
    add("F001", RUST_LUKOLO, SUN_W41)
    add("F002", RUST_LUKOLO, SUN_W41)
    add("F003", RUST_LUKOLO, MON_W42)
    check("split across ISO weeks: no triage signal", [], pipeline.patterns())

    # Same problem + week, but one report from another village: no signal
    clear_reports()
    add("F001", RUST_LUKOLO, WED_W41)
    add("F002", RUST_LUKOLO, WED_W41)
    add("F006", RUST_KIZINGA, WED_W41)
    check("different village: no triage signal", [], pipeline.patterns())

    # Privacy: seeded DB plus the reports above; the officer API shows the village, never a farmer name
    db.init(reset=True)
    for fid in ("F001", "F002", "F003"):
        add(fid, RUST_LUKOLO, WED_W41)
    add("F006", RUST_KIZINGA, WED_W41)

    from fastapi.testclient import TestClient  # noqa: E402

    os.chdir(APP)  # main.py mounts "static" relative to the cwd
    from app.main import app  # noqa: E402

    client = TestClient(app)  # no `with` block: the startup hook, which loads Whisper, does not run
    names = [f["name"] for f in json.load(open(APP / "data" / "farmers.json"))]
    for path in ("/api/reports", "/api/patterns"):
        resp = client.get(path)
        check(f"privacy {path}: HTTP", 200, resp.status_code)
        body = resp.json()
        check(f"privacy {path}: not empty", True, len(body) > 0)
        hits = sorted({n for s in strings(body) for n in names if re.search(r"\b" + re.escape(n) + r"\b", s)})
        check(f"privacy {path}: no farmer names", [], hits)
    reports = client.get("/api/reports").json()
    check("privacy /api/reports: no 'name' or 'farmer_id' keys", [],
          [r.get("id") for r in reports if "name" in r or "farmer_id" in r])
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print(f"test_patterns: {FAILED} failed")
sys.exit(1 if FAILED else 0)
