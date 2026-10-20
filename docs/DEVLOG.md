# Kahawa Luganda MVP: development log

What was built, decided and found, day by day. Branch `feature/luganda-mvp` on arslan-sb/Kahawa-2 (`main` = state
before the MVP). Status and next steps: [`PROGRESS.md`](PROGRESS.md). Plan: [`PLAN.md`](PLAN.md).
Numbers: [`../app/docs/evidence.md`](../app/docs/evidence.md).

## Sun 2026-10-18: scope, plan, foundations
**Decided (with Arslan)**
- Pivot from Swahili/Kenya (hackathon) to **Luganda + English, central Uganda, Robusta**. Pests and diseases only.
- **No paid telephony** for the MVP (Twilio needs payment): the call is simulated in the browser, behind
  `app/app/callflow.py` so a gateway (Africa's Talking) can plug in later.
- Claude writes the word lists, answers and scripts (drafts, pending native speaker + agronomist).
- Public Luganda speech (FLEURS, WAXAL, SALT; test splits only) for evaluation; every call's audio is kept after consent.
- Speech model: **`allandclive/whisper-small-luganda`** (Apache-2.0) over the WAXAL model: better on all 3 sources.

**Built** (`fae64d4`): `CLAUDE.md` + `docs/PLAN.md`; `.env`/`.env.example`; language-neutral fields (`text_local`,
`reply_local`, `lang`); simulated IVR call flow (consent → language → phone type → voice note → trees → since → SMS);
Luganda ASR by call language with a stricter confidence gate; 6 problems from NARO 2024 + UCDA 2019; Luganda/English
word lists, answers, prompts; frozen eval set (30 reports, written before the word lists).

**Measured:** WAXAL WER 25.2% (16 kHz) / 47.1% (8 kHz phone line); extractor on typed text 93% correct, 0/22 confident-wrong.

## Mon 2026-10-19 (into the night): decisions, dataset, picture page, language check, demo audio
- Docs: progress report + how to run (`5801269`, `61a5829`). Git: all work moved to `feature/luganda-mvp`, `main` restored.
- **T1** severity (low/medium/high) from keypad + warning words, escalation report, pytest for `decide()` (`ddd383e`).
- **T2** dataset: one row per clip (source, licence, consent, model, transcripts, pseudonymous speaker, per-speaker
  split), officer correct + label, Dataset tab, export zip (`18f00d9`). Fixed: dataset rows leaked `farmer_id`; SALT
  import overwrote 3 clips when two speakers read the same sentence.
- **T3** picture page `/i/<code>` + link in SMS for phones that open links (`b32b4d0`).
- Fix: the app starts even if a speech model is missing (those notes get the fail-safe) (`c4c5584`).
- **Real test by Arslan:** English speech after pressing 1 (Luganda) came out as Luganda-sounding text (fail-safe,
  report lost). Fix (`460eb69`): the key says "English" (was "Lungereza"); **language double-check**: stock Whisper's
  P(English) switches the model at ≥ 0.8 / < 0.2; the officer sees the switch.
- **T4** (`d03aa05`, `0b4a9ad`): Sunbird TTS (build-time) → 10 Luganda prompts + 20 SYNTHETIC voice notes from the
  frozen eval set; `check_demo_lg.py` runs each through the real app twice (clean + 8 kHz) and picks the six presenter
  clips; clips are saved as `source=synthetic`.
  **Result:** clean: answer 3, asks to confirm 4, fail-safe 13, **wrong 0**; 8 kHz: 2 / 1 / 17, **wrong 0**.
  Not fixed by tuning the word lists on these sentences (frozen eval set).
- Language check on real audio: Arslan's 3 English notes P(en) 0.82–0.94 (caught); 0/80 Luganda clips switched.
- **W1** docs (`26553d6`): evidence.md (at-a-glance table, archived Swahili sections), models.md rewritten, READMEs.

## Tue 2026-10-20 (early hours): Next.js demo UI
**Decided (Arslan):** update and polish the Next.js app now and **demo it on Thursday**; the plain-HTML screens in
`app/static/` stay as the fallback. Same look, polished.

**Built** (`1656944`): `app/web/` rewritten against the Luganda backend: server-driven call flow with Luganda prompt
audio, clip buttons from `clips.json`, language / phone-type / 8 kHz switches, tappable picture links; officer
badges (priority, severity, language), "How bad", escalation copy/print/voice note, correct + label, stacked reply,
Dataset tab + export; `next.config.ts` proxies `/api`, `/data/demo_audio`, `/i`.
**Tested:** Playwright against the real Luganda model, full journey twice on a reset DB, 0 browser errors.

**Found (open, need Arslan's decision):**
1. **Stacked reply can clear coffee-wilt follow-ups** (old backend behaviour, `pipeline.send_stack`): sending a stacked
   reply marks the reports `answered`, so the high-priority follow-up disappears from "Needs you". Safety rule says
   coffee wilt always keeps a high-priority officer report. Proposed fix: exclude `priority=high` reports from stacks.
2. **English fail-safe wording differs:** backend sends "No checked answer yet. The officer will call you.";
   `CLAUDE.md` says "… The extension officer will call you." Pick one; then align `pipeline.py`, tests, UIs.
3. `npm run lint` in `web/`: 17 React-compiler style errors (15 already in the hackathon version). Build unaffected.

## Tue 2026-10-20 (evening): Visual Aid, on branch `feature/visual-aid`
**Requested (co-founders):** after an approved answer SMS, send a picture guide; in the demo it shows on the farmer's
phone, to investors the real channel is "WhatsApp or similar". Screen label "Visual Aid". Separate branch.

**Analysis shared:** only phones that show pictures can get it (GSMA 2025: ~22% active mobile internet users in
Uganda); WhatsApp charges per message (incl. utility since 1 Oct 2026), needs opt-in + templates, and dropped KaiOS
keypad phones in Feb 2025. Voice + SMS stay the core channel.

**Assets:** 5 team-provided pictures (`app/data/visual_aids/`, `manifest.json` with status + issues per picture).
**Decisions (Arslan):** leaf rust picture kept as provided incl. fungicide + dose (recorded exception to the
no-pesticide rule); coffee wilt no picture, standard reply now ends "The extension officer will get in touch as soon as
possible"; stem borers + picture sources left as they are; SMS link removed.

**Built** (`app/app/visual_aid.py`, schema 9 `sms.channel/media`, `/api/visual-aids`, Next.js phone notification +
inbox card + in-phone viewer, officer "Visual Aid sent" + library status, same in the fallback screens,
`scripts/make_visual_aids.py`, `tests/test_visual_aid.py`). **Tested:** pytest 43, scripts 4, smoke 43; Playwright twice
on Next.js and twice on the fallback: smart phone gets SMS then Visual Aid, basic phone text only, fail-safe none, officer
sees it; earlier journeys unchanged; 0 browser errors.
