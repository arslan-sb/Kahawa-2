#!/usr/bin/env python3
"""Tests for the FAIL-SAFE (pipeline.decide): every path that must NOT auto-answer returns the exact
fixed message, and an SMS with it. Plain Python, no pytest.

Prints "ok <case>" / "FAIL <case>: expected .. got .." per case, exits 1 if any case fails.
Isolated temp DB (never data/fieldvoice.db), no Ollama, no audio/ASR (asr_ok is injected). Run from anywhere:
    cd app && HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python scripts/test_failsafe.py
"""
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

os.environ["USE_LLM"] = "0"
APP = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP))
from app import offline  # noqa: E402,F401  (must be first: disables onnxruntime telemetry)
from app import db, pipeline  # noqa: E402

# Literal strings on purpose: if someone edits the constants, these tests must fail.
FAILSAFE_LG = "Tewali kuddamu kukakasiddwa. Omukozi w'ebyobulimi ajja kukukubira essimu."
FAILSAFE_EN = "No checked answer yet. The officer will call you."
FAILED = 0


def check(case, expected, got):
    global FAILED
    if expected == got:
        print(f"ok {case}")
    else:
        FAILED += 1
        print(f"FAIL {case}: expected {expected!r} got {got!r}")


def check_failsafe(case, r, reason):
    check(f"{case}: failsafe", True, r["failsafe"])
    check(f"{case}: status", "needs_officer", r["status"])
    check(f"{case}: answer_id", None, r["answer_id"])
    check(f"{case}: reply_local", FAILSAFE_LG, r["reply_local"])
    check(f"{case}: reply_en", FAILSAFE_EN, r["reply_en"])
    if reason is not None:
        check(f"{case}: reason", reason, r["reason"])


def last_sms():
    return db.sms_for("F001")[0]  # newest first


def typed(text):
    return {"transcript": text, "asr_ok": True, "input": "typed"}


tmp = tempfile.mkdtemp()
try:
    db.DB_PATH = Path(tmp) / "test_failsafe.db"
    db.init(reset=True)
    db.set_consent("F001")
    answers = {a["id"]: a for a in json.load(open(APP / "data" / "answers.json"))}

    n = 0

    def run_case(case, asr_info, reason):
        """pipeline.process -> fail-safe fields + exactly one new fail-safe SMS."""
        global n
        r = pipeline.process("F001", asr_info, use_llm=False)
        check_failsafe(case, r, reason)
        n += 1
        check(f"{case}: sms count", n, len(db.sms_for("F001")))
        sms = last_sms()
        check(f"{case}: sms kind", "failsafe", sms["kind"])
        check(f"{case}: sms text_local", FAILSAFE_LG, sms["text_local"])
        check(f"{case}: sms text_en", FAILSAFE_EN, sms["text_en"])
        return r

    # Low confidence: text that WOULD auto-answer, so only asr_ok=False blocks it
    r = run_case("low confidence", {"transcript": "Ebikoola biriko obuwunga bwa kyenvu", "asr_ok": False, "input": "audio"},
                 "Low speech-recognition confidence")
    check("low confidence: problem is still rust", "coffee_leaf_rust", r["fields"]["problem"])

    r = run_case("unknown problem", typed("Ennimiro yange erina ekizibu, simanyi kiki."), "Problem not recognised")
    check("unknown problem: problem", "unknown_other", r["fields"]["problem"])

    check("red blister answer is draft in answers.json", "draft", answers["ans_blister"]["status"])
    r = run_case("no approved answer", typed("Emmwanyi ziriko amabala amamyufu"),
                 "No officer-approved answer for 'coffee_red_blister' yet")
    check("no approved answer: problem", "coffee_red_blister", r["fields"]["problem"])

    check("coffee wilt answer is approved in answers.json", "approved", answers["ans_cwd"]["status"])
    r = run_case("weak near-match", typed("Nina emiit gifa"), None)
    check("weak near-match: reason mentions weak near-match", True, "weak near-match" in r["reason"])
    check("weak near-match: problem", "coffee_wilt_disease", r["fields"]["problem"])

    # Control: the same pipeline answers when everything is fine
    r = pipeline.process("F001", typed("Ebikoola biriko obuwunga bwa kyenvu"), use_llm=False)
    check("control: failsafe", False, r["failsafe"])
    check("control: status", "auto_answered", r["status"])
    check("control: answer_id", "ans_rust", r["answer_id"])
    check("control: reply_local = ans_rust text", answers["ans_rust"]["text_local"], r["reply_local"])
    check("control: reply_local is not the fail-safe", True, r["reply_local"] != FAILSAFE_LG)
    check("control: sms kind", "answer", last_sms()["kind"])
    check("control: priority", "normal", r["priority"])

    # Coffee wilt: approved interim answer is sent, but the report ALWAYS stays with the officer (high priority)
    r = pipeline.process("F001", typed("Emiti gifa, kirabika coffee wilt"), use_llm=False)
    check("escalate: problem", "coffee_wilt_disease", r["fields"]["problem"])
    check("escalate: failsafe", False, r["failsafe"])
    check("escalate: interim answer", "ans_cwd", r["answer_id"])
    check("escalate: status", "needs_officer", r["status"])
    check("escalate: priority", "high", r["priority"])
    check("escalate: sms kind", "answer", last_sms()["kind"])
    check("escalate: stored priority", "high", db.report(r["report_id"])["priority"])

    # API layer (no `with` block: the startup hook, which loads Whisper, does not run)
    from fastapi.testclient import TestClient  # noqa: E402

    from app.main import app  # noqa: E402

    client = TestClient(app)
    for case, text, reason in (("api blank text", " ", "Low speech-recognition confidence"),
                               ("api no approved answer", "Emmwanyi ziriko amabala amamyufu",
                                "No officer-approved answer for 'coffee_red_blister' yet")):
        before = len(db.sms_for("F001"))
        resp = client.post("/api/call/report", data={"farmer_id": "F001", "text": text})
        check(f"{case}: HTTP", 200, resp.status_code)
        check_failsafe(case, resp.json(), reason)
        check(f"{case}: sms added", before + 1, len(db.sms_for("F001")))
        check(f"{case}: sms text_local", FAILSAFE_LG, last_sms()["text_local"])
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print(f"test_failsafe: {FAILED} failed")
sys.exit(1 if FAILED else 0)
