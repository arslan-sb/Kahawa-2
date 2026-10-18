#!/usr/bin/env python3
"""Unit tests for the word-matching extractor (app/extract.py), Luganda + English lexicons. Plain Python, no pytest.
Prints "ok <case>" / "FAIL <case>: expected .. got .." per case, exits 1 if any case fails.
No DB, no Ollama, no audio. Run from anywhere:
    cd app && HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python scripts/test_extract.py
"""
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import offline  # noqa: E402,F401  (must be first: disables onnxruntime telemetry)
from app import extract, pipeline  # noqa: E402

TODAY = date(2026, 10, 13)
FAILED = 0


def check(case, expected, got):
    global FAILED
    if expected == got:
        print(f"ok {case}")
    else:
        FAILED += 1
        print(f"FAIL {case}: expected {expected!r} got {got!r}")


def spans(ex, field):
    return [s for s in ex["evidence_spans"] if s["field"] == field]


def rules(text, lang="lg", **kw):
    return extract.extract_rules(text, today=TODAY, lang=lang, **kw)


# Exact Luganda alias + village
ex = rules("Ebikoola biriko obuwunga bwa kyenvu e Lukolo.")
check("exact: problem", "coffee_leaf_rust", ex["fields"]["problem"])
check("exact: source", "lexicon", ex["source"]["problem"])
check("exact: score", 100, ex["problem_score"])
check("exact: problem span text", ["obuwunga bwa kyenvu"], [s["text"] for s in spans(ex, "problem")])
check("exact: location", "Lukolo", ex["fields"]["location"])

# Apostrophes are normalised away (bw'okukala = bw okukala); coffee wilt is flagged escalate_always
ex = rules("Kirabika obulwadde bw'okukala buli mu mmwanyi zange.")
check("apostrophe: problem", "coffee_wilt_disease", ex["fields"]["problem"])
check("apostrophe: crop", "coffee", ex["fields"]["crop"])
check("escalate_always: coffee wilt", True, extract.escalate_always("coffee_wilt_disease", "lg"))
check("escalate_always: leaf rust", False, extract.escalate_always("coffee_leaf_rust", "lg"))

# Despaced-exact (ASR merges words) + date word
ex = rules("Ebikoola biriko obuwungabwakyenvu leero.")
check("despaced: problem", "coffee_leaf_rust", ex["fields"]["problem"])
check("despaced: score", 100, ex["problem_score"])
check("despaced: date (leero)", "2026-10-13", ex["fields"]["date"])

# Near-match >= FUZZY_AUTO (single nearest alias): asks the farmer first
ex = rules("Ndabye obutuli mu mwanyi.")
check("fuzzy>=auto: problem", "coffee_berry_borer", ex["fields"]["problem"])
check("fuzzy>=auto: source", "lexicon_fuzzy", ex["source"]["problem"])
check("fuzzy>=auto: score >= FUZZY_AUTO", True, (ex["problem_score"] or 0) >= extract.FUZZY_AUTO)

# Near-match in the 88-89 band: must not auto-answer
ex = rules("Nina emiit gifa")
check("fuzzy 88-89: source", "lexicon_fuzzy", ex["source"]["problem"])
check("fuzzy 88-89: FUZZY_MIN <= score < FUZZY_AUTO", True,
      extract.FUZZY_MIN <= (ex["problem_score"] or 0) < extract.FUZZY_AUTO)
d = pipeline.decide({"asr_ok": True}, ex, "lg")
check("fuzzy 88-89: decide failsafe", True, d["failsafe"])
check("fuzzy 88-89: decide reason", True, "weak near-match" in d["reason"])

# A misspelling next to an exactly-matched word is not guessed (covered positions) -> no problem
ex = rules("Ebikoola biriko obuwunga bwa kyeenvu.")
check("covered: no fuzzy guess", None, ex["fields"]["problem"])

# Two symptom words pointing at the same problem
ex = rules("Ndabye ebisaanyi, ebikoola birimu ebituli.")
check("symptom votes: problem", "leaf_caterpillars", ex["fields"]["problem"])
# One symptom word is not enough
ex = rules("Ebisaanyi n'obuwuka bingi mu nnimiro.")
check("one symptom: no problem", None, ex["fields"]["problem"])

# Tie: a window equally close to two aliases is rejected
tiny = {"problems": {"p_h": {"aliases": ["abcdefgh"]}, "p_k": {"aliases": ["abcdefgk"]}},
        "symptoms": {}, "crops": {}, "villages": {}, "dates": {}}
ex = rules("xx abcdefgz yy", lex=tiny)
check("tie: problem rejected", None, ex["fields"]["problem"])
ex = rules("xx abcdefgh yy", lex=tiny)
check("tie: exact still matches", "p_h", ex["fields"]["problem"])

# No match -> unknown (goes to the officer)
ex = extract.extract("Ennimiro yange erina ekizibu, simanyi kiki.", use_llm=False, lang="lg")
check("none: problem", "unknown_other", ex["fields"]["problem"])
check("none: crop", "unknown", ex["fields"]["crop"])
check("none: source", "none", ex["source"]["problem"])

# English lexicon + village + date
ex = rules("I found tiny pin holes on the twigs in Kizinga yesterday", lang="en")
check("en: problem", "black_coffee_twig_borer", ex["fields"]["problem"])
check("en: location", "Kizinga", ex["fields"]["location"])
check("en: date (yesterday)", "2026-10-12", ex["fields"]["date"])
check("en: village in fixed list", True, ex["fields"]["location"] in extract.load_lexicon("en")["villages"])

# Every evidence span indexes the normalised transcript exactly
for text, lang in (("Ebikoola biriko obuwunga bwa kyenvu e Lukolo.", "lg"), ("Ebikoola biriko obuwungabwakyenvu leero.", "lg"),
                   ("Ndabye obutuli mu mwanyi.", "lg"), ("I found tiny pin holes on the twigs in Kizinga yesterday", "en")):
    ex = rules(text, lang)
    bad = [s for s in ex["evidence_spans"] if ex["transcript_norm"][s["start"]:s["end"]] != s["text"]]
    check(f"spans index transcript: {text!r}", [], bad)

print(f"test_extract: {FAILED} failed")
sys.exit(1 if FAILED else 0)
