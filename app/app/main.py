from app import offline  # noqa: F401  must be first: disables onnxruntime telemetry before import

import hashlib
import os
from pathlib import Path

from fastapi import Body, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app import asr, callflow, dataset, db, pipeline

CALLS_DIR = Path(__file__).resolve().parent.parent / "data" / "calls"  # gitignored: raw audio, kept after consent

app = FastAPI(title="Field Voice")


@app.on_event("startup")
def _startup():
    db.init(reset=os.getenv("RESET_DB") == "1")
    if os.getenv("PRELOAD_ASR", "1") == "1":  # PRELOAD_ASR=0: faster dev restarts; model loads on first audio
        for lang in ("lg", "en"):
            try:
                asr.load(asr.model_name(lang))
            except Exception as e:  # missing/unloadable model: app still runs, those voice notes get the fail-safe
                print(f"WARNING: {e}")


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


# ---- call flow (simulated phone line; a real gateway plugs into callflow.py later) ----

@app.post("/api/call/start")
def call_start(body: dict = Body(...)):
    try:
        return callflow.start(body.get("farmer_id", ""), source=body.get("source", "web"))
    except LookupError as e:
        raise HTTPException(404, str(e))


@app.post("/api/call/key")
def call_key(body: dict = Body(...)):
    try:
        return callflow.key(body.get("call_id", ""), body.get("step", ""), str(body.get("key", "")))
    except LookupError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.get("/api/prompts/{lang}/{step}.wav")
def prompt_audio(lang: str, step: str):
    p = callflow.PROMPT_AUDIO / lang / f"{step}.wav"
    if lang not in ("lg", "en") or not step.isidentifier() or not p.exists():
        raise HTTPException(404, "no prompt audio")
    return FileResponse(p, media_type="audio/wav")


def save_audio(data: bytes, call_id: str, filename: str | None, mime: str | None) -> dict:
    """Keep the farmer's audio exactly as received (dataset). Returns the calls-table fields."""
    ext = (os.path.splitext(filename or "")[1] or ".webm").lower()
    if not ext[1:].isalnum() or len(ext) > 6:
        ext = ".bin"
    CALLS_DIR.mkdir(parents=True, exist_ok=True)
    path = CALLS_DIR / f"{call_id}{ext}"
    path.write_bytes(data)
    info = {"audio_path": str(path.relative_to(CALLS_DIR.parent.parent)), "audio_sha256": hashlib.sha256(data).hexdigest(),
            "audio_bytes": len(data), "mime": mime, "sample_rate": None, "duration_s": None}
    try:
        import av
        with av.open(str(path)) as c:
            st = c.streams.audio[0]
            info["sample_rate"] = st.codec_context.sample_rate
            if c.duration:
                info["duration_s"] = round(c.duration / 1_000_000, 2)
    except Exception:
        pass
    return info


@app.post("/api/call/report")
async def call_report(farmer_id: str = Form("F001"), call_id: str | None = Form(None),
                      audio: UploadFile | None = File(None), text: str | None = Form(None),
                      phone_line: bool = Form(False), source: str = Form("web")):
    if source not in ("web", "synthetic"):  # synthetic = presenter's TTS demo clip, never a real voice
        raise HTTPException(400, "source must be 'web' or 'synthetic'")
    if call_id:
        call = db.call(call_id)
        if not call:
            raise HTTPException(404, "unknown call")
        if call["step"] != "record":
            raise HTTPException(409, f"call is at step '{call['step']}', not 'record'")
        farmer_id = call["farmer_id"]
    f = db.farmer(farmer_id)
    if not f:
        raise HTTPException(404, "unknown farmer")
    if not f["consented"]:
        raise HTTPException(403, "no consent recorded")
    if not call_id:  # legacy path (presenter tools, smoke tests): an implicit call, straight to the voice note
        call_id = "C" + os.urandom(5).hex()
        db.insert_call({"call_id": call_id, "farmer_id": farmer_id, "started_at": db.now(), "step": "record",
                        "source": "web", "lang": f.get("lang"), "consent_version": callflow.CONSENT_VERSION,
                        "phone_type": f.get("phone_type")})
        call = db.call(call_id)
    lang = call.get("lang") or f.get("lang") or db.DEFAULT_LANG
    audio_info = None
    if audio is not None:
        audio_info = save_audio(await audio.read(), call_id, audio.filename, audio.content_type)
        src = str(CALLS_DIR.parent.parent / audio_info["audio_path"])
        if phone_line:  # demo of real-call conditions: transcribe an 8 kHz, 300-3400 Hz copy (both files kept)
            from app import audio as au
            src = au.make_phone_line_copy(src, str(CALLS_DIR / f"{call_id}_8k.wav"))
            audio_info["audio_8k_path"] = str(Path(src).relative_to(CALLS_DIR.parent.parent))
        try:
            a = asr.transcribe(src, lang)
        except Exception as e:
            a = {"transcript": "", "asr_ok": False, "error": str(e), "asr_model": asr.model_name(lang)}
        a["phone_line"] = bool(phone_line)
        if not audio_info["duration_s"] and a.get("duration_s"):
            audio_info["duration_s"] = a["duration_s"]
        a["input"] = "audio"
    else:
        a = {"transcript": (text or "").strip(), "asr_ok": bool(text and text.strip()), "input": "typed"}
    a["lang"] = lang
    r = pipeline.process(farmer_id, a, synthetic=source == "synthetic")
    r["call_id"] = call_id
    if source != "web":
        db.update_call(call_id, source=source)
    if audio_info:  # dataset row fields (licence, model, machine transcript, pseudonymous speaker, split)
        audio_info.update(dataset.on_call_audio(call_id, farmer_id, a, call.get("consent_version"), source=source))
    r["next"] = callflow.after_report(call_id, r["report_id"], bool(r.get("needs_confirmation")), audio_info)
    return r


