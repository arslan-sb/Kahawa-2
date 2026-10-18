"""Report pipeline: extraction -> fixed-library matching or fail-safe. Patterns for the officer."""
import os
from collections import defaultdict
from datetime import datetime

from app import db, extract

# Fixed fail-safe SMS per farmer language. lg is a DRAFT pending a native-speaker check (CLAUDE.md).
FAILSAFE_LOCAL = {
    "lg": "Tewali kuddamu kukakasiddwa. Omukozi w'ebyobulimi ajja kukukubira essimu.",
    "sw": "Hakuna jibu lililothibitishwa bado. Afisa atakupigia.",  # archived Swahili build, seed data
    "en": "No checked answer yet. The officer will call you.",
}
FAILSAFE_EN = FAILSAFE_LOCAL["en"]


def failsafe_local(lang: str | None) -> str:
    return FAILSAFE_LOCAL.get(lang or db.DEFAULT_LANG, FAILSAFE_LOCAL["lg"])


def answer_text(ans: dict, lang: str | None) -> str:
    """What the farmer reads: English callers get the English text, everyone else the local-language text."""
    return ans["text_en"] if lang == "en" else ans["text_local"]
PATTERN_MIN = 3

# Plain names used when we ask the farmer to confirm a near-match (Luganda DRAFT, unchecked).
PROBLEM_NAMES = {
    "coffee_wilt_disease": ("obulwadde bw'okukala kw'emmwanyi", "coffee wilt disease"),
    "black_coffee_twig_borer": ("akawuka akasima mu matabi", "twig borer (holes in the twigs)"),
    "coffee_red_blister": ("amabala amamyufu ku mmwanyi", "red blister on the berries"),
    "leaf_caterpillars": ("ebisaanyi ebirya ebikoola", "caterpillars eating the leaves"),
    "coffee_berry_borer": ("obutuli mu mmwanyi", "holes in the berries (berry borer)"),
    "coffee_leaf_rust": ("obuwunga bwa kyenvu ku bikoola", "coffee leaf rust"),
}
PATTERN_LABEL = "early-warning triage signal"


def decide(asr_info: dict, ex: dict, lang: str | None = None) -> dict:
    """Auto-answer only with: trusted transcript + problem from lexicon evidence + approved answer."""
    f, src = ex["fields"], ex["source"]
    problem = f["problem"]
    ans = None
    if not asr_info.get("asr_ok") and asr_info.get("error"):
        reason = f"Speech-to-text failed: {asr_info['error']}"
    elif not asr_info.get("asr_ok"):
        reason = "Low speech-recognition confidence"
    elif problem in (None, "unknown_other"):
        reason = "Problem not recognised"
    elif src.get("problem") == "lexicon_fuzzy" and (ex.get("problem_score") or 0) < extract.FUZZY_AUTO:
        reason = f"Problem '{problem}' from weak near-match ({ex.get('problem_score')}) - officer must check"
    elif src.get("problem") not in ("lexicon", "lexicon_fuzzy"):
        reason = f"Problem '{problem}' is an AI guess (no evidence words) - officer must check"
    else:
        ans = db.approved_answer(problem)
        how = "evidence words" if src["problem"] == "lexicon" else f"near-match words (score {ex['problem_score']})"
        reason = (f"Matched '{problem}' from {how}; officer-approved answer {ans['id']}" if ans
                  else f"No officer-approved answer for '{problem}' yet")
    confidence = "high" if ans else "low"
    if ans and src["problem"] == "lexicon_fuzzy":
        # Near-match: ask the farmer before answering ("Did you say ...?"); no SMS until she confirms.
        local, en = PROBLEM_NAMES.get(problem, (problem, problem))
        confirm_en = f"Did you say: {en}? Press 1 yes / 2 no."
        confirm_local = {"sw": f"Je, ulisema: {local}? Bonyeza 1 – Ndiyo, 2 – Hapana.",
                         # lg DRAFT; Luganda problem names arrive with the Luganda lexicon (PLAN M4)
                         "lg": f"Oyogedde nti: {local}? Nyiga 1 – Yee, 2 – Nedda.",
                         "en": confirm_en}.get(lang or db.DEFAULT_LANG, confirm_en)
        return {"failsafe": False, "confidence": confidence, "reason": reason + "; waiting for farmer to confirm",
                "answer_id": ans["id"], "reply_local": None, "reply_en": None, "status": "needs_officer",
                "needs_confirmation": True, "confirmation": "pending",
                "confirm_local": confirm_local, "confirm_en": confirm_en}
    if ans:
        return {"failsafe": False, "confidence": confidence, "reason": reason, "answer_id": ans["id"],
                "reply_local": answer_text(ans, lang), "reply_en": ans["text_en"], "status": "auto_answered"}
    return {"failsafe": True, "confidence": confidence, "reason": reason, "answer_id": None,
            "reply_local": failsafe_local(lang), "reply_en": FAILSAFE_EN, "status": "needs_officer"}


