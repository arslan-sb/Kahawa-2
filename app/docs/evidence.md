# Evidence

Measured results, run on our laptop (Intel i5-1135G7, CPU only) with no network. Updated 2026-10-20.

## Luganda MVP at a glance (current)

| What | Result | Caveat | Section |
|---|---|---|---|
| Luganda speech-to-text (`allandclive/whisper-small-luganda`) | WAXAL WER **25.2%** (16 kHz), **47.1%** (8 kHz phone line); beat the WAXAL model on all 3 sources | 30 test clips per cell; phone line is simulated | [Luganda speech-to-text](#luganda-speech-to-text-2026-10-18-luganda-mvp) |
| Extractor on typed text (frozen eval set, 30 reports) | **93% correct problem, 0/22 confident-wrong**, 6/6 unclear → officer | same author wrote sentences and word lists; typed, no ASR | [Extractor](#luganda--english-extractor-2026-10-18) |
| Full pipeline on SYNTHETIC Luganda voice notes (20 clips, TTS → ASR → decide) | clean: **answer 3, asks to confirm 4, fail-safe 13, wrong 0**; 8 kHz: answer 2, confirm 1, fail-safe 17, **wrong 0** | TTS voices are cleaner than real calls; same author | [Demo clips](#luganda-voice-notes-end-to-end-synthetic-tts-2026-10-20) |
| Language check (English spoken after pressing Luganda) | 3/3 English notes caught (P(en) 0.82–0.94); **0/60 Luganda clips** and 0/20 demo clips wrongly switched | one English speaker; 30 Luganda clips per condition | [Language check](#language-check-2026-10-20) |
| Dataset | 396 public clips, 1.9 h, 140 speakers (test splits); every browser call saved after consent | no real farmer calls yet | `models.md` |

**Reading the whole page:** the sections from "ASR baseline: FLEURS sw_ke" to "Outbound connections" are the
**archived Swahili hackathon build** (kept for the record; the offline/no-egress findings still apply). The Luganda
MVP results start at "Luganda speech-to-text".

---

# Archived: Swahili hackathon build (2026-10-04 to 2026-10-12)

## ASR baseline: FLEURS sw_ke (read speech)

**Read-speech baseline, NOT farm-call accuracy.**

| Metric | Value |
|---|---|
| Clips | 20 (first 20 rows of FLEURS `sw_ke` test.tsv = 10 sentences, each read by 2 speakers) |
| Audio total | 289.6 s |
| Corpus WER | **76.8 %** |
| Corpus CER | **18.7 %** |
| Mean real-time factor | 0.41 (processing time / audio duration; model load not counted) |
| Processing total | 110.9 s |

- **Model + settings:** faster-whisper `small` (Systran/faster-whisper-small), int8, CPU, `language="sw"`, `beam_size=3`, `vad_filter=True`, `condition_on_previous_text=False`. This is the app's own code (`app/asr.py`, `asr.transcribe`), so the settings match what the app uses.
- **Normalisation:** lowercase, punctuation removed, whitespace collapsed. The same is applied to the reference (FLEURS normalised transcription) and the hypothesis. Numbers are not normalised ("6 5" vs "sita nuktatano" counts as an error).
- **Hardware:** Intel Core i5-1135G7 @ 2.40 GHz, 8 logical CPUs (`nproc`), CPU only, no GPU.
- **Offline:** run with `HF_HUB_OFFLINE=1` from the local Hugging Face cache and local FLEURS files. No Wi-Fi needed.
- **Per-clip results:** [`docs/eval/fleurs_sw_ke_test20.csv`](eval/fleurs_sw_ke_test20.csv)

**How to read it:** WER is high, but CER is much lower (18.7 %). Most errors are word boundaries and spelling (for example "wakarne" for "wa karne", "kutumi anjiya" for "kutumia njia"). The sounds are mostly recognised, but the words are often split or joined wrongly. For our extractor this means: exact whole-word matching on keywords will miss some cases. The fail-safe and officer review exist for this reason.

### Examples (reference / hypothesis)

| Clip | WER | Reference | ASR output |
|---|---|---|---|
| 1952 (better) | 0.60 | yeyote ambaye atakuwa akiendesha gari maeneo yaliyoinuka au vijia vya milimani anastahili kuzingatia uwezekano wa theluji barafu na baridi kali | yeyote ampaya atakua akiendesha gari mainewa yaliyo inuka awvjiya via milima anastahili kuzingatia wuzikano wa teloji barafu na baridikali |
| 1866 (typical) | 0.79 | kwanza waendeshaji wengi huvaa kiatu cha buti kilicho juu na laini chembamba kabisa soli | kwanza wende shaji wengi huwa kiyatu chabuti kili choju nalaini chenbamba kabisa soli |
| 1974 (bad) | 1.25 | vile vile wanaume wanahitajika kuvaa suruali zinazofunika magoti | wile wile wana ume wana itajika puvas urwale iz denazofinika magoti |

WER can be above 1.0 when the output has more (split) words than the reference.

### Reproduce

From the repo root:

```bash
HF_HUB_OFFLINE=1 .venv/bin/python scripts/eval_fleurs_sw.py --n 20
```

Expects `data/fleurs/data/sw_ke/test.tsv` and the extracted wavs in `data/fleurs/data/sw_ke/audio/test/`. Run takes about 2 minutes on the laptop above.

### What this does not show

- FLEURS is read speech: Wikipedia-style sentences read by Kenyan speakers in quiet rooms. Real calls are spontaneous speech.
- Real calls come over a phone line: 8 kHz codec audio, lower quality than the 16 kHz FLEURS recordings.
- Wind and background noise on the farm (animals, machines, other people) are not in this test.
- Farm vocabulary (coffee diseases, pests, local names for symptoms) is not in these sentences.
- Code-switching: farmers mix Swahili with their home language and English. Not tested.
- Older and female voices may be under-represented. We did not check the speaker mix of these 20 clips.
- Swahili is the national language. The farmer's home language (e.g. Kikuyu, Kimeru) has much less data, and Whisper small has no real support for it. We have no numbers for it.
- 20 clips (10 sentences) is a small sample. The numbers will move with a bigger sample.

## Extractor accuracy (synthetic reports)

**SYNTHETIC eval set**: 30 team-written Swahili reports (`data/eval_reports_sw.json`), labelled with crop, problem and location. They were written by a different agent that never saw the lexicon. Inputs:
- *typed*: the script text goes straight to the extractor.
- *tts_asr*: Meta MMS-TTS synthetic voice → Whisper small → extractor. A synthetic voice is cleaner than a real phone call, so treat this as optimistic.

| input / mode | problem acc | crop acc | location acc | problem found by lexicon | **confident wrong** | near-match wrong | unknown → officer |
|---|---|---|---|---|---|---|---|
| typed / rules | 0.667 | 1.000 | 1.000 | 17/27 | **0/17** | 0/2 | 3/3 |
| typed / rules + Qwen | 0.667 | 0.967 | 1.000 | 17/27 | **0/17** | 0/2 | 3/3 |
| synthetic voice / rules | 0.567 | 0.500 | 0.833 | 14/27 | **0/14** | 0/10 | 3/3 |
| synthetic voice / rules + Qwen | 0.533 | 0.700 | 0.833 | 14/27 | **0/14** | 0/10 | 3/3 |

How to read it:
- **Confident wrong** = the lexicon found evidence words but picked the wrong problem. These are the only cases that could auto-send a wrong answer to a farmer. Result: 0 in every run.
- **Recall is the weak side.** On typed text the lexicon misses 10 of 27 problems; on synthetic voice it misses 13. Every miss goes to the fail-safe ("Hakuna jibu lililothibitishwa bado. Afisa atakupigia.") and the officer queue. A miss costs officer time, never a wrong answer.
- **Qwen2.5-1.5B adds no problem accuracy.** It helps crop on noisy transcripts (0.50 → 0.70) but makes problem accuracy slightly worse. By design its guesses never auto-answer, so it is a convenience, not a safety risk.
- Near-matches (letters-only fuzzy, score ≥ 88, must be the single nearest alias) handle Whisper's word splitting ("inakutu ye kahawa" → *kutu ya kahawa*, score 92). Only a score ≥ 90 may auto-answer; 88–89 goes to the officer.

**Honest caveats**
- The lexicon was widened once after we saw the first *aggregate* recall (6/27). The team member doing that never opened the eval items, but the eval set is no longer perfectly untouched. A fresh held-out set is the next step.
- 30 items, all synthetic, written by non-native speakers. Real farmer phrasing, dialect and code-switching will differ.
- Seed reports (`data/seed_reports.json`, 10 items) are demo data, not part of this eval.

Reproduce (about 3.5 min on CPU, offline): `HF_HUB_OFFLINE=1 .venv/bin/python scripts/eval_extractor.py` → `docs/eval/extractor_results.json` (per-item predictions).

## End-to-end pipeline check

`scripts/smoke.sh` (server running) resets the DB and checks the full journey through the API:
1. A typed rust report gets the officer-approved answer.
2. A vague report gets the fail-safe.
3. The triage signal appears (3 × rust, Ondera Juu, same week).
4. The officer warning reaches 5 farms.
5. Noor's SMS inbox shows all three messages.

The 5 synthetic voice clips (D1–D5) through the real audio path:

| Clip | Meant | Result |
|---|---|---|
| D1 | rust | near-match 92 → approved answer |
| D2 | berry borer | near-match 92 → approved answer |
| D3 | drought | ASR garbled "ukame" → fail-safe |
| D4 | vague | fail-safe |
| D5 | rust | exact words → approved answer |

## Language gate: is the call clearly Swahili?

Before extraction, Whisper's language detection runs on the audio. Only if the top language is Swahili **and** P(sw) ≥ **0.7** does the Swahili lexicon run. Otherwise extraction is skipped, the farmer gets the fail-safe message, and the officer sees *"other language: English"* or *"language unclear (Swahili p=0.50)"*. Typed input skips this check.

Measured with `scripts/eval_language.py` (offline, Whisper small int8). Clips: FLEURS test, 20 each; Dholuo (`luo_ke`) is a Kenyan home language Whisper does not support.

| threshold P(sw) ≥ | real Swahili rejected | synthetic Swahili rejected | Dholuo accepted | English accepted |
|---|---|---|---|---|
| 0.5 | 1/20 | 1/35 | 11/20 | 0/20 |
| 0.6 | 1/20 | 3/35 | 11/20 | 0/20 |
| **0.7 (used)** | **3/20** | **6/35** | **6/20** | **0/20** |
| 0.8 | 5/20 | 8/35 | 3/20 | 0/20 |
| 0.9 | 9/20 | 19/35 | 0/20 | 0/20 |

What this shows, honestly:
- **English is trivially separated** (P(sw) = 0.00 on every clip).
- **Whisper small cannot reliably tell Dholuo from Swahili.** It labels 14/20 Luo clips as Swahili. This is the "less-supported language" problem from the brief, made concrete: a home-language speaker can be mistaken for a Swahili speaker.
- **Why 0.7 is acceptable:** both errors end safely. A rejected Swahili call goes to the officer (cost: officer time). An accepted Luo call runs the Swahili lexicon, which finds no evidence words → fail-safe. No wrong answer is sent either way; the confirmation step guards the rare near-match.
- **Next step:** a small language-ID model trained on Kenyan home languages (e.g. Common Voice / Meta MMS-LID), so the officer knows which language to call back in.
- The extractor numbers above were measured before this gate existed (Swahili forced for every clip).

## Re-test after merging the team branches (2026-10-04)

Merged: Arslan's UI rebuild (`static/` phone, officer and demo view; optional Next.js app in `web/`, with the language gate ported) and the safe parts of PR #2 (`/api/clusters`, `/api/registry`, 2 SYNTHETIC antestia seeds). PR #2's bulk *broadcast* endpoint was **held back**. In a test it sent an approved answer to a farmer who had pressed 2 ("no"), and to a report where the problem was only a Qwen guess. It also approved draft answers as a side effect. It returned as the officer-selected **Stacked reply** (below).

Re-run on merged master, offline models, CPU:

| Check | Result |
|---|---|
| `scripts/smoke.sh` (approved answer, fail-safe, near-match yes/no, triage signal, warning, SMS inbox) | pass |
| D1 rust (near-match 92) | asks "Je, ulisema …?" → pass |
| D2 berry borer (near-match 92) | asks "Je, ulisema …?" → pass |
| D3 drought (ASR garbled) | fail-safe → pass |
| D4 vague (Swahili p=0.50) | "language unclear" + fail-safe → pass |
| D5 rust (exact words) | approved answer → pass |
| `/api/clusters`, `/api/registry` | ranked by farms; no names or phone numbers → pass |
| `web/` (Next.js) | `npm run build` passes; no external URLs, CDNs or Google Fonts in source or build (checked with a blocked proxy + connection monitoring; a true network namespace was not available) |

## Stacked reply (safe group answer)

Idea and first version: **Minkho-cc** (PR #2, "answer once, reach everyone"). Rebuilt with the safety rules our tests showed were missing.

- The officer opens *Signals → Stacked reply*, sees open reports grouped by problem, and **ticks the reports** to answer (`POST /api/stacks/send {answer_id, report_ids}`).
- **Only already-approved advice answers.** Drafts are refused (400) and nothing is approved as a side effect.
- **Eligible and pre-ticked:** exact evidence words, or a near-match the farmer confirmed with "1 – Ndiyo".
- **Excluded, with the reason shown:** farmer said "no", farmer has not confirmed yet, near-match not confirmed (including scores < 90), Qwen guess only, language unclear, already answered.
- Eligibility is **re-checked on the server** for every report id, so a modified request can't bypass it.
- Confirm dialog *"Send ans_x to N farmers?"*. **One SMS per farmer.** Each report is logged *"answered via stack (answer, officer-selected)"*.

Tested (`scripts/smoke.sh` section 6 + unit checks of every exclusion): the draft answer is refused, 3 farmers get the antestia answer, and the report where the farmer pressed 2 is skipped with "farmer said NO to this problem".

Effort, by click count: answering N open reports one by one = 4 clicks each (open → choose → send → confirm). A stack = about 3 clicks + 1 per untick. For the 3 antestia reports: 12 → 3. A stopwatch comparison with the team is still to do.

## Outbound connections: found and fixed (2026-10-12)

**Finding.** The backend was not fully offline. onnxruntime ≥ 1.29 (used by faster-whisper's Silero VAD) contains Microsoft OneDS telemetry. About 9 s after the first VAD use, a native background thread resolved `mobile.events.data.microsoft.com` and opened TLS to an Azure IP on port 443, uploading ~2.3 KB. Python's audit hooks cannot see it; `strace -k` shows the calls coming from `onnxruntime_pybind11_state.so`. The old private repo (3xpp/field-voice) does the same, so the hackathon submission was affected too. onnxruntime ≤ 1.28.0 does not contain the collector. Full data: [`eval/egress_before.md`](eval/egress_before.md).

**Fix.** Two layers:
- `app/offline.py`, imported first by `main.py` and `asr.py`, forces `ORT_DISABLE_TELEMETRY=1` (+ `HF_HUB_DISABLE_TELEMETRY=1`). The env var alone cut connections to 0 on the telemetry versions. `onnxruntime.disable_telemetry_events()` alone did not (2 → 1).
- `requirements.txt` pins `onnxruntime<1.29`. The Dockerfile sets the same env vars.

**Before / after** (full journey: smoke + consent + D1–D5 + idle; every outside `connect()`, DNS lookup or addressed UDP send is counted, **failed attempts included**):

| Run | Outbound attempts | Destinations |
|---|---|---|
| Before, kahawa-platform `app/` (onnxruntime 1.31.0) | 1 TLS connect + 2 DNS queries | 20.184.175.4:443 (`mobile.events.data.microsoft.com`) |
| Before, old repo 3xpp/field-voice (onnxruntime 1.31.0) | 2 TLS connects + 4 DNS queries | 52.168.117.175:443 (same host) |
| Before, Docker image with onnxruntime 1.30.0, `--network none` | 34 (2 nscd + 32 DNS, all `ENETUNREACH`) | 192.168.1.1:53 |
| **After, native** (`./scripts/no_egress_check.sh`) | **0** | none (only 127.0.0.1:11434, Ollama) |
| **After, Docker** (`--docker`, `--network none`) | **0** | none |
| **After, compose cooperative-laptop mode** | backend cannot reach `1.1.1.1:443` (`ENETUNREACH`) or resolve names | internal network, no default route |

**Guarantees now in the repo**
- `scripts/no_egress_check.sh`: runs the full journey under `strace` and **fails on any outbound attempt**, successful or failed. Its built-in self-test proves the detector counts a TEST-NET connect, a DNS lookup and an unconnected UDP send, and ignores localhost.
- `compose.offline.yml`: the official cooperative-laptop mode. Backend and Qwen (Ollama) sit on an `internal` Docker network with no route out; only a socat proxy publishes the UI on 127.0.0.1:8000.
- `scripts/smoke.sh` now **asserts** 39 results (decisions, exact SMS texts, triage count, stacked-reply eligibility) and exits non-zero on any mismatch. Previously it only printed.

**Also fixed:** the triage signal depended on the weekday. Seeds were dated "N days ago", so on Mondays the rust seeds fell into the previous ISO week and no signal appeared. Seeds are now dated inside the current ISO week (`db._seed_time`), and smoke expects the signal every day. Tested for all 7 weekdays.

**Still to do by hand:** run `scripts/offline_check.sh` with Wi-Fi actually off on the cooperative laptop.

---

# Luganda MVP (2026-10-18 onwards)

## Luganda speech-to-text (2026-10-18, Luganda MVP)

**Chosen: `allandclive/whisper-small-luganda`** (Apache-2.0), CTranslate2 int8, 241 MiB, `app/models/whisper-small-luganda-ct2`.
Script: `scripts/eval_asr_lg.py --n 30` (30 test clips per source, 90 per row-group). Laptop CPU.

| Model | Audio | Source | Clips | WER | CER | RTF | Trusted (asr_ok) |
|---|---|---|---|---|---|---|---|
| whisper-small-luganda-ct2 | 8 kHz phone line | fleurs | 30 | 45.3% | 12.6% | 0.12 | 100% |
| whisper-small-luganda-ct2 | 8 kHz phone line | salt | 30 | 18.3% | 4.3% | 0.32 | 100% |
| whisper-small-luganda-ct2 | 8 kHz phone line | waxal | 30 | 47.1% | 22.7% | 0.22 | 97% |
| whisper-small-luganda-ct2 | 16 kHz | fleurs | 30 | 41.5% | 9.4% | 0.12 | 100% |
| whisper-small-luganda-ct2 | 16 kHz | salt | 30 | 7.8% | 1.4% | 0.32 | 100% |
| whisper-small-luganda-ct2 | 16 kHz | waxal | 30 | 25.2% | 8.2% | 0.14 | 97% |
| whisper-small-waxal-lug-ct2 | 8 kHz phone line | fleurs | 30 | 70.6% | 22.8% | 0.12 | 100% |
| whisper-small-waxal-lug-ct2 | 8 kHz phone line | salt | 30 | 62.4% | 14.7% | 0.32 | 100% |
| whisper-small-waxal-lug-ct2 | 8 kHz phone line | waxal | 30 | 52.8% | 23.3% | 0.12 | 100% |
| whisper-small-waxal-lug-ct2 | 16 kHz | fleurs | 30 | 59.6% | 17.5% | 0.12 | 100% |
| whisper-small-waxal-lug-ct2 | 16 kHz | salt | 30 | 54.1% | 9.5% | 0.32 | 100% |
| whisper-small-waxal-lug-ct2 | 16 kHz | waxal | 30 | 35.3% | 10.5% | 0.11 | 100% |

**How to read it**
- The chosen model is better on all three sources, including WAXAL, the other model's home corpus (25.2% vs 35.3% WER on 16 kHz).
  WAXAL (spontaneous picture descriptions, 112 speakers in our clips) is the fairest test of the three.
- Home-field caveat: allandclive was trained on FLEURS + Common Voice train splits; its SALT result (7.8%) may also be
  helped by overlap we cannot check (the card does not list its full training data). Treat SALT as optimistic.
- Phone line hurts: on WAXAL, 25% → 47% WER at 8 kHz (band-pass simulation, no codec). Real calls will be worse.
  This is the main ASR risk for a phone service and a reason to collect real call audio in the pilot.
- 30 clips per cell: differences under ~10 points are within noise.
- Speed: real-time factor 0.12–0.32 (a 30 s voice note takes 4–10 s).
- Confidence gate: at the old threshold (-1.0) ~100% of clips are "trusted" even at 47% WER, so the gate barely filters.
  Luganda now uses `MIN_AVG_LOGPROB_LG=-0.5`: on 8 kHz it sets aside 5/90 clips with mean clip-WER 0.69 (kept: 0.36).
  Safety does not rest on this gate: auto-answers still need lexicon evidence words + an approved answer, and
  near-matches ask the farmer first.
- Not tested: real farmer calls, background noise, code-switching with English, real GSM/AMR codec audio.

## Luganda + English extractor (2026-10-18)

`scripts/eval_extractor.py --set lg --no-llm` on `data/eval_reports_lg.json`: 30 SYNTHETIC reports (20 Luganda, 10 English),
written and frozen **before** the lexicons. Typed text only (no Luganda eval audio yet).

| n | problem accuracy | location accuracy | problem found by lexicon | confident-wrong | near-match wrong | unclear → officer |
|---|---|---|---|---|---|---|
| 30 | 93.3% | 100% | 22/24 | **0/22** | 0/2 | 6/6 |

- Both misses are safe (→ officer): Luganda phrases with a word inside the expected phrase
  ("Omuti gw'emmwanyi gwonna gukaze", "Amatabi g'emmwanyi gakala"). Not fixed on purpose: the eval set is not used for tuning.
- **Optimistic**: the same author (Claude, no native speaker) wrote the eval sentences and the lexicon, and the text is
  typed, not transcribed. With ASR errors (WAXAL 25% WER clean, 47% at 8 kHz) recall will drop; the fail-safe catches it.
- Needed next: a Luganda speaker writes 20 new reports the lexicon has never seen; real farmer calls in the pilot.

## Luganda voice notes end to end, SYNTHETIC TTS (2026-10-20)

`scripts/make_lg_audio.py` (Sunbird TTS, 8 voices) turned the 20 Luganda sentences of the frozen eval set into speech;
`scripts/check_demo_lg.py` sent each one through a full simulated call of the real app (keypad → voice note with
`source=synthetic` → offline ASR → word list → decide), 2 runs × clean 16 kHz + 8 kHz phone-line copy.
Both runs gave identical results. Full table with transcripts: [`eval/demo_lg.md`](eval/demo_lg.md) (raw: `eval/demo_lg.json`).

| Audio | Direct answer (right problem) | Asks "Did you say …?" (right problem) | Fail-safe → officer | Wrong problem |
|---|---|---|---|---|
| clean 16 kHz | 3 | 4 | 13 | **0** |
| 8 kHz phone line | 2 | 1 | 17 | **0** |

Of the 13 clean fail-safes, 8 are correct by design (4 red blister / caterpillar reports, which have no approved answer
yet, and 4 reports with no known problem) and 5 are misses that went safely to the officer (L02, L03, L04, L06, L13).

**How to read it**
- **Safety held:** no clip produced an answer or a confirm question for the wrong problem, even at 8 kHz.
- **Recall is low:** 12 of the 20 sentences describe a problem that has an approved answer. Typed, 10/12 reach an
  answer or a confirm question; spoken (clean), 7/12; at 8 kHz, 3/12. The ASR often mishears exactly the decisive words: "obuwunga obwa kacungwa" → "obungu obwakakyungwa" (L13),
  "gukala mpola mpola" → "okalankolampola" (L18), "Twig borer" → "Twigg olwe" (L06). A near-miss then becomes a confirm
  question (by design) or the fail-safe.
- **8 kHz is much worse**, as in the WER table: 17/20 fail-safes. Real calls would land here or below.
- **Not tuned:** the word lists were not changed after seeing these results (frozen eval set). Tuning on them would
  inflate the numbers. Better recall needs real calls, native-written reports and ASR fine-tuning.
- **Optimistic:** clean TTS voices, sentences and word lists by the same author, no background noise.
- **Small differences between machines:** L01 at 8 kHz gave an answer on the laptop's own venv and the fail-safe in the
  Linux sandbox (same model files). Rerun `check_demo_lg.py` on the demo laptop before rehearsing.

**Demo picks** (`data/demo_audio/lg/clips.json`, chosen by the script; this is selection, so show this table too):
D1 coffee wilt = L18 (asks to confirm → interim advice + high priority), D2 twig borer = L05 (answer),
D3 berry borer = L11 (answer), D4 leaf rust = L14 (asks to confirm → answer), D5 near-match = L19 (asks to confirm),
D6 unclear = L15 (fail-safe).

## Language check (2026-10-20)

Real test (2026-10-19): an English voice note recorded after pressing 1 (Luganda) went to the Luganda model and came
back as Luganda-sounding text (caught by the confidence gate → fail-safe, but the report was lost). Fix in `app/asr.py`:
stock Whisper `small` estimates P(English) first; pressed Luganda + P(en) ≥ 0.8 → English model and English word
list; pressed English + P(en) < 0.2 → Luganda model. The SMS stays in the language the farmer chose; the officer sees
"speech was English (farmer pressed Luganda; P(English) …)". Also the language key now says "English", not "Lungereza".

`scripts/eval_lang_check.py --n 30` (Linux sandbox, same model files):

| Audio | n | P(English) | Wrongly switched |
|---|---|---|---|
| Luganda public speech, 16 kHz | 30 | median 0.007, max 0.184 | 0 |
| Luganda public speech, 8 kHz | 30 | median 0.063, max 0.177 | 0 |
| SYNTHETIC Luganda demo clips, 16 kHz | 20 | max 0.111 | 0 |
| English browser voice notes (one speaker) | 3 | 0.82, 0.91, 0.94 | all 3 caught after pressing Luganda |

- Margins are wide on this sample (Luganda ≤ 0.18 vs switch at 0.8; English ≥ 0.82 vs switch-back at 0.2), but the
  English side is one speaker and three notes. Costs about 0.5–1 s extra per voice note on CPU.
- Not tested: short notes (< 3 s), heavy code-switching, Ugandan-accented English, real 8 kHz English calls.
- Turn off with `KAHAWA_LANG_CHECK=0` if it misbehaves on stage.

