# Luganda ASR comparison

Test splits only. Read speech (FLEURS, SALT) and picture descriptions (WAXAL), **not farm calls**. 8 kHz = simulated phone line (band-pass, no codec). Home-field caveat: the WAXAL model was trained on other WAXAL utterances, the allandclive model on FLEURS + Common Voice train splits.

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

Per clip: `docs/eval/asr_lg.csv`. Language token: `none`.
