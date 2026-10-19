# Models and data (Luganda MVP)

Updated 2026-10-20. Numbers: [`evidence.md`](evidence.md). Rules: [`../../CLAUDE.md`](../../CLAUDE.md).

## Runtime (offline, CPU, laptop)

| Name | Role | Size on disk | Licence |
|---|---|---|---|
| `allandclive/whisper-small-luganda`, CTranslate2 int8 → `models/whisper-small-luganda-ct2` | Luganda speech-to-text. No language token. Confidence gate `MIN_AVG_LOGPROB_LG=-0.5` | 242 MiB | Apache-2.0 (HF card) |
| faster-whisper `small` (`Systran/faster-whisper-small`), int8 | English speech-to-text (`language="en"`), **and** the language check: its P(English) decides whether a voice note goes to the other model (`KAHAWA_LANG_CHECK`, switch at ≥ 0.8 / < 0.2) | 464 MiB (HF cache) | MIT (HF card) |
| Ollama `qwen2.5:1.5b` (optional, `USE_LLM=1`, localhost only) | Fills missing fields for the officer; output checked against a fixed list, invalid → `unknown`. Never chooses an answer | 986 MB | Apache-2.0 |

Runtime footprint: ~0.7 GB of speech models (+ ~1 GB if Qwen is used). Nothing is downloaded at runtime
(`HF_HUB_OFFLINE=1`; `app/offline.py` is imported first and turns telemetry off). Ollama `*:cloud` models are never used.

## Build-time only (internet, never imported by the app)

| Name | Role | Licence / terms |
|---|---|---|
| `waxal-benchmarking/whisper-small-waxal-lug` → `models/whisper-small-waxal-lug-ct2` | Second Luganda model, comparison only (lost on all three test sources) | CC-BY-4.0 |
| Sunbird AI TTS API (`POST /tasks/audio/speech`, `sunbird-orpheus-tts`), voices `salt_lug_0001`, `waxal_lug_0002..8` | SYNTHETIC Luganda prompt audio (`data/prompts/lg/`) and the 20 demo/eval clips (`data/demo_audio/lg/`), `scripts/make_lg_audio.py` | Sunbird's docs state **no terms or licence** for the output: fine for a private demo, ask Sunbird before publishing |
| Meta MMS-TTS Swahili (`facebook/mms-tts-swh`) | Archived Swahili hackathon clips (`data/demo_audio/SYNTHETIC_D*.wav`) | CC-BY-NC-4.0 (non-commercial) |

## Public speech data (evaluation; test splits only)

Imported by `scripts/import_external.py` into `data/external/` (gitignored), each clip with an 8 kHz phone-line copy and
its licence; loaded into the Dataset tab as `external:<name>`.

| Dataset | Clips (in the app) | Speakers | Hours | Licence |
|---|---|---|---|---|
| Google FLEURS `lg_ug` (read Wikipedia sentences) | 150 | n/a (not published) | 0.72 | CC-BY-4.0 |
| Google WAXAL `lug` (spontaneous picture descriptions) | 150 | 112 | 1.00 | card lists CC-BY-4.0 and CC-BY-SA-4.0: check before redistribution |
| Sunbird SALT `multispeaker-lug` (read sentences, gated) | 96 | 28 | 0.16 | CC-BY-SA-4.0 |
| **Total** | **396** | **140** | **1.9** | |

The manifest lists 99 SALT clips; 3 were overwritten before the per-speaker id fix (2026-10-19). Rerunning the import
(internet) restores them. Common Voice (CC0) is allowed by the rules but not imported.

## Our own data

- **Word lists** `data/lexicon_lg.json`, `data/lexicon_en.json`; **answers** `data/answers.json` (6 advice, 3 warnings;
  cultural measures only, sources per answer; red blister + caterpillars still `draft`); **prompts** `data/prompts.json`.
  Written by Claude without a native speaker or agronomist: `review: "pending native speaker + agronomist"`.
- **Problems:** coffee wilt (always escalated), black coffee twig borer, red blister, leaf caterpillars, berry borer,
  leaf rust, `unknown_other`. Chosen from NARO's 2024 central-Uganda Robusta survey and the UCDA Robusta handbook (2019).
- **Synthetic farmers and villages** (`farmers.json`: 12 farmers, 5 fictional villages) and 10 seed reports.
- **Frozen eval set** `data/eval_reports_lg.json`: 30 reports (20 Luganda, 10 English), written before the word lists
  and never edited to pass. Its 20 Luganda sentences are also the demo clips (as SYNTHETIC speech).
- **Browser-phone calls** (`data/calls/`, gitignored): audio kept only after the consent key, with `consent_version`,
  source `web` (someone speaking into the browser) or `synthetic` (a presenter clip). No real farmer calls yet.

## What our data does not cover

- **No real farmer calls and no real phone line.** "Phone-line" = 8 kHz band-pass simulation, no GSM/AMR codec.
- **Synthetic demo voices are clean studio voices**: easier than a farmer outdoors; results are optimistic.
- **Public speech is not farm speech**: read Wikipedia sentences (FLEURS, SALT) and picture descriptions (WAXAL).
  Almost no coffee vocabulary.
- **One author for test sentences and word lists** (Claude, no native speaker): extractor numbers are optimistic.
- **No dialect variation or code-switching tested** beyond a few English words inside Luganda sentences.
- **Six problems only.** Drought, nutrition, root mealybug, other crops → `unknown_other` → officer.
- **No agronomist ground truth**: problem labels are ours, not expert-confirmed.
- **Who calls = who has a phone** (likely skews to men and better-off farmers). No reports ≠ no problem.
