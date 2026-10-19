"""Dataset capture (PLAN T2): every audio clip = one row in `calls`.

Sources: web (browser phone: someone speaking), external:<name> (public speech, imported), synthetic (TTS).
Speakers are pseudonymous (salted hash of the farmer id / dataset speaker id) and the train/dev/test split is decided
per SPEAKER, never per clip, so one voice never ends up in both train and test.
Voice recordings are personal data even without names: export only what the licence/consent allows.
"""
import hashlib
import io
import json
import zipfile
from pathlib import Path

from app import db

APP_DIR = Path(__file__).resolve().parent.parent
OWN_LICENCE = "Kahawa own data: recorded with farmer consent ({v}); not for redistribution"
SYNTHETIC_LICENCE = "SYNTHETIC: TTS of team-written text (data/demo_audio/lg/README.md); not a real farmer's voice"
SPLIT_SALT = "kahawa-split-v1"
PROBLEMS = None  # filled lazily from extract.PROBLEMS
SEVERITIES = ("low", "medium", "high")
LABEL_BASIS = ("phone", "visit")


def speaker_hash(raw: str) -> str:
    return hashlib.sha256(f"{SPLIT_SALT}:{raw}".encode()).hexdigest()[:12]


def split_for(spk: str) -> str:
    b = int(spk[:8], 16) % 10
    return "test" if b == 0 else "dev" if b == 1 else "train"


def on_call_audio(call_id: str, farmer_id: str, asr: dict, consent_version: str | None, source: str = "web") -> dict:
    """Dataset fields for a browser-phone call with audio. A synthetic (TTS) clip is not the farmer's voice:
    its own licence line and one shared 'synthetic' speaker, so it never lands in a real speaker's split."""
    if source == "synthetic":
        spk = speaker_hash("synthetic:tts")
        lic = SYNTHETIC_LICENCE
    else:
        spk = speaker_hash(f"farmer:{farmer_id}")
        lic = OWN_LICENCE.format(v=consent_version or "?")
    return {"licence": lic, "asr_model": asr.get("asr_model"),
            "transcript_machine": asr.get("transcript"), "speaker_hash": spk, "split": split_for(spk)}


def correct_transcript(call_id: str, text: str):
    db.update_call(call_id, transcript_corrected=text.strip(), corrected_at=db.now())


def label(report_id: str, problem: str, severity: str | None, basis: str):
    from app import extract
    if problem not in extract.PROBLEMS:
        raise ValueError(f"problem must be one of {extract.PROBLEMS}")
    if severity not in (None, "", *SEVERITIES):
        raise ValueError(f"severity must be one of {SEVERITIES}")
    if basis not in LABEL_BASIS:
        raise ValueError(f"label_basis must be one of {LABEL_BASIS}")
    db.update_report(report_id, label_problem=problem, label_severity=severity or None, label_basis=basis,
                     labelled_at=db.now())


def rows(licence: str | None = None, source: str | None = None) -> list:
    """Dataset rows: calls with audio, joined with the officer label. No farmer id, no name, no phone."""
    with db.conn() as c:
        rs = [dict(r) for r in c.execute(
            "SELECT c.*, r.problem AS problem_ai, r.label_problem, r.label_severity, r.label_basis, r.severity,"
            " r.village FROM calls c LEFT JOIN reports r ON r.id = c.report_id"
            " WHERE c.audio_path IS NOT NULL AND COALESCE(c.refused, 0) = 0 ORDER BY c.started_at")]
    out = []
    for r in rs:
        r.pop("farmer_id", None)  # never in the dataset: speakers are pseudonymous hashes
        src = r.get("source") or "web"
        if licence and licence.lower() not in (r.get("licence") or "").lower():
            continue
        if source and not src.startswith(source):
            continue
        out.append(r)
    return out


