"""Field extraction: deterministic lexicon (per call language) first, Qwen only fills gaps."""
import json
import os
import re
from datetime import date, timedelta
from pathlib import Path

import httpx
from rapidfuzz import fuzz

DATA = Path(__file__).resolve().parent.parent / "data"
DEFAULT_LANG = os.getenv("KAHAWA_DEFAULT_LANG", "lg")

# Robusta pests & diseases, central Uganda (DRAFT list, CLAUDE.md). The archived Swahili build used another list.
PROBLEMS = [
    "coffee_wilt_disease", "black_coffee_twig_borer", "coffee_red_blister", "leaf_caterpillars",
    "coffee_berry_borer", "coffee_leaf_rust", "unknown_other",
]
CROPS = ["coffee", "banana", "maize", "beans", "unknown"]
_LEX: dict = {}


def load_lexicon(lang: str | None = None) -> dict:
    """data/lexicon_<lang>.json (lg, en; sw = archived hackathon build). Cached."""
    lang = lang or DEFAULT_LANG
    if lang not in _LEX:
        p = DATA / f"lexicon_{lang}.json"
        if not p.exists():
            p = DATA / f"lexicon_{DEFAULT_LANG}.json"
        _LEX[lang] = json.loads(p.read_text(encoding="utf-8"))
    return _LEX[lang]


def escalate_always(problem: str | None, lang: str | None = None) -> bool:
    """Problems that always go to the officer as high priority (e.g. coffee wilt disease)."""
    p = load_lexicon(lang).get("problems", {}).get(problem or "", {})
    return bool(p.get("escalate_always"))