@app.post("/api/reports/{rid}/confirm")
def confirm(rid: str, body: dict = Body(...)):
    r = db.report(rid)
    if not r:
        raise HTTPException(404, "unknown report")
    if r.get("confirmation") != "pending":
        raise HTTPException(400, "nothing to confirm")
    out = pipeline.confirm(rid, bool(body.get("yes")))
    out["next"] = callflow.after_confirm(rid)
    return out


@app.get("/api/reports/{rid}/escalation")
def escalation(rid: str):
    e = pipeline.escalation(rid)
    if not e:
        raise HTTPException(404, "unknown report")
    return e


@app.get("/api/calls/{call_id}/audio")
def call_audio(call_id: str, variant: str = "original"):
    """Officer listens to the farmer's voice note. Paths come from the DB only (no user-supplied paths)."""
    c = db.call(call_id)
    rel = (c or {}).get("audio_8k_path" if variant == "8k" else "audio_path")
    if not rel:
        raise HTTPException(404, "no audio for this call")
    p = CALLS_DIR.parent.parent / rel
    if not p.resolve().is_relative_to(CALLS_DIR.resolve()) or not p.exists():
        raise HTTPException(404, "no audio for this call")
    return FileResponse(p)


# ---- dataset (PLAN T2) ------------------------------------------------------------

@app.put("/api/calls/{call_id}/transcript")
def correct_transcript(call_id: str, body: dict = Body(...)):
    if not db.call(call_id):
        raise HTTPException(404, "unknown call")
    text = (body.get("text") or "").strip()
    if not text:
        raise HTTPException(400, "empty transcript")
    dataset.correct_transcript(call_id, text)
    return {"ok": True}


@app.put("/api/reports/{rid}/label")
def label_report(rid: str, body: dict = Body(...)):
    if not db.report(rid):
        raise HTTPException(404, "unknown report")
    try:
        dataset.label(rid, body.get("problem"), body.get("severity"), body.get("label_basis"))
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"ok": True}


@app.get("/api/dataset/stats")
def dataset_stats():
    return dataset.stats()


@app.get("/api/dataset/export")
def dataset_export(licence: str | None = None, source: str | None = None):
    from fastapi.responses import Response
    data = dataset.export_zip(licence, source)
    return Response(data, media_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="kahawa-dataset-{db.now()[:10]}.zip"'})


@app.get("/api/visual-aids")
def visual_aids():
    from app import visual_aid
    return visual_aid.listing()


@app.get("/api/visual-aids/{problem}/{variant}.jpg")
def visual_aid_file(problem: str, variant: str):
    from app import visual_aid
    p = visual_aid.path(problem, variant)  # manifest problems only, never a user path
    if not p:
        raise HTTPException(404, "no visual aid")
    return FileResponse(p, media_type="image/jpeg", headers={"Cache-Control": "max-age=3600"})


@app.get("/i/{code}")
def picture_page(code: str, lang: str = "lg"):
    from fastapi.responses import HTMLResponse
    from app import infographic
    status, page = infographic.page(code, "en" if lang == "en" else "lg")
    return HTMLResponse(page, status_code=status)


@app.get("/api/calls")
def calls():
    # Officer/dataset view: no farmer id, village comes from the linked report.
    return [{k: v for k, v in c.items() if k != "farmer_id"} for c in db.calls()]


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
    kw = {k: body[k] for k in ("text_local", "text_en") if body.get(k)}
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
    sid = db.send_sms(r["farmer_id"], "answer", a["text_local"], a["text_en"], rid, problem=a["problem"])
    db.update_report(rid, status="answered", answer_id=a["id"])
    return {"ok": True, "sms_id": sid}


@app.post("/api/warnings")
def warning(body: dict = Body(...)):
    a = db.answer(body.get("answer_id", ""))
    if not a or a["status"] != "approved" or a["kind"] != "warning":
        raise HTTPException(400, "needs an officer-approved warning from the library")
    fids = db.farmers_in(body.get("village", ""))
    for fid in fids:
        db.send_sms(fid, "warning", a["text_local"], a["text_en"])
    return {"ok": True, "sent": len(fids)}


@app.post("/api/admin/reset")
def reset():
    db.init(reset=True)
    return {"ok": True}


app.mount("/data/demo_audio", StaticFiles(directory="data/demo_audio", check_dir=False), name="demo_audio")
app.mount("/", StaticFiles(directory="static", html=True), name="static")
