# Kahawa Luganda MVP — build plan (demo Thursday 2026-10-22)

Rules live in `/CLAUDE.md`. This file is the order of work. Tick `[x]` as you go and commit the tick with the step.
Each step: **files** · **done when** (a check you can run). Times are estimates for one developer + Claude Code.

Legend: 👤 = Arslan does it by hand · 🤖 = Claude Code builds it.

**Scope decision (2026-10-18):** no paid telephony. The call is simulated in the browser phone with the same
flow a real IVR would have. Real telephony = first milestone after funding (see "After Thursday").

---

## Sunday 18 Oct (evening) — foundations

### S0 👤 Accounts (free, ~20 min)
- [ ] Hugging Face login on the build machine (`huggingface-cli login`); accept the gated terms for `Sunbird/salt`.
- [ ] Sunbird AI account + API token (build-time only: back-translation checks, Luganda prompt audio). Read its terms for TTS output use.
- [ ] Ask around today for a Luganda speaker (30 min on Tuesday to check the fail-safe sentence and the top lexicon terms).

### S1 🤖 Config + rename to language-neutral fields (~1.5 h)
- [x] `app/.env.example`: add `KAHAWA_ASR_LG`, `KAHAWA_ASR_EN`, `KAHAWA_DEFAULT_LANG=lg`, `MIN_AVG_LOGPROB`, `MAX_NO_SPEECH`.
- [x] `requirements.txt`: add `pytest`, `python-dotenv`.
- [x] Rename `text_sw/reply_sw/confirm_sw` → `*_local` and add `lang` in `db.py` (schema), `pipeline.py`, `main.py`,
  `static/officer.html`, `static/phone.html`, `scripts/*`. (`web/` was left alone until 2026-10-20, see W0.)
- [x] `farmers` table: add `lang`, `phone_type` (`smart`|`basic`|NULL).
- **Done when:** `RESET_DB=1` start works, `scripts/smoke.sh` exits 0, a typed report runs end to end on the phone page.

### S2 🤖 Call flow module + simulated IVR (~3 h)
- [x] New `app/app/callflow.py`: a small state machine `consent → lang → phone_type (first call only) → record →
  trees → since → done`, one prompt per step (`{step: {lg: text, en: text, audio: file}}` in `data/prompts.json`).
  No gateway code; a later Africa's Talking/Twilio adapter will only translate keypresses into these calls.
