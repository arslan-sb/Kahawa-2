#!/usr/bin/env python3
"""Download public Luganda speech into data/external/ (build time, needs internet + HF_TOKEN in app/.env).

  .venv-build/bin/python scripts/import_external.py --source fleurs --split test --n 150
  .venv-build/bin/python scripts/import_external.py --source waxal  --split test --n 150
  .venv-build/bin/python scripts/import_external.py --source salt   --split test --n 150
  .venv-build/bin/python scripts/import_external.py --source keywords      # Makerere agri keyword list (names only)
  .venv-build/bin/python scripts/import_external.py --source all

Per clip it writes a 16 kHz mono WAV and an 8 kHz phone-line copy (300-3400 Hz), and one line in
data/external/manifest.jsonl: id, source, licence, split, speaker_id, gender, transcript, path, path_8k, duration_s.
Re-running a source/split replaces its manifest lines. Only openly licensed sets; licence stored per clip.
FLEURS has no speaker ids (speaker_id = null): never use FLEURS to make speaker-disjoint training splits.
"""
import argparse
import io
import json
import os
import sys
import tarfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ["HF_HUB_OFFLINE"] = "0"  # this script downloads; the app itself stays offline
try:
    from dotenv import load_dotenv
    load_dotenv(ROOT / ".env")
except ImportError:
    pass

from app import audio as au  # noqa: E402

OUT = ROOT / "data" / "external"
MANIFEST = OUT / "manifest.jsonl"
LICENCE = {
    "fleurs": "CC-BY-4.0 (google/fleurs)",
    "waxal": "CC-BY-4.0 / CC-BY-SA-4.0 (google/WaxalNLP card lists both; check lug_asr before redistribution)",
    "salt": "CC-BY-SA-4.0 (Sunbird/salt, gated)",
}
TOKEN = os.getenv("HF_TOKEN") or None


def save_clip(source, split, cid, a16, meta):
    d = OUT / source / split
    p16, p8 = d / f"{cid}.wav", d / f"{cid}_8k.wav"
    au.write_wav(p16, a16, 16000)
    au.write_wav(p8, au.phone_line(a16), 8000)
    return {"id": f"{source}:{cid}", "source": source, "licence": LICENCE[source], "split": split,
            "path": str(p16.relative_to(ROOT)), "path_8k": str(p8.relative_to(ROOT)),
            "duration_s": round(len(a16) / 16000, 2), **meta}


def write_manifest(source, split, rows):
    old = []
    if MANIFEST.exists():
        old = [json.loads(l) for l in MANIFEST.read_text(encoding="utf-8").splitlines() if l.strip()]
        old = [r for r in old if not (r["source"] == source and r["split"] == split)]
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in old + rows), encoding="utf-8")
    print(f"{source}/{split}: {len(rows)} clips, {sum(r['duration_s'] for r in rows) / 60:.1f} min -> {MANIFEST.relative_to(ROOT)}")


def fleurs(split, n):
    from huggingface_hub import hf_hub_download
    tsv = hf_hub_download("google/fleurs", f"data/lg_ug/{split}.tsv", repo_type="dataset", token=TOKEN)
    rows = []
    for line in Path(tsv).read_text(encoding="utf-8").splitlines():
        c = line.split("\t")
        if len(c) >= 4:
            rows.append({"fid": c[0], "file": c[1], "raw": c[2], "norm": c[3], "gender": c[6] if len(c) > 6 else None})
    rows = rows[:n]
    want = {r["file"]: r for r in rows}
    print(f"fleurs: downloading audio/{split}.tar.gz (large, cached by huggingface_hub)…")
    tgz = hf_hub_download("google/fleurs", f"data/lg_ug/audio/{split}.tar.gz", repo_type="dataset", token=TOKEN)
    out = []
    with tarfile.open(tgz, "r:gz") as tf:
        for m in tf:
            name = os.path.basename(m.name)
            if m.isfile() and name in want:
                r = want.pop(name)
                a16 = au.decode(io.BytesIO(tf.extractfile(m).read()), 16000)
                out.append(save_clip("fleurs", split, Path(name).stem, a16,
                                     {"speaker_id": None, "gender": r["gender"], "transcript": r["raw"],
                                      "transcript_norm": r["norm"], "fleurs_id": r["fid"]}))
                if not want:
                    break
    write_manifest("fleurs", split, out)


