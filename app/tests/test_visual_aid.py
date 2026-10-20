"""pytest: Visual Aid (docs/PLAN-visual-aid.md). Picture after the approved answer SMS, only for phones that show
pictures, only ready pictures, never with the fail-safe / a pending confirm / a draft answer / a warning."""
import os
import sys
from pathlib import Path

import pytest

os.environ["USE_LLM"] = "0"
os.environ["KAHAWA_IMPORT_EXTERNAL"] = "0"
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import offline  # noqa: E402,F401
from fastapi.testclient import TestClient  # noqa: E402

from app import db, main, pipeline, visual_aid  # noqa: E402

RUST = "Ebikoola biriko obuwunga bwa kyenvu"          # exact words -> leaf rust (approved, picture ready)
BCTB = "Amatabi g'emmwanyi gakala e Kizinga, ndabye obutuli ku matabi."  # twig borer (approved, ready)
WILT = "Omuti gwonna gukaze, ebikoola biwotoka. Emiti gifa."  # coffee wilt: approved, no picture by decision


@pytest.fixture()
def client(tmp_path):
    db.DB_PATH = tmp_path / "t.db"
    db.init(reset=True)
    db.set_consent("F001")
    return TestClient(main.app)


def run(text, phone="smart", fid="F001"):
    db.update_farmer(fid, phone_type=phone)
    return pipeline.process(fid, {"transcript": text, "asr_ok": True, "input": "typed"}, use_llm=False)


def kinds(fid="F001"):
    return [m["kind"] for m in reversed(db.sms_for(fid))]  # oldest first


def test_smart_phone_gets_sms_then_visual_aid(client):
    r = run(BCTB)
    assert r["status"] == "auto_answered"
    assert kinds() == ["answer", "visual_aid"]
    va = db.sms_for("F001")[0]
    assert va["channel"] == "visual_aid" and va["media"] == "black_coffee_twig_borer" and va["report_id"] == r["report_id"]
    assert va["text_local"].startswith("Kahawa Visual Aid:")
    rep = [x for x in client.get("/api/reports").json() if x["id"] == r["report_id"]][0]
    assert rep["visual_aid"] == "black_coffee_twig_borer"
    assert "Visual Aid" in client.get(f"/api/reports/{r['report_id']}/escalation").json()["markdown"]
    img = client.get("/api/visual-aids/black_coffee_twig_borer/full.jpg")
    assert img.status_code == 200 and img.headers["content-type"] == "image/jpeg"
    assert client.get("/api/visual-aids/black_coffee_twig_borer/thumb.jpg").status_code == 200


def test_basic_phone_gets_text_only(client):
    run(BCTB, phone="basic")
    assert kinds() == ["answer"]


def test_failsafe_and_pending_confirm_get_no_picture(client):
    run("Ennimiro yange erina ekizibu, simanyi kiki.")
    assert kinds() == ["failsafe"]
    r = run("Ndabye obutuli mu mwanyi.")  # near-match: asks first, nothing sent yet
    assert r["needs_confirmation"] and kinds() == ["failsafe"]
    pipeline.confirm(r["report_id"], True)  # farmer pressed 1 -> answer + picture
    assert kinds()[-2:] == ["answer", "visual_aid"]


def test_coffee_wilt_standard_reply_no_picture(client):
    r = run(WILT)
    assert kinds() == ["answer"] and r["priority"] == "high"
    assert "as soon as possible" in db.sms_for("F001")[0]["text_en"]


def test_draft_answer_or_unready_picture_never_sent(client):
    assert visual_aid.for_problem("coffee_red_blister") is None      # answer draft + picture waiting
    db.update_answer("ans_blister", status="approved")
    assert visual_aid.for_problem("coffee_red_blister") is None      # picture still 'waiting'
    db.update_answer("ans_rust", status="draft")
    assert visual_aid.for_problem("coffee_leaf_rust") is None        # answer moved back to draft
    r = run(RUST)
    assert r["failsafe"] and "visual_aid" not in kinds()


def test_officer_release_and_warning(client):
    r = run("Ennimiro yange erina ekizibu, simanyi kiki.")
    client.post(f"/api/reports/{r['report_id']}/release", json={"answer_id": "ans_cbb"})
    assert kinds()[-2:] == ["answer", "visual_aid"] and db.sms_for("F001")[0]["media"] == "coffee_berry_borer"
    n = len(kinds())
    client.post("/api/warnings", json={"problem": "black_coffee_twig_borer", "village": "Lukolo", "answer_id": "ans_bctb_warn"})
    assert "visual_aid" not in kinds()[n:]                           # village warnings: text only


def test_files_only_from_manifest(client):
    assert client.get("/api/visual-aids/..%2Fmanifest/full.jpg").status_code == 404
    assert client.get("/api/visual-aids/coffee_berry_borer/other.jpg").status_code == 404
    L = {x["problem"]: x for x in client.get("/api/visual-aids").json()}
    assert L["coffee_leaf_rust"]["sent"] and not L["coffee_red_blister"]["sent"] and not L[None]["sent"]
