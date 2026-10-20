# Kahawa Luganda MVP: progress report

As of **Tuesday 2026-10-20, 03:00** (end of day), branch `feature/luganda-mvp`. Demo: **Thursday 2026-10-22**. Code freeze: Wednesday 12:00.
Detailed checklist: `docs/PLAN.md`. Rules: `CLAUDE.md`. Numbers and caveats: `app/docs/evidence.md`.
How to run: `app/README.md`. Day-by-day log of what was built and decided: `docs/DEVLOG.md`.

**In one line:** everything for the demo is built and tested: the simulated Luganda/English call, speech-to-text with a
language check, problem matching, answers and safety rules, severity and escalation, dataset, picture page, Luganda
prompt audio and six measured demo clips, and the Next.js demo UI (http://localhost:3000/demo; plain-HTML fallback on
:8000). Left: two small decisions (below), final checks, freeze, native-speaker review, rehearsals, video, slides.

## Visual Aid (branch `feature/visual-aid`, built 2026-10-20 evening)
Co-founders' request: after an approved answer SMS, phones that show pictures get the problem's picture guide
("Visual Aid"). Built and tested on its own branch (Next.js + fallback, full journey twice each, pytest 43, smoke 43).
Sent today: twig borer, berry borer, leaf rust (exception: shows a fungicide + dose, by decision). Red blister waits for
its answer's approval; stem borers blocked; coffee wilt has no picture (its SMS now says the officer will get in touch as
soon as possible). The SMS no longer carries a link. **Merge into `feature/luganda-mvp` only if Arslan decides to and it
runs twice on the demo laptop by Wednesday 11:00.** Plan + decisions: `docs/PLAN-visual-aid.md`.

## Start here tomorrow (Wednesday, freeze 12:00)

1. **Decide** the two open points below (5 min) and whether to merge the Visual Aid branch; Claude makes the changes + tests.
2. On the demo laptop (from `app/`): `git pull`, restart the backend, `cd web && npm ci && npm run build && npm start`.
3. W2 checks: `pytest tests`, the 4 `scripts/test_*.py`, `B=http://localhost:8000 scripts/smoke.sh`,
   `scripts/no_egress_check.sh` (must print "NO EGRESS: 0"), `scripts/check_demo_lg.py` (must exit 0).
4. Native Luganda speaker, 30 min (fail-safe sentence, prompts by ear, 6 answers, top 20 words). Fix what they flag.
5. 12:00 freeze, tag `demo-2026-10-22`. Afternoon: two rehearsals with Wi-Fi off (one on :8000 fallback), backup video, slides.

## Open decisions (Arslan)

| # | Issue | Proposal |
|---|---|---|
| 1 | **Stacked reply can clear coffee-wilt follow-ups**: `pipeline.send_stack` marks the reports `answered`, so the high-priority report leaves "Needs you" (old behaviour, both UIs). Breaks the rule "coffee wilt always keeps a high-priority officer report". | Exclude `priority=high` reports from stacks (they stay with the officer); add a pytest case. ~15 min. |
| 2 | **English fail-safe wording**: backend sends "No checked answer yet. The officer will call you."; `CLAUDE.md` says "… The extension officer will call you." | Pick one, then align `pipeline.py`, `test_failsafe.py`, smoke, both UIs (GSM-7 length is fine either way). ~10 min. |

## Done

