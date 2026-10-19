"""3-step picture page for each problem (PLAN T3): /i/<code>. Built from the APPROVED advice in the answer library
(steps_local / steps_en), so it never shows anything the officer has not approved. Offline: no fonts, no CDN, inline SVG.
Phones that can open links (phone_type "smart") get a short link at the end of the answer SMS."""
import html
import os

from app import db

CODES = {"cwd": "coffee_wilt_disease", "bctb": "black_coffee_twig_borer", "blister": "coffee_red_blister",
         "cat": "leaf_caterpillars", "cbb": "coffee_berry_borer", "rust": "coffee_leaf_rust"}
CODE_FOR = {v: k for k, v in CODES.items()}
COLOR = {"coffee_wilt_disease": "#7a2e2e", "black_coffee_twig_borer": "#3d3a36", "coffee_red_blister": "#c0392b",
         "leaf_caterpillars": "#5b6b2f", "coffee_berry_borer": "#8a5a2b", "coffee_leaf_rust": "#d9622b"}
# simple line icons per step position: look / act / protect
ICONS = [
    '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    '<path d="M6 3v12"/><path d="M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/><path d="M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/><path d="M15 6 6 15"/>',
    '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
]


def link_base() -> str:
    return os.getenv("KAHAWA_LINK_BASE", "http://localhost:8000").rstrip("/")


def link_suffix(problem: str | None, lang: str | None) -> str:
    code = CODE_FOR.get(problem or "")
    if not code or not db.approved_answer(problem):
        return ""
    return f" {'Pictures' if lang == 'en' else 'Ebifaananyi'}: {link_base()}/i/{code}"


def page(code: str, lang: str = "lg") -> tuple[int, str]:
    problem = CODES.get(code)
    a = db.approved_answer(problem) if problem else None
    e = html.escape
    if not a or not a.get("steps_local"):
        body = "<h1>Kahawa</h1><p>Tewali bulagirizi bukakasiddwa. / No checked advice yet.</p>"
        return 404, _shell(body, "#59625d")
    steps = a["steps_en"] if lang == "en" else a["steps_local"]
    title = a["text_en"] if lang == "en" else a["text_local"]
    title = title.split(". ")[0].replace("Kahawa checked answer: ", "").replace("Kahawa: ", "")
    cards = "".join(
        f'<li><div class="n">{i}</div><svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[min(i - 1, 2)]}</svg>'
        f'<p>{e(s)}</p></li>' for i, s in enumerate(steps, 1))
    other = "lg" if lang == "en" else "en"
    body = (f'<header><div class="tag">Kahawa · {"checked advice" if lang == "en" else "okuddamu okukakasiddwa"}</div>'
            f'<h1>{e(title)}</h1></header><ol>{cards}</ol>'
            f'<p class="note">{"Talk to the extension officer before using any chemical." if lang == "en" else "Yogera n&#39;omukozi w&#39;ebyobulimi nga tonnakozesa ddagala."}</p>'
            f'<a class="sw" href="?lang={other}">{"Luganda" if other == "lg" else "English"}</a>')
    return 200, _shell(body, COLOR.get(problem, "#1f5c3f"), lang)


def _shell(body: str, color: str, lang: str = "lg") -> str:
    return f"""<!doctype html><html lang="{lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Kahawa</title><style>
:root{{--c:{color}}}*{{box-sizing:border-box}}body{{margin:0;font:17px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
background:#f6f3ea;color:#1c2620}}header{{background:var(--c);color:#fff;padding:20px 18px 22px}}
.tag{{font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;opacity:.85}}
h1{{font-size:24px;line-height:1.2;margin:6px 0 0}}ol{{list-style:none;margin:0;padding:16px;display:grid;gap:12px}}
li{{background:#fff;border-radius:16px;padding:16px;display:grid;grid-template-columns:44px 1fr;gap:4px 12px;align-items:start;
box-shadow:0 1px 0 rgba(0,0,0,.06)}}.n{{grid-row:span 2;width:44px;height:44px;border-radius:50%;background:var(--c);color:#fff;
display:grid;place-items:center;font-weight:800;font-size:22px}}svg{{width:28px;height:28px;fill:none;stroke:var(--c);
stroke-width:2;stroke-linecap:round;stroke-linejoin:round}}li p{{margin:0;font-size:18px;font-weight:600}}
.note{{margin:4px 16px 12px;font-size:14px;color:#59625d}}.sw{{display:inline-block;margin:0 16px 24px;color:var(--c);font-weight:700}}
</style></head><body>{body}</body></html>"""
