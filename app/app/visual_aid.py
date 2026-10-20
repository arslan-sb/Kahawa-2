"""Visual Aid: a picture guide sent AFTER the approved answer SMS (branch feature/visual-aid, docs/PLAN-visual-aid.md).

Sent only when: the answer for the problem is officer-APPROVED, the picture is `ready` in data/visual_aids/manifest.json,
its phone-sized copy exists (scripts/make_visual_aids.py), and the farmer's phone can show pictures (phone_type smart).
Never with the fail-safe, a pending "Did you say ...?", a draft answer or a village warning (db.send_sms decides).
Demo: shown on the simulated phone. Real channel (WhatsApp or similar) is decided later.
"""
import json
from functools import lru_cache
from pathlib import Path

from app import db

DIR = Path(__file__).resolve().parent.parent / "data" / "visual_aids"
LABEL = "Visual Aid"
VARIANTS = {"full": "{p}.jpg", "thumb": "{p}_thumb.jpg"}
NAMES = {  # caption names (Luganda = DRAFT, same as the problem names on the screens)
    "coffee_wilt_disease": ("Obulwadde bw'okukala kw'emmwanyi", "Coffee wilt disease"),
    "black_coffee_twig_borer": ("Akawuka akasima mu matabi", "Black coffee twig borer"),
    "coffee_red_blister": ("Amabala amamyufu ku mmwanyi", "Red blister disease"),
    "leaf_caterpillars": ("Ebisaanyi ebirya ebikoola", "Leaf-eating caterpillars"),
    "coffee_berry_borer": ("Akawuka akafumita emmwanyi", "Coffee berry borer"),
    "coffee_leaf_rust": ("Obuwunga bwa kyenvu ku bikoola", "Coffee leaf rust"),
}


@lru_cache(maxsize=1)
def manifest() -> dict:
    return json.loads((DIR / "manifest.json").read_text(encoding="utf-8"))


def item(problem: str | None) -> dict | None:
    return next((i for i in manifest()["items"] if problem and i.get("problem") == problem), None)


def path(problem: str, variant: str = "full") -> Path | None:
    """File for a manifest problem only (never a user-supplied path)."""
    if not item(problem) or variant not in VARIANTS:
        return None
    p = DIR / "web" / VARIANTS[variant].format(p=problem)
    return p if p.exists() else None


def for_problem(problem: str | None) -> dict | None:
    """The picture to send for this problem, or None."""
    it = item(problem)
    if not it or it.get("status") != "ready" or not path(problem) or not db.approved_answer(problem):
        return None
    return it


def caption(problem: str, lang: str | None) -> tuple[str, str]:
    local, en = NAMES.get(problem, (problem, problem))
    return (f"Kahawa {LABEL}: {en if lang == 'en' else local}", f"Kahawa {LABEL}: {en}")


def listing() -> list:
    """For the officer: every picture with its status, the answer status and whether it is sent today."""
    out = []
    for it in manifest()["items"]:
        p = it.get("problem")
        a = db.answer(it["answer_id"]) if it.get("answer_id") else None
        out.append({"problem": p, "answer_id": it.get("answer_id"), "status": it.get("status"),
                    "answer_status": a["status"] if a else None, "issues": it.get("issues", []),
                    "steps": it.get("steps", []), "lang": it.get("lang"), "sent": bool(p and for_problem(p)),
                    "url": f"/api/visual-aids/{p}/full.jpg" if p and path(p) else None,
                    "thumb_url": f"/api/visual-aids/{p}/thumb.jpg" if p and path(p, "thumb") else None})
    return out
