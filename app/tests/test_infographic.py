"""pytest: picture page /i/<code> and the SMS link (PLAN T3)."""
import os
import sys
from pathlib import Path

import pytest

os.environ["USE_LLM"] = "0"
os.environ["KAHAWA_IMPORT_EXTERNAL"] = "0"
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import offline  # noqa: E402,F401
from fastapi.testclient import TestClient  # noqa: E402

from app import db, main, pipeline  # noqa: E402


@pytest.fixture()
def client(tmp_path):
    db.DB_PATH = tmp_path / "t.db"
    db.init(reset=True)
    return TestClient(main.app)


def test_page_shows_approved_steps_offline(client):
    r = client.get("/i/rust")
    assert r.status_code == 200 and len(r.content) < 100_000
    a = db.answer("ans_rust")
    assert all(s.replace("'", "&#x27;") in r.text for s in a["steps_local"])
    assert "http" not in r.text.replace("http-equiv", "")  # no external resources (offline)
    en = client.get("/i/rust", params={"lang": "en"}).text
    assert a["steps_en"][0] in en


def test_draft_or_unknown_gives_404(client):
    assert client.get("/i/blister").status_code == 404   # red blister answer is still a draft
    assert client.get("/i/nope").status_code == 404
    db.update_answer("ans_blister", status="approved")
    assert client.get("/i/blister").status_code == 200    # appears once the officer approves it


def test_link_only_for_phones_that_open_links(client):
    db.set_consent("F001")
    db.update_farmer("F001", phone_type="smart")
    r = pipeline.process("F001", {"transcript": "Ebikoola biriko obuwunga bwa kyenvu", "asr_ok": True, "input": "typed"}, use_llm=False)
    assert r["reply_local"].endswith("/i/rust") and "Ebifaananyi:" in r["reply_local"]
    assert db.sms_for("F001")[0]["text_local"] == r["reply_local"]
    db.update_farmer("F001", phone_type="basic")
    r = pipeline.process("F001", {"transcript": "Ebikoola biriko obuwunga bwa kyenvu", "asr_ok": True, "input": "typed"}, use_llm=False)
    assert "/i/" not in r["reply_local"] and r["reply_local"] == db.answer("ans_rust")["text_local"]


def test_failsafe_never_gets_a_link(client):
    db.set_consent("F001")
    db.update_farmer("F001", phone_type="smart")
    r = pipeline.process("F001", {"transcript": "Ennimiro yange erina ekizibu", "asr_ok": True, "input": "typed"}, use_llm=False)
    assert r["failsafe"] and "/i/" not in r["reply_local"]
