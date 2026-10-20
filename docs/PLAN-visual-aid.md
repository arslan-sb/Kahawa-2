# Plan: Visual Aid (branch `feature/visual-aid`)

Requested 2026-10-20 by the co-founders. After an **approved** answer SMS, a farmer whose phone can show pictures also
gets the problem's picture guide. Screen label: **"Visual Aid"**. In the demo it arrives on the simulated phone; to
investors we say the real channel will be WhatsApp or similar (decided later).

Branch from `feature/luganda-mvp`. Merge into it **only if the full journey has run twice by Wednesday 11:00**
(freeze 12:00). Otherwise Thursday shows the current flow and the Visual Aid goes on a slide.

Assets: `app/data/visual_aids/` (5 pictures + `manifest.json` + README). Estimate: **~3–3.5 h** in total.

## Rules (from CLAUDE.md, applied to pictures)
- Sent only when the **answer is approved** AND the picture's manifest status is `ready` AND the farmer's phone type is
  `smart` ("opens pictures/links"). Never with the fail-safe, a pending "Did you say …?", a draft answer, a warning, or a
  basic phone.
- Same trigger points as the answer SMS: auto-answer, farmer pressed 1 on a near-match, officer "Send to farmer",
  stacked reply.
- A picture must not say more than the approved answer, and **never pesticide names or doses** (blocked in the manifest).
- Every Visual Aid is a stored outbound message (what was sent, when, to which report), so the officer view and exports
  show exactly what the farmer received. Village only, never names.
- Pictures are labelled with their source; they stay "pending agronomist + native speaker review".

## Decisions (Arslan, 2026-10-20 21:15)
- **Leaf rust:** keep the picture as provided (incl. the fungicide step) and send it. Recorded as an explicit exception to
  the "never pesticide names" rule; agronomist review still pending. Status `ready`.
- **Coffee wilt:** no picture. The farmer gets the standard approved reply, now ending "The extension officer will get in
  touch as soon as possible" (lg: "Omukozi w'ebyobulimi ajja kukutuukirira mangu nga bwe kisoboka", DRAFT).
- **Stem borers** and the **source** of the pictures: left as they are (stem borers `blocked`).
- **Link:** removed from the SMS entirely; the Visual Aid replaces it (the `/i/<code>` page still exists, not sent).
- Screen label: **"Visual Aid"**.

## Decisions that were open (kept for the record)
1. **Leaf rust picture, step 3** names a fungicide product and dose ("Cuprous oxide … Copper Nordox, 3.8 kg/ha"). Options:
   a) crop the picture to steps 1–2 (fast; I can do it), b) regenerate it without chemicals, c) leave rust without a
   Visual Aid. Until decided: `blocked`.
2. **Stem borers** are not one of our six problems and step B names an insecticide (Ultracide). Proposal: keep `blocked`
   until after Thursday (new problem class = word lists + answer + eval sentences).
3. **Content differs from the SMS** for rust and red blister (and slightly for twig borer). Which one is right is an
   agronomist question. Proposal for Thursday: demo the two consistent ones (**twig borer, berry borer**).
4. **SMS link:** when a Visual Aid is sent, drop the picture-page link from the SMS (shorter SMS, no duplicate)?
   Proposal: yes; keep the link only for approved answers that have no `ready` picture.
5. **Source/licence** of the pictures (who made them, AI-generated?) for the manifest and the honesty slide.

## Steps

### V1 Assets (~20 min)
- [x] Pictures in `app/data/visual_aids/originals/` + `manifest.json` (problem, answer, status, steps, issues) + README.
- [x] `scripts/make_visual_aids.py`: web copies (JPEG/WebP, ~1024 px, target < 300 KB) + thumbnails (~240 px) into
  `data/visual_aids/web/` (the originals are ~3 MB each: too heavy for a phone, and a real WhatsApp send). Apply
  decision 1 (crop) if chosen.

### V2 Backend (~45 min)
- [x] `app/app/visual_aid.py`: load the manifest; `for_problem(problem)` returns the picture only if status `ready`,
  the file exists and `db.approved_answer(problem)` exists.
- [x] `db.py`: SCHEMA_VERSION 9; `sms` gets `media` (picture id) and `channel` (`sms` | `visual_aid`).
  `send_sms(kind="answer")` for a smart phone: write the SMS, then a second row `kind="visual_aid"`, `channel="visual_aid"`,
  `media=<problem>`, short caption ("Kahawa Visual Aid: <problem name>", lg/en); apply decision 4 to the link.
- [x] Routes: `GET /api/visual-aids` (manifest + status, for the officer library), `GET /api/visual-aids/{problem}.jpg`
  and `…/thumb.jpg` (files from the manifest only, never a user path).
- [x] Escalation report + officer "what the farmer was told": "SMS + Visual Aid (<problem>)".
- [x] pytest (`tests/test_visual_aid.py`, 7 cases): sent for approved + ready + smart; NOT for basic phone, fail-safe, pending confirm, draft answer,
  blocked picture, warnings; officer release and stacked reply also send it; one Visual Aid per answer SMS.
  `test_gsm7.py` still passes (caption is GSM-7). Smoke: one check.

### V3 Demo UI, Next.js `app/web/` (~1 h)
- [x] Phone: ~2.5 s after the answer SMS notification, a second notification **"Visual Aid · Kahawa"** with a thumbnail.
- [x] Inbox: the Visual Aid as a picture card (thumbnail, caption, label "Visual Aid"); tap → full-screen viewer inside
  the phone frame (tall picture scrolls vertically), Back returns. No browser tab, no "WhatsApp" branding on screen.
- [x] Presenter tools: one line "Visual Aid: shown here on the phone; in the pilot sent via WhatsApp or similar" and a
  note when a farmer is a basic phone ("text only"). The phone-type switch already exists: show both on stage.
- [x] Officer: Visual Aid thumbnail in "What the farmer has been told"; answer library shows each answer's picture with
  its status and issues (blocked/waiting visibly marked).

### V4 Fallback screens `app/static/` (~30–45 min)
- [x] Phone inbox renders the Visual Aid card + overlay viewer; officer shows the thumbnail. (CLAUDE.md: keep both UIs
  in step until Thursday.)

### V5 Test, docs, merge (~30 min)
- [x] pytest 43, script tests 4, smoke 43 (`check_demo_lg.py` unchanged: no ASR change); Playwright: D2 twig borer on a smart phone → SMS then Visual Aid;
  same clip on a basic phone → SMS only; D3 berry borer; fail-safe → none; run the whole journey **twice**.
- [x] Update `app/README.md` (demo flow), `docs/PROGRESS.md`, `docs/DEVLOG.md`, `app/docs/models.md` (picture source).
- [ ] Merge into `feature/luganda-mvp` only if green by Wednesday 11:00 (Arslan decides; built + tested 2026-10-20 21:40:
  Next.js and fallback, full journey twice each, 0 browser errors).

## Done when
On the demo laptop, twig borer and berry borer reports from a "opens pictures" farmer show the SMS and then the Visual
Aid on the phone (twice in a row), a basic-phone farmer gets text only, a fail-safe gets no picture, and the officer
sees exactly what was sent.

## What to say on Thursday
Visual Aids go to farmers whose phones can show pictures (a minority today: GSMA 2025 counts ~22% active mobile internet
users in Uganda). Voice + SMS stay the core channel. In the pilot the picture goes via WhatsApp or a similar channel
(cost per message and opt-in included in the unit economics), and printed cards via extension officers for basic phones.
