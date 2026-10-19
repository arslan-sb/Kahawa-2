"""Call flow (IVR) as a small state machine, independent of any telephony gateway.

Today the browser phone (static/phone.html) drives it through /api/call/start and /api/call/key.
Later a gateway adapter (Africa's Talking / Twilio) only has to turn keypresses into the same calls.

Steps: consent (first time only) -> lang -> phone_type (first time only) -> record -> [confirm] -> trees -> since -> done
"""
import json
import uuid
from pathlib import Path

from app import db

PROMPTS_PATH = Path(__file__).resolve().parent.parent / "data" / "prompts.json"
PROMPT_AUDIO = Path(__file__).resolve().parent.parent / "data" / "prompts"
CONSENT_VERSION = "v1-2026-10-18"  # bump when the consent wording changes
KEY_STEPS = ("consent", "lang", "phone_type", "trees", "since")


def prompts() -> dict:
    return json.loads(PROMPTS_PATH.read_text(encoding="utf-8"))["steps"]


def _first_step(farmer: dict) -> str:
    return "lang" if farmer.get("consented") else "consent"


def _after(step: str, farmer: dict) -> str:
    if step == "consent":
        return "lang"
    if step == "lang":
        return "record" if farmer.get("phone_type") else "phone_type"
    if step == "phone_type":
        return "record"
    if step in ("record", "confirm"):
        return "trees"
    if step == "trees":
        return "since"
    return "done"


def view(call: dict, step: str | None = None, invalid: bool = False) -> dict:
    """What the phone shows/plays for the call's current step."""
    step = step or call["step"]
    p = prompts().get(step, {})
    lang = call.get("lang")
    audio = [f"/api/prompts/{lg}/{step}.wav" for lg in ([lang] if lang else ["lg"]) if (PROMPT_AUDIO / lg / f"{step}.wav").exists()]
    out = {"call_id": call["call_id"], "step": step, "lang": lang,
           "prompt": {"lg": p.get("lg"), "en": p.get("en")},
           "options": p.get("options", []), "audio_url": audio[0] if audio else None,
           "report_id": call.get("report_id")}
    if invalid:
        inv = prompts()["invalid"]
        out["invalid"] = {"lg": inv["lg"], "en": inv["en"]}
    return out


def start(farmer_id: str, source: str = "web") -> dict:
    f = db.farmer(farmer_id)
    if not f:
        raise LookupError("unknown farmer")
    call = {"call_id": "C" + uuid.uuid4().hex[:10], "farmer_id": farmer_id, "started_at": db.now(),
            "step": _first_step(f), "source": source,
            "lang": None, "phone_type": f.get("phone_type"),
            # consent already on file: this call is recorded under it. TODO: re-ask when the consent wording changes
            "consent_version": CONSENT_VERSION if f.get("consented") else None,
            "consent_at": f.get("consent_at") if f.get("consented") else None}
    db.insert_call(call)
    out = view(call)
    out["first_call"] = not f.get("consented")
    return out


def key(call_id: str, step: str, k: str) -> dict:
    call = db.call(call_id)
    if not call:
        raise LookupError("unknown call")
    if call["step"] != step or step not in KEY_STEPS:
        raise ValueError(f"call is at step '{call['step']}', not '{step}'")
    opts = {o["key"]: o["value"] for o in prompts()[step]["options"]}
    if k not in opts:
        return view(call, invalid=True)
    v = opts[k]
    f = db.farmer(call["farmer_id"])
    upd = {}
    if step == "consent":
        if v == "no":
            db.update_call(call_id, step="refused", refused=1, ended_at=db.now())
            return view({**call, "step": "refused"})
        db.set_consent(call["farmer_id"])
        upd.update(consent_version=CONSENT_VERSION, consent_at=db.now())
        f["consented"] = True
    elif step == "lang":
        upd["lang"] = v
        db.update_farmer(call["farmer_id"], lang=v)
    elif step == "phone_type":
        upd["phone_type"] = v
        db.update_farmer(call["farmer_id"], phone_type=v)
        f["phone_type"] = v
    elif step in ("trees", "since"):
        upd[step] = v
    nxt = _after(step, f)
    upd["step"] = nxt
    if nxt == "done":
        upd["ended_at"] = db.now()
    db.update_call(call_id, **upd)
    out = view({**call, **upd})
    if step in ("trees", "since") and call.get("report_id"):
        from app import pipeline  # late import: pipeline -> db, extract; avoids a cycle at import time
        out["severity"] = pipeline.update_severity(call["report_id"])
    return out


def after_report(call_id: str, report_id: str, needs_confirmation: bool, audio: dict | None) -> dict:
    """Called once the voice note is processed: link the report, move to confirm or the severity questions."""
    call = db.call(call_id)
    upd = {"report_id": report_id, "step": "confirm" if needs_confirmation else "trees", **(audio or {})}
    db.update_call(call_id, **upd)
    return view({**call, **upd})


def after_confirm(report_id: str) -> dict | None:
    call = db.call_for_report(report_id)
    if not call or call["step"] != "confirm":
        return None
    db.update_call(call["call_id"], step="trees")
    return view({**call, "step": "trees"})
