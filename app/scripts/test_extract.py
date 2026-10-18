#!/usr/bin/env python3
"""Unit tests for the Swahili word-matching extractor (app/extract.py). Plain Python, no pytest.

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


def rules(text, **kw):
    return extract.extract_rules(text, today=TODAY, **kw)


# Exact alias + village
ex = rules("Nimeona kutu ya kahawa huko Ondera Juu.")
check("exact: problem", "coffee_leaf_rust", ex["fields"]["problem"])
check("exact: source", "lexicon", ex["source"]["problem"])
check("exact: score", 100, ex["problem_score"])
check("exact: problem span text", ["kutu ya kahawa"], [s["text"] for s in spans(ex, "problem")])
check("exact: location", "Ondera Juu", ex["fields"]["location"])
check("exact: location span text", ["ondera juu"], [s["text"] for s in spans(ex, "location")])

# Despaced-exact (same letters, different word breaks) + date word
ex = rules("Nimeona kutuyakahawa leo.")
check("despaced: problem", "coffee_leaf_rust", ex["fields"]["problem"])
check("despaced: source", "lexicon", ex["source"]["problem"])
check("despaced: score", 100, ex["problem_score"])
check("despaced: span text", ["kutuyakahawa"], [s["text"] for s in spans(ex, "problem")])
check("despaced: date (leo)", "2026-10-13", ex["fields"]["date"])

# Near-match >= FUZZY_AUTO (single nearest alias)
ex = rules("Nina kipekeca kwenye kahawa")
check("fuzzy>=auto: problem", "coffee_berry_borer", ex["fields"]["problem"])
check("fuzzy>=auto: source", "lexicon_fuzzy", ex["source"]["problem"])
check("fuzzy>=auto: score >= FUZZY_AUTO", True, (ex["problem_score"] or 0) >= extract.FUZZY_AUTO)
check("fuzzy>=auto: span has fuzzy_score", True, all("fuzzy_score" in s for s in spans(ex, "problem")) and bool(spans(ex, "problem")))

# Near-match in the 88-89 band: must not auto-answer (weak-near-match branch runs before any DB call)
ex = rules("Nina kipekecba")
check("fuzzy 88-89: source", "lexicon_fuzzy", ex["source"]["problem"])
check("fuzzy 88-89: FUZZY_MIN <= score < FUZZY_AUTO", True,
      extract.FUZZY_MIN <= (ex["problem_score"] or 0) < extract.FUZZY_AUTO)
d = pipeline.decide({"asr_ok": True}, ex)
check("fuzzy 88-89: decide failsafe", True, d["failsafe"])
check("fuzzy 88-89: decide reason", True, "weak near-match" in d["reason"])

# Tie: a window equally close to two aliases is rejected
tiny = {"problems": {"p_h": {"aliases": ["abcdefgh"]}, "p_k": {"aliases": ["abcdefgk"]}},
        "symptoms": {}, "crops": {}, "villages": {}, "dates": {}}
ex = rules("xx abcdefgz yy", lex=tiny)
check("tie: problem rejected", None, ex["fields"]["problem"])
ex = rules("xx abcdefgh yy", lex=tiny)
check("tie: exact still matches", "p_h", ex["fields"]["problem"])

# No match
ex = extract.extract("Shamba langu lina shida fulani, sijui ni nini.", use_llm=False)
check("none: problem", "unknown_other", ex["fields"]["problem"])
check("none: crop", "unknown", ex["fields"]["crop"])
check("none: source", "none", ex["source"]["problem"])
check("none: no problem span", [], spans(ex, "problem"))

# Villages from the fixed list, date words
villages = set(extract.load_lexicon()["villages"])
ex = rules("Niko onderajuu na kutu ya kahawa")
check("village despaced: location", "Ondera Juu", ex["fields"]["location"])
check("village despaced: in fixed list", True, ex["fields"]["location"] in villages)
ex = rules("Kuna ukame Kilimani jana")
check("village+date: location", "Kilimani", ex["fields"]["location"])
check("village+date: problem", "drought_stress", ex["fields"]["problem"])
check("village+date: date (jana)", "2026-10-12", ex["fields"]["date"])
check("village+date: in fixed list", True, ex["fields"]["location"] in villages)

# Every evidence span indexes the normalised transcript exactly
for text in ("Nimeona kutu ya kahawa huko Ondera Juu.", "Nimeona kutuyakahawa leo.",
             "Nina kipekeca kwenye kahawa", "Niko onderajuu na kutu ya kahawa",
             "Kuna ukame Kilimani jana"):
    ex = rules(text)
    bad = [s for s in ex["evidence_spans"] if ex["transcript_norm"][s["start"]:s["end"]] != s["text"]]
    check(f"spans index transcript: {text!r}", [], bad)

sys.exit(1 if FAILED else 0)