- [x] `calls` table row per call (state, keys pressed, consent_version, timestamps).
- [x] Routes: `POST /api/call/start`, `POST /api/call/key`, `GET /api/prompts/{lang}/{step}.wav`.
- [x] `static/phone.html`: keypad (1–9, #), prompt text + audio play per step, record button only in the `record`
  step, keep upload/typed fallbacks, SMS inbox unchanged. Consent "2" ends the call; nothing is stored but the refusal.
- [x] `/api/call/report` takes `call_id`; the audio is **saved** to `data/calls/<call_id>.<ext>` (sha256, duration,
  sample rate) instead of deleted.
- Also done: phone UI copy switched from Swahili to (draft) Luganda; English callers see/receive English only;
  `PRELOAD_ASR=0` and `KAHAWA_DB` env switches for dev/tests. Presenter sample sentences are still Swahili → replaced in M4.
- **Done when:** a full simulated call (both languages) walks every step, the audio file exists, and the `calls` row has
  all keys. Refusing consent leaves no audio.

---

## Monday 19 Oct — Luganda ASR + Luganda logic

### M1 🤖👤 External data in (~1.5 h; downloads run on the laptop: Hugging Face is blocked in Claude's sandboxes)
- [x] Build env: `scripts/setup_build.sh` → `app/.venv-build` (`requirements-build.txt`, CPU torch). Build-time only.
- [x] `scripts/import_external.py --source fleurs|waxal|salt|keywords|all --split test --n 150`: 16 kHz WAV **and** an
  8 kHz phone-line copy per clip, `data/external/manifest.jsonl` (`id, source, licence, split, speaker_id, gender,
  transcript, path, path_8k, duration_s`). Re-runs replace a source's lines. Tested offline on a fake FLEURS archive.
  Sources: FLEURS `lg_ug` (CC-BY-4.0), WAXAL `lug_asr` (CC-BY), SALT `multispeaker-lug` (CC-BY-SA, gated),
  Makerere agri keyword names (Zenodo 4347308). Common Voice skipped for now.
- [x] 👤 Run it: 150 FLEURS + 150 WAXAL (112 speakers) + 99 SALT test clips, Makerere keyword names (193)
- [x] Search transcripts for farming words; 20 clips in `data/external/demo_candidates.jsonl` (few are about coffee pests: public data has no farm calls).
- **Done when:** manifest has ≥ 100 clips each from FLEURS, WAXAL and SALT test splits, licences filled in.

### M2 🤖👤 ASR choice (~2 h)
- [x] `scripts/convert_asr.py`: both candidates → CTranslate2 int8 in `app/models/<name>-ct2/`, tokenizer + preprocessor
  saved locally (so faster-whisper never fetches at runtime), `kahawa_model.json` with source, licence, forced language
  token. Model cards: neither forces a language token; WAXAL card reports WER 21.6 / CER 5.5 on its own test set.
- [x] 👤 Run it: both converted, 241 MiB each, no forced language token
- [x] `scripts/eval_asr_lg.py`: WER, CER, RTF, % trusted, per model × source × clean/8 kHz. Test splits only; every
  model on every source (home-field caveat printed with the table). → `docs/eval/asr_lg.csv` + `docs/eval/asr_lg.md`.
- [x] 👤 Run it (`--n 30`)
- [x] Picked **allandclive/whisper-small-luganda** (WAXAL 16 kHz 25.2% vs 35.3% WER; 8 kHz 47.1% vs 52.8%). `.env` set; table + caveats in `app/docs/evidence.md`; Luganda confidence gate -0.5.
- **Done when:** one model is chosen and its numbers (clean vs 8 kHz) are written down.

### M3 🤖 ASR by language, new gate (~1 h) — done 2026-10-18
- [x] `asr.py`: `transcribe(path, lang)`; model per language from env (`KAHAWA_ASR_LG`, `KAHAWA_ASR_EN`); language comes
  from the call's key, so the Swahili detection gate is gone. Confidence gate kept, thresholds from env.
- [x] `phone_line` form field → an 8 kHz, 300–3400 Hz copy is transcribed (`app/audio.py`); both files kept
  (`calls.audio_8k_path`). Presenter panel has a "Phone-line quality" switch.
- [x] `asr_model` recorded on every result. Missing Luganda model → fail-safe with reason "Speech-to-text failed: speech
  model not installed". Officer screen shows the call language and model instead of "not clearly Swahili".
- [ ] 👤 Check on the laptop: an English voice note now transcribes; a Luganda one works once M2 has a model.

### M4 🤖 Problem list + lexicons + answers (~3 h) — done 2026-10-18
- [x] Problem list from evidence (NARO 2024 central-Uganda survey + UCDA Robusta handbook): coffee wilt (escalate_always),
  black coffee twig borer, red blister, leaf-eating caterpillars, coffee berry borer, leaf rust. Root mealybug dropped (no evidence found).
- [x] `data/eval_reports_lg.json`: 30 reports (20 lg, 10 en) written and frozen BEFORE the lexicons.
- [x] `data/lexicon_lg.json` (DRAFT, code-switching loanwords, Makerere keyword overlap) and `data/lexicon_en.json`;
  `extract.py` loads the lexicon by call language; `escalate_always` → report `priority=high`, stays with the officer
  even when the interim answer is sent (also after a "yes" confirmation).
- [x] `data/answers.json`: 6 advice (3 steps each, `steps_local`/`steps_en` for the infographic) + 3 warnings; cultural measures
  only, sources per answer; red blister + caterpillars left as **draft** (demo: officer approves live).
- [x] Synthetic farmers in fictional central-Uganda villages (Lukolo, Kizinga, Ntuuma, Mabanda, Kyetume), 10 Luganda seed
  reports → triage signals (twig borer/Kizinga, rust/Lukolo after one call).
- [x] `scripts/test_gsm7.py` (all SMS GSM-7, ≤ 2 segments), wired into `smoke.sh`.
- [x] Tests ported to the new data: `test_extract.py` (Luganda + English), `test_failsafe.py` (+ coffee-wilt escalation case),
  `test_patterns.py`, `smoke.sh` (43 checks). All green.
- [x] Officer screen: Luganda problem names, "High priority" badge. Phone presenter: Luganda/English sample sentences
  (Swahili clips removed; Luganda clips in T4).
- **Result:** extractor 93% problem accuracy, **0/22 confident-wrong**, 6/6 unclear → officer (`app/docs/evidence.md`; optimistic, same author).
- [ ] 👤 Luganda speaker: check fail-safe sentence, prompts, the 6 answers and the top lexicon terms (Tuesday, T4).

## Tuesday 20 Oct — decision, escalation, dataset, demo content

### T1 🤖 Decision + severity + escalation report (~2 h) — done 2026-10-19
- [x] `pipeline.severity()`: low / medium / high / unknown with plain reasons. High = coffee wilt, "trees are dying",
  or almost all trees; medium = many trees or started a month+ ago. Refined when the trees/since keys are pressed
  (`callflow` → `update_severity`). High severity → priority high + back to the officer (answer already sent).
- [x] `GET /api/reports/{id}/escalation` (JSON + markdown: village never name, what + evidence words, how bad + why,
  priority, why it needs a person, what was sent, transcript, model/confidence, audio link) + `GET /api/calls/{id}/audio`.
  Officer: severity badge, "How bad" field, Escalation report block (Copy / Print / play voice note).
- [x] `app/tests/test_decide.py` (pytest, 18 tests): the four decision doors, ASR error, English text, coffee-wilt
  escalation, severity table, full keypad call → high severity → officer, escalation has no names.
- [x] Fixed: officer screen showed the old Swahili fail-safe and an "SW" label.
- **Done when:** pytest green (18/18); smoke 43/43; escalation report renders for a fail-safe and a coffee-wilt report.

### T2 🤖 Dataset capture + Dataset tab (~3 h) — done 2026-10-19
- [x] `calls` = one dataset row per audio clip: source, lang, licence, consent_version, asr_model, machine transcript,
  corrected transcript, pseudonymous speaker hash, split (per speaker: train/dev/test 80/10/10), external id.
  Reports carry the officer label (problem, severity, phone/visit). `app/app/dataset.py`.
- [x] Public clips (`data/external/manifest.jsonl`) load automatically into fresh databases (`KAHAWA_IMPORT_EXTERNAL=0` to skip):
  396 clips, 1.9 h, 140 speakers, all test splits, reference transcripts from the dataset authors.
- [x] Routes: `PUT /api/calls/{id}/transcript`, `PUT /api/reports/{id}/label`, `GET /api/dataset/stats`,
  `GET /api/dataset/export?licence=&source=` (zip: `metadata.jsonl` + `audio/`, Hugging Face audiofolder).
- [x] Officer: "Dataset: correct and label" block on reports with audio; **Dataset tab** (clips, audio time, speakers,
  checked, labelled, split per source/language; export all / our calls / CC-BY only).
- [x] `app/tests/test_dataset.py` (5 tests): audio call → row (no farmer id), same speaker → same split, correct + label +
  export, refused call → no row, external import (no duplicates). Fixed on the way: dataset rows leaked `farmer_id`;
  SALT import could overwrite files when two speakers read the same sentence (3 of 99 clips affected; now one row per file).
- **Done when:** pytest 23/23, smoke 43/43; browser: recorded call → corrected + labelled → appears in tab and export.

### T3 🤖 Infographic page (~1 h) — done 2026-10-19
- [x] `GET /i/{code}` (`app/app/infographic.py`, codes cwd/bctb/blister/cat/cbb/rust): 3 numbered cards from the
  **approved** advice (`steps_local` / `steps_en`), Luganda first + English switch, inline SVG, no fonts/CDN, ~4 KB.
  Draft or unknown → 404. Note: the steps come from `answers.json`; editing an answer's SMS text in the library does not
  change its steps yet.
- [x] Phones that open links (`phone_type=smart`) get " Ebifaananyi: <base>/i/<code>" at the end of answer SMS (never on
  the fail-safe); base from `KAHAWA_LINK_BASE` (default http://localhost:8000). Links are tappable in the phone inbox.
- [x] `test_gsm7.py` checks every answer + link still fits 2 SMS segments (longest: 295 of 306); `tests/test_infographic.py` (4).
- **Done when:** pytest 27/27, smoke 43/43; page checked at phone width in Luganda and English.

### T4 👤🤖 Demo content (~2 h) — code done 2026-10-20; audio needs a run on the laptop (internet + Sunbird token)
- [x] 🤖 `scripts/make_lg_audio.py` (build-time, Sunbird TTS `POST /tasks/audio/speech`, voices `salt_lug_0001` +
  `waxal_lug_0002..8`): Luganda prompts → `data/prompts/lg/*.wav` (played by the phone; the confirm question stays
  text-only) and the 20 Luganda sentences of the frozen eval set → `data/demo_audio/lg/SYNTHETIC_LG_L*.wav`. Gitignored,
  README per folder marks every file SYNTHETIC. Sunbird's docs state no terms for TTS output: check before public use.
  English prompts: text on screen only (cut).
- [x] 🤖 Demo roles `data/demo_scripts_lg.json`: D1 wilt, D2 twig borer, D3 berry borer, D4 leaf rust, D5 near-match,
  D6 fail-safe, each with candidate sentences from the frozen eval set (not written from the lexicon).
  `scripts/check_demo_lg.py` runs every clip through the real app offline (temp DB), 2 runs × clean + 8 kHz, picks the
  first candidate per role that gives the expected outcome every run → `data/demo_audio/lg/clips.json`; full table
  (all 20 clips, not only the picks) → `docs/eval/demo_lg.md`.
- [x] 🤖 Presenter clip buttons read `clips.json` (role, expected outcome, 8 kHz outcome if different); clips are sent
  with `source=synthetic` (call + dataset row + report flagged synthetic, own licence line, one shared "synthetic"
  speaker) and always press 1 = Luganda. New pytest case (37 total).
- [x] Seed reports already give one triage signal (twig borer, Kizinga, this ISO week; smoke checks it).
- [x] 👤 Audio generated on the laptop 2026-10-20 (10 prompts, 20 clips). `check_demo_lg.py` (2 runs, identical):
  **clean: direct answer 3/20, asks to confirm (right problem) 4, fail-safe 13, WRONG 0; 8 kHz: answer 2, confirm 1,
  fail-safe 17, WRONG 0** (`docs/eval/demo_lg.md`). TTS → ASR misses key phrases (e.g. "obuwunga obwa kacungwa" →
  "obungu obwakakyungwa"), so the system asks or hands over instead of guessing. Not fixed by tuning the lexicon on
  these sentences (frozen eval set). Demo roles accept "asks to confirm, right problem" (D1 wilt → L18, D4 rust → L14);
  picks: D1 L18, D2 L05, D3 L11, D4 L14, D5 L19, D6 L15. Play clips as clean audio; 8 kHz differs between machines.
- [ ] 👤 W2: rerun `check_demo_lg.py` on the demo laptop itself (results can differ slightly between machines); listen to the prompts.
- [ ] 👤 30 min with the Luganda speaker: fail-safe sentence, prompts, top 20 lexicon terms. Fix what they flag.
- **Done when:** all 6 demo reports give the expected outcome twice in a row.

---

## Wednesday 21 Oct — freeze 12:00
- [x] W0 🤖 (added 2026-10-20, Arslan's request) Next.js UI `app/web/` up to date with the Luganda backend and polished;
  it is now the demo UI (http://localhost:3000/demo), `static/` stays as the fallback. Full journey run twice in the browser.
- [ ] W0b 👤 On the demo laptop: `cd app/web && npm ci && npm run build`, then rehearse on :3000 (and once on the :8000 fallback).
- [x] W1 🤖 Update `app/docs/models.md` (models, sizes, licences, what the data does not cover) and `evidence.md`
  (ASR lg table, extractor lg/en, dataset counts by source). Done 2026-10-20 (+ demo-clip and language-check results,
  READMEs, `.env.example`, `docs/PROGRESS.md`).
- [ ] W2 🤖 Green: `scripts/smoke.sh`, `pytest app/tests`, `scripts/test_gsm7.py`, `scripts/no_egress_check.sh` ("NO EGRESS").
- [ ] W3 👤 **Code freeze 12:00.** Tag `demo-2026-10-22`.
- [ ] W4 👤 Two full rehearsals on the demo laptop with Wi-Fi OFF; phone on a second screen or a smartphone on the hotspot.
- [ ] W5 👤 Record the backup video of the full journey.
- [ ] W6 👤 Slides: problem → live demo → dataset slide (counts by source, honest labels) → limits as the plan
  (simulated calls, no real farmer audio yet, drafts pending review, ASR error on phone-line audio) → what the money buys
  (telephony line, pilot cooperative, N calls, native transcribers, agronomist sign-off) → who pays.

## Thursday 22 Oct
- [ ] Demo on http://localhost:3000/demo. Order: 1) Luganda report → SMS 2) English live report → SMS + infographic link 3) unclear report →
  fail-safe + escalation report 4) officer corrects the transcript + labels it 5) Dataset tab + export.
- [ ] If anything breaks on stage: typed-report fallback on the same phone page, then http://localhost:8000/demo.html, then the video.

---

## After Thursday (first funded milestones)
1. Real telephony: Africa's Talking voice (Uganda numbers, toll-free/missed-call callback) behind `callflow.py`.
2. Pilot with one cooperative: real calls, officer labels, native transcription.
3. Fine-tune the Luganda ASR on collected calls (from ~10 h corrected audio).
4. Agronomist + native review of lexicon and answers; then a small offline box (Pi/mini-PC) with sync.

## Open questions (answer before Tuesday)
- [ ] Which coffee pests/diseases does the target region actually see? (UCDA/NaCORI or a Ugandan agronomist)
- [ ] Who is the Luganda speaker for the Tuesday check?
- [ ] Donors or investors first? Decides the "who pays" slide.