| Step | What it gives us | How we know it works |
|---|---|---|
| Plan + rules | `CLAUDE.md` for the Luganda MVP (offline, safety, data honesty); `docs/PLAN.md` | — |
| S1 Language-neutral fields | `text_local` / `reply_local` + `lang` everywhere; `.env` loading; DB rebuilds itself on schema change | smoke |
| S2 Simulated phone call | consent → language (1 Luganda / 2 English) → phone type → voice note → [confirm] → trees → since → SMS. Audio kept per call after consent | browser walk-throughs |
| M1 Public Luganda speech | FLEURS + WAXAL + SALT test clips, 8 kHz copies; 396 clips, 1.9 h, 140 speakers in the Dataset tab | ran on the laptop |
| M2 Speech model | `allandclive/whisper-small-luganda` (Apache-2.0, 242 MiB); beat the WAXAL model on all 3 sources | WAXAL WER 25.2% (16 kHz) / 47.1% (8 kHz) |
| M3 Speech-to-text by call language | model from the key pressed; Luganda confidence gate −0.5; phone-line option; missing model → fail-safe | API + browser tests; public Luganda clips transcribed close to the reference |
| M4 Pests, word lists, answers | 6 problems (NARO 2024 survey), Luganda + English word lists, 6 advice + 3 warning SMS, coffee wilt always high priority | frozen eval set (typed): 93% correct, **0/22 confident-wrong** |
| T1 Severity + escalation | low/medium/high from keypad + warning words; escalation report (copy/print/voice note) | pytest |
| T2 Dataset | one row per clip (source, licence, consent, model, transcripts, speaker hash, split); correct + label; Dataset tab; export zip | pytest + browser |
| T3 Picture page | `/i/<code>` 3 steps from approved advice; link in SMS for phones that open links | pytest; all SMS ≤ 2 segments |
| Language check (2026-10-19) | English speech after pressing Luganda (and vice versa) goes to the right model; officer sees the switch; key says "English" | English notes P(en) 0.82–0.94 caught; 0/80 Luganda clips switched |
| T4 Demo content (2026-10-20) | Sunbird TTS: 10 Luganda prompts (played by the phone) + 20 SYNTHETIC voice notes from the frozen eval set; `check_demo_lg.py` picks 6 clip buttons; clips saved as `source=synthetic` | 20 clips × 2 runs: clean **answer 3, confirm 4, fail-safe 13, wrong 0**; 8 kHz answer 2, confirm 1, fail-safe 17, **wrong 0** |
| Next.js UI (2026-10-20) | `app/web/` brought up to date: server-driven call flow with Luganda prompt audio, clip buttons, language/phone-type/8 kHz switches, tappable picture links; officer severity/priority/language badges, escalation copy/print/audio, correct + label, stacked reply, Dataset tab + export. Same look, polished. Demo UI = http://localhost:3000/demo; `static/` stays as fallback | Playwright, real Luganda ASR, full journey twice on a reset DB: D2 answer, D1 confirm → wilt high priority, D6 fail-safe, English typed, 8 kHz clip, officer label/escalation/warning/approve/export; 0 browser errors |
| Docs (W1, 2026-10-20) | `evidence.md`, `models.md`, READMEs, `.env.example` updated | — |
| Tests | `test_extract`, `test_failsafe`, `test_patterns`, `test_gsm7`, pytest, `smoke.sh` | **37/37 pytest, 43/43 smoke, 4/4 scripts** |

## Demo clips (presenter buttons)

| Button | Clip | What happens |
|---|---|---|
| D1 Coffee wilt | L18 | asks "Did you say …?" → 1 → interim advice + **high priority** report |
| D2 Twig borer | L05 | direct answer |
| D3 Berry borer | L11 | direct answer |
| D4 Leaf rust | L14 | asks to confirm → answer |
| D5 Near-match | L19 | asks to confirm |
| D6 Unclear | L15 | fail-safe → officer |

Play them as clean audio; at 8 kHz most go to the fail-safe. Results can differ slightly per machine: rerun
`check_demo_lg.py` on the demo laptop.

## Still to do

| When | Step | Who | Status |
|---|---|---|---|
| Wed morning | W0b: on the demo laptop `cd app/web && npm ci && npm run build`; rehearse on :3000 and once on the :8000 fallback | Arslan | not started |
| Wed morning | Open decisions 1 + 2 (above) → backend fix + tests | Arslan decides, Claude builds | open |
| Wed morning | W2: all tests + `no_egress_check.sh` ("NO EGRESS: 0") + `check_demo_lg.py` on the demo laptop | Claude + Arslan | not started |
| before freeze | **Native Luganda speaker, 30 min:** fail-safe sentence, prompts (listen to the audio), 6 answers, top 20 words | team | not started |
| Wed 12:00 | W3: **code freeze**, tag `demo-2026-10-22` | Arslan | — |
| Wed | W4: two rehearsals with Wi-Fi off · W5: backup video · W6: slides | team | not started |
| housekeeping | delete Claude's test tones `app/data/calls/Cefa38b9fa8.wav`, `app/data/calls/C24e2269ea0*.wav` | Arslan | open |

Deliberately not done before Thursday: English prompt audio (text only), Docker/Cloud Run for the Luganda model,
tuning the word lists on the eval sentences, `npm run lint` clean-up in `web/` (style rules only).

## Open questions

- Which pests and diseases does our target region actually see? (UCDA/NaCORI or a Ugandan agronomist.)
- Who is the Luganda speaker for the check?
- Donors or investors first? Decides the "who pays" slide.
- Sunbird TTS output: their docs state no terms. Ask before publishing the demo audio.

## Known limits to say out loud on Thursday

- Calls are **simulated** in the browser; real telephony (Africa's Talking) is the first funded milestone.
- **No real farmer audio yet.** Public speech is read text or picture descriptions; demo voices are SYNTHETIC (labelled).
- **Speech recognition is the bottleneck:** on synthetic voice notes only 7 of 12 answerable reports reach an answer or
  a confirm question (3 of 12 at phone quality); typed, 10 of 12. The system then asks or hands over to the officer:
  **no wrong answer in any test so far.** Fixing recall needs real calls, native transcription and fine-tuning.
- Word lists, answers and prompts are drafts pending native-speaker and agronomist review.
