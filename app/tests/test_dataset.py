"""pytest: dataset capture (PLAN T2). Temp DB + temp audio dir; ASR is stubbed (fast, no model needed).
    cd app && HF_HUB_OFFLINE=1 USE_LLM=0 .venv/bin/python -m pytest -q tests"""
import io
import json
import os
import sys
import wave
import zipfile
from pathlib import Path

import pytest

os.environ["USE_LLM"] = "0"
os.environ["KAHAWA_IMPORT_EXTERNAL"] = "0"  # tests never load the downloaded public clips
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import offline  # noqa: E402,F401
from fastapi.testclient import TestClient  # noqa: E402

from app import asr, dataset, db, main  # noqa: E402


def wav_bytes(seconds=1.0, rate=16000):
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
        w.writeframes(b"\x00\x01" * int(seconds * rate))
    return b.getvalue()


@pytest.fixture()
def client(tmp_path, monkeypatch):
    db.DB_PATH = tmp_path / "t.db"
    db.init(reset=True)
    monkeypatch.setattr(main, "CALLS_DIR", tmp_path / "data" / "calls")
    monkeypatch.setattr(dataset, "APP_DIR", tmp_path)
    monkeypatch.setattr(asr, "transcribe", lambda path, lang="lg", **k: {
        "transcript": "Ebikoola biriko obuwunga bwa kyenvu", "asr_ok": True, "avg_logprob": -0.2,
        "no_speech_prob": 0.01, "duration_s": 1.0, "asr_model": "stub-lg", "lang": lang, "lang_ok": True})
    return TestClient(main.app)


def call_with_audio(c, fid="F002"):
    v = c.post("/api/call/start", json={"farmer_id": fid}).json()
    v = c.post("/api/call/key", json={"call_id": v["call_id"], "step": "lang", "key": "1"}).json()
    assert v["step"] == "record"
    r = c.post("/api/call/report", data={"call_id": v["call_id"]}, files={"audio": ("note.wav", wav_bytes(), "audio/wav")})
    assert r.status_code == 200, r.text
    return r.json()


def test_audio_call_becomes_dataset_row(client):
    r = call_with_audio(client)
    row = db.call(r["call_id"])
    assert row["licence"].startswith("Kahawa own data") and "v1-2026-10-18" in row["licence"]
    assert row["transcript_machine"] == "Ebikoola biriko obuwunga bwa kyenvu" and row["asr_model"] == "stub-lg"
    assert row["split"] in ("train", "dev", "test") and len(row["speaker_hash"]) == 12
    assert "F002" not in json.dumps(dataset.rows())  # no farmer id in dataset rows
    s = client.get("/api/dataset/stats").json()
    web = [g for g in s["groups"] if g["source"] == "web"][0]
    assert (web["clips"], web["corrected"], web["labelled"], web["speakers"]) == (1, 0, 0, 1)


def test_same_speaker_same_split(client):
    a, b = call_with_audio(client), call_with_audio(client)
    assert db.call(a["call_id"])["split"] == db.call(b["call_id"])["split"]
    assert db.call(a["call_id"])["speaker_hash"] == db.call(b["call_id"])["speaker_hash"]


def test_correct_and_label_then_export(client):
    r = call_with_audio(client)
    assert client.put(f"/api/calls/{r['call_id']}/transcript", json={"text": " "}).status_code == 400
    assert client.put(f"/api/calls/{r['call_id']}/transcript", json={"text": "Ebikoola biriko obuwunga bwa kyenvu wansi"}).status_code == 200
    bad = client.put(f"/api/reports/{r['report_id']}/label", json={"problem": "drought", "label_basis": "phone"})
    assert bad.status_code == 400
    ok = client.put(f"/api/reports/{r['report_id']}/label",
                    json={"problem": "coffee_leaf_rust", "severity": "medium", "label_basis": "visit"})
    assert ok.status_code == 200
    s = client.get("/api/dataset/stats").json()["total"]
    assert (s["clips"], s["corrected"], s["labelled"]) == (1, 1, 1)
    z = zipfile.ZipFile(io.BytesIO(client.get("/api/dataset/export").content))
    meta = [json.loads(l) for l in z.read("metadata.jsonl").decode().splitlines()]
    assert len(meta) == 1 and meta[0]["file_name"] in z.namelist()
    m = meta[0]
    assert (m["transcription"], m["corrected"], m["problem_officer"], m["label_basis"], m["source"]) == \
        ("Ebikoola biriko obuwunga bwa kyenvu wansi", True, "coffee_leaf_rust", "visit", "web")
    # licence filter: own consent-based data is excluded when exporting CC-BY only
    z2 = zipfile.ZipFile(io.BytesIO(client.get("/api/dataset/export", params={"licence": "CC-BY"}).content))
    assert z2.read("metadata.jsonl").decode() == ""


def test_refused_call_has_no_dataset_row(client):
    v = client.post("/api/call/start", json={"farmer_id": "F001"}).json()  # F001: consent not given yet
    assert v["step"] == "consent"
    client.post("/api/call/key", json={"call_id": v["call_id"], "step": "consent", "key": "2"})
    assert dataset.rows() == []


def test_import_external_manifest(client, tmp_path):
    (tmp_path / "data/external/fleurs/test").mkdir(parents=True)
    (tmp_path / "data/external/fleurs/test/1.wav").write_bytes(wav_bytes())
    man = tmp_path / "manifest.jsonl"
    man.write_text(json.dumps({"id": "fleurs:1", "source": "fleurs", "licence": "CC-BY-4.0 (google/fleurs)",
                               "split": "test", "speaker_id": None, "transcript": "Omwana agenda ku ssomero.",
                               "path": "data/external/fleurs/test/1.wav", "duration_s": 1.0}) + "\n")
    assert dataset.import_external(man) == 1
    assert dataset.import_external(man) == 1  # re-run replaces, no duplicates
    g = [x for x in dataset.stats()["groups"] if x["source"] == "external:fleurs"][0]
    assert (g["clips"], g["corrected"], g["split"]["test"]) == (1, 1, 1)
    z = zipfile.ZipFile(io.BytesIO(main.app and dataset.export_zip(licence="CC-BY")))
    assert len(z.read("metadata.jsonl").decode().splitlines()) == 1


def test_synthetic_clip_is_labelled_synthetic_not_farmer(client):
    """Presenter's TTS clip: source 'synthetic', synthetic licence, report flagged, not the farmer's speaker hash."""
    v = client.post("/api/call/start", json={"farmer_id": "F002"}).json()
    v = client.post("/api/call/key", json={"call_id": v["call_id"], "step": "lang", "key": "1"}).json()
    r = client.post("/api/call/report", data={"call_id": v["call_id"], "source": "synthetic"},
                    files={"audio": ("SYNTHETIC_LG_L13.wav", wav_bytes(), "audio/wav")}).json()
    row = db.call(r["call_id"])
    assert row["source"] == "synthetic" and row["licence"].startswith("SYNTHETIC")
    assert row["speaker_hash"] != dataset.speaker_hash("farmer:F002")
    assert db.report(r["report_id"])["synthetic"]
    groups = {g["source"] for g in client.get("/api/dataset/stats").json()["groups"]}
    assert "synthetic" in groups and "web" not in groups
    bad = client.post("/api/call/report", data={"farmer_id": "F002", "text": "x", "source": "radio"})
    assert bad.status_code == 400
