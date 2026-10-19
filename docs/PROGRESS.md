# Kahawa Luganda MVP: progress report

As of **Monday 2026-10-19, 17:15**, branch `feature/luganda-mvp`. Demo: **Thursday 2026-10-22**. Code freeze: Wednesday 12:00.
Detailed checklist: `docs/PLAN.md`. Rules: `CLAUDE.md`. Numbers and caveats: `app/docs/evidence.md`.

**In one line:** the Luganda call, speech-to-text, problem matching, answers and safety rules are built and tested.
Severity, escalation report, dataset tab and picture page are built too. Still to build: the demo content (T4).
Still to check: a real Luganda voice note on the laptop, and a native speaker review of all Luganda text.

## Done

| Step | What it gives us | How we know it works |
|---|---|---|
| Plan + rules | `CLAUDE.md` rewritten for the Luganda MVP (offline, safety, data honesty); `docs/PLAN.md` | — |
| S1 Language-neutral fields | `text_local` / `reply_local` + `lang` on farmers, reports, answers, SMS; `.env` loading; DB rebuilds itself when the schema changes | smoke test green |
| S2 Simulated phone call | `app/callflow.py` + `data/prompts.json`: consent → language (1 Luganda / 2 English) → phone type → voice note → trees affected → since when → SMS. Keypad phone in `static/phone.html`. Audio kept per call after consent (`data/calls/`, gitignored) | browser walk-through: refusal stores nothing, Luganda and English calls, wrong key repeats the question |
| M1 Public Luganda speech | `scripts/import_external.py`: 150 FLEURS + 150 WAXAL (112 speakers) + 99 SALT test clips, each with an 8 kHz phone-line copy; Makerere agri keyword list (193 words) | ran on the laptop |
| M2 Speech model choice | **`allandclive/whisper-small-luganda`** (Apache-2.0, 241 MiB int8). Beat the WAXAL model on all 3 sources, also on WAXAL itself | `scripts/eval_asr_lg.py`: WAXAL 25.2% WER (16 kHz), 47.1% (8 kHz phone line); RTF 0.12–0.32 |
| M3 Speech-to-text by call language | Model picked from the key pressed; Swahili detection gate removed; Luganda confidence gate −0.5; phone-line switch; missing model → safe fail-safe | API + browser tests |
| M4 Pests, word lists, answers | 6 problems from NARO's 2024 central-Uganda survey (coffee wilt, twig borer, red blister, leaf caterpillars, berry borer, leaf rust). Luganda + English word lists, 6 advice + 3 warning SMS (cultural measures only, sources cited), 12 synthetic farmers in 5 fictional villages, 10 seed reports. Coffee wilt always goes to the officer as **high priority** | frozen eval set (30 reports): **93% correct problem, 0/22 confident-wrong, 6/6 unclear → officer** (optimistic: same author, typed text) |
| T1 Severity + escalation | Low/medium/high from the keypad answers + warning words; high → officer follow-up. Escalation report (copy/print, voice note) for the agronomist | 18 pytest cases incl. a full keypad call |
| T2 Dataset | One row per audio clip (licence, consent, model, machine + corrected transcript, pseudonymous speaker, per-speaker split); officer correct-and-label; Dataset tab; export zip (HF audiofolder) with licence filter. Public clips load automatically: 396 clips, 1.9 h, 140 speakers | 5 pytest cases; browser: record → correct → label → export |
| T3 Picture page | `/i/<code>`: 3 steps from the approved advice, offline, Luganda/English; link in SMS for phones that open links | 4 pytest cases; every SMS + link ≤ 2 segments |
| Tests | `test_extract`, `test_failsafe` (+ coffee-wilt escalation), `test_patterns`, `test_gsm7` (every SMS GSM-7, ≤ 2 segments), `smoke.sh` | **43/43 smoke checks + 27/27 pytest pass** |

## Not verified yet (do first)

- [ ] **Restart the app on the laptop.** The running database is still the old version (schema 3); it rebuilds on start.
- [ ] **One real Luganda voice note end to end** (call → 1 → speak; once more with "Phone-line quality" ticked). All laptop calls so far used the old Swahili setup.
- [ ] **Native Luganda speaker check (30 min):** fail-safe sentence, IVR prompts, the 6 answers, top word-list terms. Everything Luganda is written by Claude and unchecked.
- [ ] Housekeeping: delete Claude's test tones `app/data/calls/Cefa38b9fa8.wav` and `app/data/calls/C24e2269ea0*.wav`.

## Remaining build work

| When | Step | What | Status |
|---|---|---|---|
| Tue | T4 | Luganda prompt audio (Sunbird TTS or a speaker), 6 demo clips (4 clear, 1 near-match, 1 fail-safe), presenter clip buttons; Luganda speaker check | not started |
| Wed | W1–W2 | Update `models.md` + `evidence.md`; all tests + offline check (`no_egress_check.sh`) green | not started |
| Wed 12:00 | W3 | **Code freeze**, tag `demo-2026-10-22` | — |
| Wed | W4–W6 | Two rehearsals with Wi-Fi off, backup video, slides | not started |

## Open questions

- Which pests and diseases does our target region actually see? (UCDA/NaCORI or a Ugandan agronomist; our list is from published surveys.)
- Who is the Luganda speaker for the check?
- Donors or investors first? Decides the "who pays" slide.

## Known limits to say out loud on Thursday

- Calls are **simulated** in the browser; real telephony (Africa's Talking/Twilio) is the first funded milestone.
- **No real farmer audio yet.** Public speech is read speech or picture descriptions; demo voices will be labelled synthetic.
- Speech errors roughly double on phone-quality audio (25% → 47% WER on WAXAL). Safety does not depend on the transcript being right:
  auto-answers need exact problem words + an approved answer; anything else goes to the officer.
- Word lists, answers and prompts are drafts pending native-speaker and agronomist review.