def stats() -> dict:
    rs = rows()
    groups = {}
    for r in rs:
        k = (r.get("source") or "web", r.get("lang") or "?")
        g = groups.setdefault(k, {"source": k[0], "lang": k[1], "clips": 0, "seconds": 0.0, "corrected": 0,
                                   "labelled": 0, "machine_transcript": 0, "speakers": set(),
                                   "split": {"train": 0, "dev": 0, "test": 0}})
        g["clips"] += 1
        g["seconds"] += r.get("duration_s") or 0
        g["corrected"] += bool(r.get("transcript_corrected"))
        g["labelled"] += bool(r.get("label_problem"))
        g["machine_transcript"] += bool(r.get("transcript_machine"))
        if r.get("speaker_hash"):
            g["speakers"].add(r["speaker_hash"])
        if r.get("split") in g["split"]:
            g["split"][r["split"]] += 1
    out = []
    for g in groups.values():
        g["speakers"] = len(g["speakers"])
        g["seconds"] = round(g["seconds"], 1)
        g["hours"] = round(g["seconds"] / 3600, 3)
        out.append(g)
    out.sort(key=lambda g: (not g["source"].startswith("web"), g["source"], g["lang"]))
    with db.conn() as c:
        typed = c.execute("SELECT COUNT(*) FROM reports WHERE input != 'audio' OR input IS NULL").fetchone()[0]
    tot = {k: sum(g[k] for g in out) for k in ("clips", "corrected", "labelled", "seconds", "speakers")}
    tot["seconds"] = round(tot["seconds"], 1)
    tot["hours"] = round(tot["seconds"] / 3600, 3)
    return {"groups": out, "total": tot, "typed_reports_without_audio": typed,
            "note": "Speakers are pseudonymous hashes; split is per speaker. No real farmer calls yet."}


def export_zip(licence: str | None = None, source: str | None = None) -> bytes:
    """Hugging Face `audiofolder` layout: metadata.jsonl + audio/<call_id>.<ext>."""
    buf = io.BytesIO()
    n = 0
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        meta = []
        for r in rows(licence, source):
            p = APP_DIR / r["audio_path"]
            if not p.exists():
                continue
            name = f"audio/{r['call_id']}{p.suffix}"
            z.write(p, name)
            meta.append({"file_name": name, "transcription": r.get("transcript_corrected") or r.get("transcript_machine") or "",
                         "transcription_machine": r.get("transcript_machine"), "corrected": bool(r.get("transcript_corrected")),
                         "lang": r.get("lang"), "source": r.get("source") or "web", "licence": r.get("licence"),
                         "consent_version": r.get("consent_version"), "split": r.get("split"),
                         "speaker": r.get("speaker_hash"), "duration_s": r.get("duration_s"),
                         "sample_rate": r.get("sample_rate"), "asr_model": r.get("asr_model"),
                         "problem_ai": r.get("problem_ai"), "problem_officer": r.get("label_problem"),
                         "severity_officer": r.get("label_severity"), "label_basis": r.get("label_basis"),
                         "village": r.get("village"), "external_id": r.get("external_id")})
            n += 1
        z.writestr("metadata.jsonl", "".join(json.dumps(m, ensure_ascii=False) + "\n" for m in meta))
        z.writestr("README.txt", "Kahawa dataset export. Speakers are pseudonymous; split is per speaker.\n"
                   "Check the licence column before sharing: own calls are consent-based and not for redistribution.\n"
                   f"Rows: {n}\n")
    return buf.getvalue()


def import_external(manifest: Path) -> int:
    """Load public clips (scripts/import_external.py manifest) as dataset rows. Re-runs replace them.
    One row per audio FILE (older manifests could list a file twice: last line wins, it matches the file)."""
    lines = [json.loads(l) for l in manifest.read_text(encoding="utf-8").splitlines() if l.strip()]
    by_path = {m["path"]: m for m in lines}
    rows_ = []
    for path, m in by_path.items():
        spk = speaker_hash(f"{m['source']}:{m['speaker_id']}") if m.get("speaker_id") else None
        rows_.append(("X" + hashlib.sha256(path.encode()).hexdigest()[:10], db.now(), "imported", f"external:{m['source']}",
                      "lg", path, m.get("path_8k"), m.get("duration_s"), 16000, m.get("licence"), m.get("transcript"),
                      spk, m.get("split"), m["id"]))
    with db.conn() as c:
        c.execute("DELETE FROM calls WHERE source LIKE 'external:%'")
        c.executemany("INSERT INTO calls(call_id, started_at, step, source, lang, audio_path, audio_8k_path, duration_s,"
                      " sample_rate, licence, transcript_corrected, speaker_hash, split, external_id)"
                      " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)", rows_)
    return len(rows_)
