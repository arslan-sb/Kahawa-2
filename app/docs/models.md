# Models and data

## Models and datasets

| Name | Role | Size on disk | Licence | When used |
|---|---|---|---|---|
| faster-whisper `small` (`Systran/faster-whisper-small`, CTranslate2 conversion of OpenAI Whisper small) | Swahili speech-to-text, int8, CPU | 464 MiB (`du -shL` of HF cache dir; `model.bin` 484 MB) | MIT (HF card of `Systran/faster-whisper-small`; the original `openai/whisper-small` HF card says Apache-2.0) | **Runtime** |
| Qwen2.5-1.5B-Instruct via Ollama `qwen2.5:1.5b` | Fills missing extraction fields only; output is checked against a fixed list | 986 MB (`ollama list`) | Apache-2.0 (HF card `Qwen/Qwen2.5-1.5B-Instruct`; Ollama library page) | **Runtime** (localhost only) |
| Meta MMS-TTS Swahili (`facebook/mms-tts-swh`) | Makes SYNTHETIC test/demo audio (`data/demo_audio/SYNTHETIC_*.wav`) | 278 MiB (`du -shL` of HF cache dir) | **CC-BY-NC-4.0** (non-commercial) | **Build-time only**, in `.venv-tts`, never imported by the app |
| Google FLEURS `sw_ke` test split | ASR benchmark (see `docs/evidence.md`) | 333 MB `test.tar.gz` (425 MiB extracted, 487 clips) | CC-BY-4.0 | **Build-time / evaluation only** |

Licences checked on 2026-10-04 against the Hugging Face model/dataset cards (API `license` tag) and the Ollama library page.

## Offline after side-load

- Runtime model footprint: 464 MiB (Whisper) + 986 MB (Qwen) = **about 1.5 GB**. It can be copied to a laptop with a USB stick.
- Nothing is downloaded at runtime: the app runs with `HF_HUB_OFFLINE=1` and calls Ollama only on `localhost`.
- Ollama `*:cloud` models (they exist on this machine) are **never** used. There are no remote LLM or translation calls.
- MMS-TTS is NC-licensed. It is used only to make SYNTHETIC test audio, not in the runtime pipeline. A commercial deployment would not ship it.

## Data we build with

- **Lexicon** (`data/lexicon_sw.json`) and **answer library** (`data/answers.json`): written by hand by the team. Nobody on the team speaks Swahili natively; both need review by a native speaker and an agronomist.
- **Synthetic reports** (`data/seed_reports.json`, `data/eval_reports_sw.json`, `data/demo_audio/SYNTHETIC_*.wav`): made up by the team, labelled SYNTHETIC. Used for the demo and the extractor test.
- **FLEURS sw_ke**: benchmark only. Not used to train or tune anything.

## What our data does not cover

- **No real farmer recordings.** All farm-call audio is synthetic or typed.
- **No phone-line audio.** Nothing tested at 8 kHz phone-codec quality.
- **No dialect or home-language speech** (e.g. Kikuyu, Kimeru) and no code-switching.
- **Synthetic TTS voice is cleaner than real speech:** one voice, no noise, clear pronunciation. TTS→ASR results are optimistic.
- **The lexicon covers 7 coffee problems only** (leaf rust, berry disease, berry borer, antestia bug, drought stress, waterlogging, nutrient deficiency). Other crops and problems fall to "unknown" and the fail-safe.
- **Villages are fictional** (Ondera). No real locations.
- **Patterns are only as good as participation.** Who calls = who owns a phone. This likely skews towards men and better-off farmers. Missing reports do not mean no problem.
- **No ground truth from agronomists yet.** Problem labels in our test set are the team's own, not confirmed by experts.