def process(farmer_id: str, asr_info: dict, use_llm: bool = True, synthetic: bool = False,
            created_at: datetime | None = None, send_sms: bool = True, report_id: str | None = None) -> dict:
    farmer = db.farmer(farmer_id) or {"village": None, "lang": None}
    lang = asr_info.get("lang") or farmer.get("lang") or db.DEFAULT_LANG
    other_lang = asr_info.get("lang_ok") is False  # typed/seed input has no language check
    if other_lang:
        # Not clearly Swahili: the Swahili lexicon would only produce noise, so skip extraction.
        ex = {"transcript_norm": extract.normalize(asr_info["transcript"]), "evidence_spans": [],
              "fields": {"crop": "unknown", "problem": "unknown_other", "symptom_tags": [], "location": None,
                         "date": None},
              "source": {"crop": "none", "problem": "none", "location": None, "date": None}}
    else:
        # USE_LLM=0 (e.g. the cloud image without Ollama): lexicon only, missing fields -> "unknown"
        use_llm = use_llm and os.getenv("USE_LLM", "1") == "1"
        ex = extract.extract(asr_info["transcript"], use_llm=use_llm, lang=lang)
    f, src = ex["fields"], ex["source"]
    if not f["location"] and farmer["village"]:
        f["location"], src["location"] = farmer["village"], "registry"
    d = decide(asr_info, ex, lang)
    # Coffee wilt etc.: always a high-priority officer task, even when an approved interim answer was sent.
    d["priority"] = "high" if extract.escalate_always(f["problem"], lang) else "normal"
    if d["priority"] == "high" and d["status"] == "auto_answered":
        d["status"] = "needs_officer"
        d["reason"] += " | always escalated: officer must check (interim answer sent)"
    if other_lang:
        sw_p = asr_info.get("sw_prob", 0)
        what = (f"Language unclear: probably Swahili but only p={sw_p:.2f}" if asr_info.get("language") == "sw"
                else f"Other language: {asr_info.get('language_name')} (Swahili p={sw_p:.2f})")
        d["reason"] = f"{what} - extraction skipped, officer must call"
    created = created_at or datetime.now()
    rid = report_id or db.next_report_id()
    db.insert_report({
        "id": rid, "farmer_id": farmer_id, "created_at": created.isoformat(timespec="seconds"),
        "obs_date": f["date"] or created.date().isoformat(), "village": f["location"],
        "crop": f["crop"], "problem": f["problem"], "symptom_tags": f["symptom_tags"],
        "transcript": asr_info["transcript"], "transcript_norm": ex["transcript_norm"],
        "evidence_spans": ex["evidence_spans"], "source": src,
        "asr": {k: v for k, v in asr_info.items() if k != "transcript"},
        "confidence": d["confidence"], "failsafe": int(d["failsafe"]), "reason": d["reason"],
        "status": d["status"], "answer_id": d["answer_id"], "synthetic": int(synthetic),
        "input": asr_info.get("input"), "confirmation": d.get("confirmation"), "lang": lang,
        "priority": d["priority"],
    })
    if send_sms and not d.get("needs_confirmation"):
        db.send_sms(farmer_id, "failsafe" if d["failsafe"] else "answer", d["reply_local"], d["reply_en"], rid, lang)
    return {"report_id": rid, "farmer_id": farmer_id, "asr": asr_info, "lang": lang, **ex, **d}


def confirm(rid: str, yes: bool) -> dict:
    """Farmer pressed 1 (yes) or 2 (no) on the 'Did you say ...?' prompt."""
    r = db.report(rid)
    if yes:
        a = db.answer(r["answer_id"])
        db.update_report(rid, confirmation="yes", failsafe=0,
                         status="needs_officer" if r.get("priority") == "high" else "auto_answered",
                         confidence="high", reason=r["reason"].replace("waiting for farmer to confirm",
                                                                       "farmer confirmed (pressed 1)"))
        db.send_sms(r["farmer_id"], "answer", a["text_local"], a["text_en"], rid, r.get("lang"))
        return {"report_id": rid, "failsafe": False, "reply_local": answer_text(a, r.get("lang")), "reply_en": a["text_en"],
                "answer_id": a["id"], "confirmation": "yes"}
    db.update_report(rid, confirmation="no", status="needs_officer", failsafe=1, answer_id=None,
                     reason=r["reason"].replace("waiting for farmer to confirm",
                                                "farmer said NO (pressed 2) - officer must check"))
    fs = failsafe_local(r.get("lang"))
    db.send_sms(r["farmer_id"], "failsafe", fs, FAILSAFE_EN, rid, r.get("lang"))
    return {"report_id": rid, "failsafe": True, "reply_local": fs, "reply_en": FAILSAFE_EN,
            "answer_id": None, "confirmation": "no"}


