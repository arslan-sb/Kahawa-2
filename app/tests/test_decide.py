"""pytest: decision, escalation and severity rules (CLAUDE.md "Safety (never cut)").
    cd app && HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python -m pytest -q tests
Temp DB, typed transcripts (no ASR, no Ollama)."""
import os
import sys
from pathlib import Path

import pytest

os.environ["USE_LLM"] = "0"
os.environ["KAHAWA_IMPORT_EXTERNAL"] = "0"  # tests never load the downloaded public clips
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import offline  # noqa: E402,F401  (first: onnxruntime telemetry off)
from app import callflow, db, extract, pipeline  # noqa: E402

FAILSAFE_LG = "Tewali kuddamu kukakasiddwa. Omukozi w'ebyobulimi ajja kukukubira essimu."


@pytest.fixture(autouse=True)
def fresh_db(tmp_path):
    db.DB_PATH = tmp_path / "t.db"
    db.init(reset=True)
    db.set_consent("F001")
    yield


def typed(text, ok=True):
    return {"transcript": text, "asr_ok": ok, "input": "typed"}


def run(text, ok=True, fid="F001"):
    return pipeline.process(fid, typed(text, ok), use_llm=False)


# ---- decide(): the four doors ------------------------------------------------------------
def test_exact_words_and_approved_answer_auto_answers():
    r = run("Ebikoola biriko obuwunga bwa kyenvu e Lukolo")
    assert (r["failsafe"], r["status"], r["answer_id"]) == (False, "auto_answered", "ans_rust")
    assert r["reply_local"] == db.answer("ans_rust")["text_local"]


def test_near_match_asks_before_answering():
    r = run("Ndabye obutuli mu mwanyi.")
    assert r["needs_confirmation"] and r["confirmation"] == "pending" and r["reply_local"] is None
    assert r["confirm_local"].startswith("Oyogedde nti:")
    assert db.sms_for("F001") == []  # nothing sent before the farmer presses 1


@pytest.mark.parametrize("text,ok,reason", [
    ("Ennimiro yange erina ekizibu, simanyi kiki.", True, "Problem not recognised"),
    ("Ebikoola biriko obuwunga bwa kyenvu", False, "Low speech-recognition confidence"),
    ("Emmwanyi ziriko amabala amamyufu", True, "No officer-approved answer for 'coffee_red_blister' yet"),
])
def test_failsafe_paths(text, ok, reason):
    r = run(text, ok)
    assert (r["failsafe"], r["status"], r["answer_id"]) == (True, "needs_officer", None)
    assert r["reply_local"] == FAILSAFE_LG and r["reason"] == reason
    assert db.sms_for("F001")[0]["text_local"] == FAILSAFE_LG


def test_asr_error_is_shown_as_reason():
    r = pipeline.process("F001", {"transcript": "", "asr_ok": False, "error": "speech model not installed"}, use_llm=False)
    assert r["failsafe"] and r["reason"].startswith("Speech-to-text failed")


def test_english_caller_gets_english_text():
    db.update_farmer("F001", lang="en")
    r = run("Orange powder under the leaves")
    assert r["answer_id"] == "ans_rust" and r["reply_local"] == db.answer("ans_rust")["text_en"]


# ---- escalation + severity ------------------------------------------------------------------
def test_coffee_wilt_always_high_priority_with_interim_answer():
    r = run("Emiti gifa, kirabika coffee wilt")
    assert r["fields"]["problem"] == "coffee_wilt_disease"
    assert (r["failsafe"], r["answer_id"], r["status"], r["priority"], r["severity"]) == \
        (False, "ans_cwd", "needs_officer", "high", "high")


@pytest.mark.parametrize("trees,since,expected", [
    (None, None, "unknown"), ("few", "week", "low"), ("many", "week", "medium"),
    ("few", "month", "medium"), ("few", "longer", "medium"), ("almost_all", "week", "high"),
])
def test_severity_rules(trees, since, expected):
    assert pipeline.severity("coffee_leaf_rust", [], trees, since, "lg")[0] == expected


def test_severity_words_and_escalation():
    assert pipeline.severity("unknown_other", ["tree_dying"])[0] == "high"
    assert pipeline.severity("coffee_wilt_disease", [], "few", "week", "lg")[0] == "high"


def test_keypad_severity_updates_report_and_pulls_it_to_officer():
    """Full simulated call: approved answer sent, then 'almost all trees' -> high, officer follow-up."""
    v = callflow.start("F002")  # seed farmer: consent on file, phone type set -> starts at language
    v = callflow.key(v["call_id"], "lang", "1")
    assert v["step"] == "record"
    r = pipeline.process("F002", {**typed("Ebikoola biriko obuwunga bwa kyenvu e Lukolo"), "lang": "lg"}, use_llm=False)
    callflow.after_report(v["call_id"], r["report_id"], False, None)
    assert r["status"] == "auto_answered"
    callflow.key(v["call_id"], "trees", "3")
    out = callflow.key(v["call_id"], "since", "1")
    assert out["step"] == "done" and out["severity"]["severity"] == "high"
    rep = db.report(r["report_id"])
    assert (rep["severity"], rep["priority"], rep["status"]) == ("high", "high", "needs_officer")
    assert [m["kind"] for m in db.sms_for("F002")][:2] == ["visual_aid", "answer"]  # approved answer, then its Visual Aid


def test_escalation_report_has_no_name_and_says_why():
    r = run("Ennimiro yange erina ekizibu, simanyi kiki.")
    e = pipeline.escalation(r["report_id"])
    names = {f["name"] for f in db.farmers()}
    assert e["village"] == "Lukolo" and e["failsafe_sent"] and "Problem not recognised" in e["markdown"]
    assert not any(n in e["markdown"] for n in names)


def test_lexicon_escalate_flag_only_on_coffee_wilt():
    flagged = [p for p, v in extract.load_lexicon("lg")["problems"].items() if v.get("escalate_always")]
    assert flagged == ["coffee_wilt_disease"]


# ---- language double-check (asr.speech_language + pipeline) -------------------------------------
from app import asr  # noqa: E402


@pytest.mark.parametrize("chosen,p_en,expected", [
    ("lg", None, "lg"), ("lg", 0.05, "lg"), ("lg", 0.79, "lg"), ("lg", 0.95, "en"),
    ("en", 0.95, "en"), ("en", 0.5, "en"), ("en", 0.05, "lg"), ("sw", 0.99, "sw"),
])
def test_speech_language(chosen, p_en, expected):
    assert asr.speech_language(chosen, p_en) == expected


def test_switched_speech_uses_english_words_but_luganda_sms():
    """Farmer pressed 1 (Luganda) but spoke English: English word list, SMS stays in Luganda, officer sees why."""
    r = pipeline.process("F001", {"transcript": "Orange powder under the leaves", "asr_ok": True, "input": "audio",
                                  "lang": "lg", "speech_lang": "en", "p_en": 0.97, "lang_switched": True}, use_llm=False)
    assert r["fields"]["problem"] == "coffee_leaf_rust" and r["answer_id"] == "ans_rust"
    assert r["reply_local"] == db.answer("ans_rust")["text_local"]  # Luganda SMS: the language the farmer chose
    assert "although the farmer pressed Luganda" in r["reason"]
