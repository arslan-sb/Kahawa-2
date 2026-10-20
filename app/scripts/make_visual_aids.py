"""Build-time: phone-sized copies of the Visual Aid pictures (data/visual_aids/originals -> data/visual_aids/web).

    .venv-build/bin/python scripts/make_visual_aids.py      (needs Pillow; no network)

The originals are ~3 MB PNGs: too heavy for a phone or a WhatsApp send. Writes, per manifest item with a problem:
  web/<problem>.jpg        1024 px wide, JPEG q80 (~270-400 KB, vs ~3 MB originals)
  web/<problem>_thumb.jpg  320 x 400 px top crop (title + first step) for notifications and inbox cards
The app only serves files listed in manifest.json.
"""
import json
from pathlib import Path

from PIL import Image

DIR = Path(__file__).resolve().parent.parent / "data" / "visual_aids"


def main():
    m = json.loads((DIR / "manifest.json").read_text(encoding="utf-8"))
    out = DIR / "web"
    out.mkdir(exist_ok=True)
    for it in m["items"]:
        if not it.get("problem"):
            print(f"skip {it['file']} (no problem class)")
            continue
        im = Image.open(DIR / it["file"]).convert("RGB")
        w = 1024
        full = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS) if im.width != w else im
        full.save(out / f"{it['problem']}.jpg", "JPEG", quality=80, optimize=True, progressive=True)
        tw = 320
        t = im.resize((tw, round(im.height * tw / im.width)), Image.LANCZOS).crop((0, 0, tw, 400))
        t.save(out / f"{it['problem']}_thumb.jpg", "JPEG", quality=78, optimize=True)
        print(f"{it['problem']}: {(out / (it['problem'] + '.jpg')).stat().st_size // 1024} KB, "
              f"thumb {(out / (it['problem'] + '_thumb.jpg')).stat().st_size // 1024} KB  [{it['status']}]")


if __name__ == "__main__":
    main()