def patterns() -> list:
    groups = defaultdict(list)
    for r in db.reports():
        if r["problem"] in (None, "unknown_other") or not r["village"] or r.get("confirmation") == "no":
            continue
        y, w, _ = datetime.fromisoformat(r["created_at"]).isocalendar()
        groups[(r["problem"], r["village"], f"{y}-W{w:02d}")].append(r["id"])
    out = [{"problem": p, "village": v, "week": wk, "count": len(ids), "report_ids": ids, "label": PATTERN_LABEL}
           for (p, v, wk), ids in groups.items() if len(ids) >= PATTERN_MIN]
    return sorted(out, key=lambda x: -x["count"])


def clusters() -> list:
    """Open questions grouped by problem, ranked by number of distinct farms (not calls)."""
    groups = defaultdict(list)
    for r in db.all_reports():
        if r["status"] == "needs_officer" and r.get("confirmation") != "pending":
            groups[r["problem"] or "unknown_other"].append(r)
    out = []
    for p, rs in groups.items():
        ans = db.approved_answer(p) if p != "unknown_other" else None
        out.append({"problem": p, "open_reports": len(rs), "farms": len({r["farmer_id"] for r in rs}),
                    "villages": sorted({r["village"] for r in rs if r["village"]}),
                    "report_ids": [r["id"] for r in rs], "approved_answer_id": ans["id"] if ans else None})
    # unknown_other always needs a person; keep it visible but rank real problems by farms first
    return sorted(out, key=lambda x: (x["problem"] == "unknown_other", -x["farms"], -x["open_reports"]))


# ---- Stacked reply (idea: Minkho-cc, PR #2; safe version) -------------------------
# The officer answers many open reports of one problem at once, but only reports with
# strong evidence are eligible, and the officer picks the report_ids explicitly.

def stack_eligibility(r: dict, problem: str) -> tuple[bool, str]:
    src = (r.get("source") or {}).get("problem")
    if r["problem"] != problem:
        return False, "different problem"
    if r["status"] != "needs_officer":
        return False, f"already {r['status'].replace('_', ' ')}"
    if (r.get("asr") or {}).get("lang_ok") is False:
        return False, "language unclear - call the farmer"
    if r.get("confirmation") == "no":
        return False, "farmer said NO to this problem"
    if r.get("confirmation") == "pending":
        return False, "farmer has not confirmed the near-match"
    if src == "lexicon":
        return True, "exact evidence words"
    if src == "lexicon_fuzzy":
        return (True, "farmer confirmed") if r.get("confirmation") == "yes" else (False, "near-match not confirmed")
    if src == "llm":
        return False, "AI guess only (Qwen), no evidence words"
    return False, "no evidence words"


def stacks() -> list:
    """Open reports grouped by problem, each with eligible / excluded + reason, for the officer to review."""
    groups = defaultdict(list)
    for r in db.all_reports():
        if r["status"] == "needs_officer" and r["problem"] not in (None, "unknown_other"):
            groups[r["problem"]].append(r)
    out = []
    for p, rs in groups.items():
        items = []
        for r in rs:
            ok, why = stack_eligibility(r, p)
            items.append({"id": r["id"], "farm": r["farmer_id"], "village": r["village"], "eligible": ok, "reason": why,
                          "evidence": [s["text"] for s in (r.get("evidence_spans") or [])],
                          "created_at": r["created_at"]})
        ans = db.approved_answer(p)
        out.append({"problem": p, "farms": len({r["farmer_id"] for r in rs}),
                    "eligible": sum(i["eligible"] for i in items), "items": items,
                    "approved_answer_id": ans["id"] if ans else None})
    return sorted(out, key=lambda x: (-x["eligible"], -x["farms"]))


def send_stack(answer_id: str, report_ids: list) -> dict:
    a = db.answer(answer_id)
    sent_to, sent, skipped = set(), [], []
    for rid in report_ids:
        r = db.report(rid)
        if not r:
            skipped.append({"id": rid, "reason": "unknown report"}); continue
        ok, why = stack_eligibility(r, a["problem"])
        if not ok:
            skipped.append({"id": rid, "reason": why}); continue
        if r["farmer_id"] not in sent_to:  # one SMS per farmer
            db.send_sms(r["farmer_id"], "answer", a["text_local"], a["text_en"], rid)
            sent_to.add(r["farmer_id"])
        db.update_report(rid, status="answered", answer_id=a["id"], failsafe=0,
                         reason=f"{r['reason']} | answered via stack ({a['id']}, officer-selected)")
        sent.append(rid)
    return {"ok": True, "sent_farmers": len(sent_to), "report_ids": sent, "skipped": skipped}