def _hf_stream(repo, config, split, n, source):
    from datasets import Audio, load_dataset
    ds = load_dataset(repo, config, split=split, streaming=True, token=TOKEN)
    ds = ds.cast_column("audio", Audio(decode=False))
    first = True
    out = []
    for i, ex in enumerate(ds):
        if first:
            print(f"{source}: columns = {sorted(ex.keys())}")
            first = False
        text = next((ex[k] for k in ("transcription", "text", "sentence", "lug_text", "transcript") if ex.get(k)), None)
        if not text:
            raise SystemExit(f"{source}: no transcript column found in {sorted(ex.keys())} - tell Claude the column names")
        aud = ex["audio"]
        raw = aud.get("bytes") or (open(aud["path"], "rb").read() if aud.get("path") and os.path.exists(aud["path"]) else None)
        if not raw:
            continue
        a16 = au.decode(io.BytesIO(raw), 16000)
        spk = ex.get("speaker_id") or ex.get("speaker") or ex.get("speaker_id_hash")
        # SALT: several speakers read the same sentence id -> include the speaker (and index) so files never overwrite
        cid = str(ex.get("id") or ex.get("audio_id") or i).replace("/", "_")
        cid = f"{cid}_{str(spk).replace('/', '_')}" if spk is not None else cid
        if any(r["id"] == f"{source}:{cid}" for r in out):
            cid = f"{cid}_{i}"
        out.append(save_clip(source, split, cid, a16, {"speaker_id": None if spk is None else str(spk),
                                                      "gender": ex.get("gender"), "transcript": text}))
        if len(out) >= n:
            break
    write_manifest(source, split, out)


def waxal(split, n):
    _hf_stream("google/WaxalNLP", "lug_asr", split, n, "waxal")


def salt(split, n):
    _hf_stream("Sunbird/salt", "multispeaker-lug", split, n, "salt")


def keywords(_split, _n):
    """Makerere University Agriculture Keywords (Zenodo 4347308): keyword names = folder names in the zip.
    Only the names are kept (data/external/keywords/agri_keywords.json), for cross-checking our Luganda lexicon."""
    import requests
    url = "https://zenodo.org/records/4347308/files/nlp_keywords.zip?download=1"
    d = OUT / "keywords"
    d.mkdir(parents=True, exist_ok=True)
    z = d / "nlp_keywords.zip"
    if not z.exists():
        print("keywords: downloading 141 MB from Zenodo…")
        with requests.get(url, stream=True, timeout=60) as r:
            r.raise_for_status()
            with open(z, "wb") as f:
                for chunk in r.iter_content(1 << 20):
                    f.write(chunk)
    counts = {}
    with zipfile.ZipFile(z) as zf:
        for name in zf.namelist():
            parts = [p for p in name.split("/") if p]
            if len(parts) >= 2 and parts[-1].lower().endswith(".wav"):
                kw = parts[-2]
                counts[kw] = counts.get(kw, 0) + 1
    out = {"source": "Makerere University, Agriculture Keywords Dataset, Zenodo 4347308 (2020)",
           "url": "https://zenodo.org/records/4347308", "keywords": dict(sorted(counts.items()))}
    (d / "agri_keywords.json").write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"keywords: {len(counts)} keywords -> {(d / 'agri_keywords.json').relative_to(ROOT)}")


SOURCES = {"fleurs": fleurs, "waxal": waxal, "salt": salt, "keywords": keywords}

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", choices=[*SOURCES, "all"], required=True)
    ap.add_argument("--split", default="test")
    ap.add_argument("--n", type=int, default=150)
    a = ap.parse_args()
    for name in (SOURCES if a.source == "all" else [a.source]):
        try:
            SOURCES[name](a.split, a.n)
        except SystemExit:
            raise
        except Exception as e:
            print(f"!! {name} failed: {type(e).__name__}: {e}")