def normalize(text: str) -> str:
    text = text.lower()
    text = re.sub(r"[^\w\s]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


FUZZY_MIN = 88       # rapidfuzz ratio; tolerates ASR spelling slips, not different words
FUZZY_AUTO = 90      # fuzzy problem match at/above this may auto-answer; below -> officer
FUZZY_MIN_LEN = 6    # short aliases ("leo", "jana") must match exactly


def _all_aliases(lex: dict) -> list:
    out = [a for v in lex["problems"].values() for a in v["aliases"]]
    out += [a for v in lex.get("symptoms", {}).values() for a in v["aliases"]]
    for k in ("crops", "villages"):
        out += [a for v in lex.get(k, {}).values() for a in v]
    return [normalize(a).replace(" ", "") for a in out]


def _find(norm: str, alias: str, fuzzy_pool: list | None = None):
    """Whole-word match of an alias -> (start, end, score) or None.
    Exact only, unless fuzzy_pool is given: then a token window (ASR splits/merges Swahili words,
    so n-1..n+1 tokens) may match if this alias is its single closest alias in the WHOLE lexicon
    (stops near-identical phrases like 'yananyauka'/'yanaanguka' stealing each other's hits)."""
    a = normalize(alias)
    m = re.search(r"(?<!\w)" + re.escape(a) + r"(?!\w)", norm)
    if m:
        return m.start(), m.end(), 100
    # Same letters, different word breaks ("kutu yakahawa"): Whisper often re-segments Swahili.
    flat = a.replace(" ", "")
    idx = [i for i, ch in enumerate(norm) if ch != " "]
    if len(flat) >= 8:
        j = "".join(norm[i] for i in idx).find(flat)
        if j >= 0:
            return idx[j], idx[j + len(flat) - 1] + 1, 100
    if fuzzy_pool is None or len(a) < FUZZY_MIN_LEN:
        return None
    # Fuzzy on letters only (no spaces): ASR splits AND merges words ("inakutu ye kahawa").
    flat_text = "".join(norm[i] for i in idx)
    fuzzy_pool, covered = fuzzy_pool
    best = None
    for size in range(len(flat) - 2, len(flat) + 3):
        for j in range(0, len(flat_text) - size + 1):
            s, e = idx[j], idx[j + size - 1] + 1
            # must start or end on a word boundary, so it can't float inside running text
            if not ((s == 0 or norm[s - 1] == " ") or (e == len(norm) or norm[e] == " ")):
                continue
            if any(p in covered for p in range(s, e)):
                continue  # those words already match another alias exactly
            w = flat_text[j:j + size]
            score = fuzz.ratio(flat, w)
            if score < FUZZY_MIN or (best and score <= best[2]):
                continue
            rivals = [fuzz.ratio(o, w) for o in fuzzy_pool if o != flat]
            if rivals and max(rivals) >= score:
                continue
            best = (s, e, round(score))
    return best


def _span(field, value, norm, hit):
    s = {"field": field, "value": value, "text": norm[hit[0]:hit[1]], "start": hit[0], "end": hit[1]}
    if hit[2] < 100:
        s["fuzzy_score"] = hit[2]
    return s


def _first_hit(norm: str, table: dict, field: str, spans: list, fuzzy_pool: list | None = None):
    """table: {value: [aliases]}. Exact hits beat fuzzy hits. Returns (value, score) or (None, 0)."""
    best = None
    for value, aliases in table.items():
        for a in aliases:
            hit = _find(norm, a, fuzzy_pool)
            if hit and (best is None or hit[2] > best[1][2]):
                best = (value, hit)
                if hit[2] == 100:
                    break
        if best and best[1][2] == 100:
            break
    if best:
        spans.append(_span(field, best[0], norm, best[1]))
        return best[0], best[1][2]
    return None, 0


def extract_rules(text: str, lex: dict | None = None, today: date | None = None, lang: str | None = None) -> dict:
    lex = lex or load_lexicon(lang)
    today = today or date.today()
    norm = normalize(text)
    spans: list = []

    # Direct problem aliases win; otherwise >=2 symptoms pointing at the same problem.
    pool = _all_aliases(lex)
    covered = set()  # char positions covered by any exact alias match
    for a in {normalize(a) for v in [*lex["problems"].values(), *lex.get("symptoms", {}).values()]
              for a in v["aliases"]}:
        for m in re.finditer(r"(?<!\w)" + re.escape(a) + r"(?!\w)", norm):
            covered.update(range(m.start(), m.end()))
    pool = (pool, covered)
    # Fuzzy only for problem + village. A fuzzy problem never auto-answers (source "lexicon_fuzzy").
    problem, pscore = _first_hit(norm, {p: v["aliases"] for p, v in lex["problems"].items()},
                                 "problem", spans, pool)

    symptom_tags, votes = [], {}
    for tag, s in lex.get("symptoms", {}).items():
        for a in s["aliases"]:
            hit = _find(norm, a)
            if hit:
                symptom_tags.append(tag)
                spans.append(_span("symptom", tag, norm, hit))
                if s.get("suggests"):
                    votes[s["suggests"]] = votes.get(s["suggests"], 0) + 1
                break
    if problem is None and votes:
        best, n = max(votes.items(), key=lambda kv: kv[1])
        if n >= 2 and list(votes.values()).count(n) == 1:
            problem = best

    crop, _ = _first_hit(norm, lex.get("crops", {}), "crop", spans)
    location, _ = _first_hit(norm, lex.get("villages", {}), "location", spans, pool)
    days, _ = _first_hit(norm, lex.get("dates", {}), "date", spans)
    obs_date = (today - timedelta(days=int(days))).isoformat() if days is not None else None

    return {
        "transcript_norm": norm,
        "fields": {
            "crop": crop,
            "problem": problem,
            "symptom_tags": symptom_tags,
            "location": location,
            "date": obs_date,
        },
        "source": {**{k: ("lexicon" if v else None) for k, v in
                      {"crop": crop, "problem": problem, "location": location, "date": obs_date}.items()},
                   **({"problem": "lexicon_fuzzy"} if problem and 0 < pscore < 100 else {})},
        "evidence_spans": spans,
        "problem_score": pscore if problem else None,
    }


def llm_fill(text: str, result: dict, lex: dict | None = None) -> dict:
    """Ask local Qwen to fill ONLY missing crop/problem. Enum-validated; anything else -> 'unknown'."""
    lex = lex or load_lexicon()
    lang_name = {"lg": "Luganda", "en": "English", "sw": "Swahili"}.get(lex.get("lang", ""), "a local language")
    fields, source = result["fields"], result["source"]
    missing = [k for k in ("crop", "problem") if not fields.get(k)]
    if not missing:
        return result
    enums = {"crop": CROPS, "problem": PROBLEMS}
    schema = {"type": "object",
              "properties": {k: {"type": "string", "enum": enums[k]} for k in missing},
              "required": missing}
    prompt = (
        f"A {lang_name}-speaking coffee farmer in Uganda described a coffee pest or disease. Classify it. "
        "If you are not sure, answer unknown_other / unknown.\n"
        f"Allowed values: {json.dumps({k: enums[k] for k in missing})}\n"
        f"Farmer said: \"{text}\"\nReturn JSON only."
    )
    try:
        r = httpx.post(
            f"{os.getenv('OLLAMA_URL', 'http://127.0.0.1:11434')}/api/generate",
            json={"model": os.getenv("OLLAMA_MODEL", "qwen2.5:1.5b"), "prompt": prompt,
                  "format": schema, "stream": False, "options": {"temperature": 0}},
            timeout=15,
        )
        r.raise_for_status()
        out = json.loads(r.json()["response"])
    except Exception:
        out = {}
    for k in missing:
        v = out.get(k)
        if v in enums[k] and v not in ("unknown", "unknown_other"):
            fields[k], source[k] = v, "llm"
        else:
            fields[k] = "unknown_other" if k == "problem" else "unknown"
            source[k] = "none"
    return result


def extract(text: str, use_llm: bool = True, lang: str | None = None) -> dict:
    lex = load_lexicon(lang)
    result = extract_rules(text, lex)
    if use_llm:
        result = llm_fill(text, result, lex)
    else:
        for k, fallback in (("crop", "unknown"), ("problem", "unknown_other")):
            if not result["fields"][k]:
                result["fields"][k], result["source"][k] = fallback, "none"
    return result
