from app import offline  # noqa: F401  must be first: disables onnxruntime telemetry before import

import os
import tempfile

from fastapi import Body, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.staticfiles import StaticFiles

from app import asr, db, pipeline

app = FastAPI(title="Field Voice")


@app.on_event("startup")
def _startup():
    db.init(reset=os.getenv("RESET_DB") == "1")
    asr.load()


@app.get("/health")
def health():
    return {"ok": True}


# ---- Noor's phone (simulated GSM call + SMS) ----------------------------------

@app.get("/api/farmers")
def farmers():
    return [{k: f[k] for k in ("farmer_id", "name", "village")} for f in db.farmers()]


@app.get("/api/call/status/{farmer_id}")
def call_status(farmer_id: str):
    f = db.farmer(farmer_id)
    if not f:
        raise HTTPException(404, "unknown farmer")
    return {"consented": f["consented"], "village": f["village"]}


@app.post("/api/call/consent")
def call_consent(body: dict = Body(...)):
    if not db.farmer(body.get("farmer_id", "")):
        raise HTTPException(404, "unknown farmer")
    db.set_consent(body["farmer_id"])
    return {"ok": True}


@app.post("/api/call/report")
async def call_report(farmer_id: str = Form("F001"), audio: UploadFile | None = File(None),
                      text: str | None = Form(None)):
    f = db.farmer(farmer_id)
    if not f:
        raise HTTPException(404, "unknown farmer")
    if not f["consented"]:
        raise HTTPException(403, "no consent recorded")
    if audio is not None:
        suffix = os.path.splitext(audio.filename or "")[1] or ".webm"
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
            tmp.write(await audio.read())
            path = tmp.name
        try:
            a = asr.transcribe(path)
        except Exception as e:
            a = {"transcript": "", "asr_ok": False, "error": str(e)}
        finally:
            os.unlink(path)  # audio is not kept, only the transcript
        a["input"] = "audio"
    else:
        a = {"transcript": (text or "").strip(), "asr_ok": bool(text and text.strip()), "input": "typed"}
    return pipeline.process(farmer_id, a)


@app.post("/api/reports/{rid}/confirm")
def confirm(rid: str, body: dict = Body(...)):
    r = db.report(rid)
    if not r:
        raise HTTPException(404, "unknown report")
    if r.get("confirmation") != "pending":
        raise HTTPException(400, "nothing to confirm")
    return pipeline.confirm(rid, bool(body.get("yes")))


@app.get("/api/sms/{farmer_id}")
def sms(farmer_id: str):
    return db.sms_for(farmer_id)


# ---- Officer dashboard --------------------------------------------------------

@app.get("/api/reports")
def reports():
    return db.reports()


@app.get("/api/patterns")
def patterns():
    return pipeline.patterns()


@app.get("/api/clusters")
def clusters():
    return pipeline.clusters()


@app.get("/api/registry")
def registry():
    return db.registry()


@app.get("/api/answers")
def answers():
    return db.answers()


@app.put("/api/answers/{aid}")
def edit_answer(aid: str, body: dict = Body(...)):
    if not db.answer(aid):
        raise HTTPException(404, "unknown answer")
    kw = {k: body[k] for k in ("text_sw", "text_en") if body.get(k)}
    if kw:
        kw["edited"] = 1
    if body.get("status") in ("approved", "draft"):
        kw["status"] = body["status"]
    if kw:
        db.update_answer(aid, **kw)
    return db.answer(aid)


@app.get("/api/stacks")
def stacks():
    return pipeline.stacks()


@app.post("/api/stacks/send")
def send_stack(body: dict = Body(...)):
    """Stacked reply: officer-selected report_ids, approved advice only, eligibility re-checked per report."""
    a = db.answer(body.get("answer_id", ""))
    ids = body.get("report_ids") or []
    if not a:
        raise HTTPException(404, "unknown answer")
    if a["status"] != "approved" or a["kind"] != "advice":
        raise HTTPException(400, "only an officer-approved advice answer can be sent (approve it in the library first)")
    if not isinstance(ids, list) or not ids:
        raise HTTPException(400, "select at least one report")
    return pipeline.send_stack(a["id"], ids)


@app.post("/api/reports/{rid}/release")
def release(rid: str, body: dict = Body(...)):
    r, a = db.report(rid), db.answer(body.get("answer_id", ""))
    if not r or not a:
        raise HTTPException(404, "unknown report or answer")
    if a["status"] != "approved":
        raise HTTPException(400, "only officer-approved answers can be sent")
    sid = db.send_sms(r["farmer_id"], "answer", a["text_sw"], a["text_en"], rid)
    db.update_report(rid, status="answered", answer_id=a["id"])
    return {"ok": True, "sms_id": sid}


@app.post("/api/warnings")
def warning(body: dict = Body(...)):
    a = db.answer(body.get("answer_id", ""))
    if not a or a["status"] != "approved" or a["kind"] != "warning":
        raise HTTPException(400, "needs an officer-approved warning from the library")
    fids = db.farmers_in(body.get("village", ""))
    for fid in fids:
        db.send_sms(fid, "warning", a["text_sw"], a["text_en"])
    return {"ok": True, "sent": len(fids)}


@app.post("/api/admin/reset")
def reset():
    db.init(reset=True)
    return {"ok": True}


app.mount("/data/demo_audio", StaticFiles(directory="data/demo_audio", check_dir=False), name="demo_audio")
app.mount("/", StaticFiles(directory="static", html=True), name="static")
