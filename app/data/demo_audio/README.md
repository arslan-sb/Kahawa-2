# SYNTHETIC demo audio

SYNTHETIC — generated with Meta MMS-TTS (facebook/mms-tts-swh, CC-BY-NC-4.0) from team-written scripts.
Not a real farmer's voice. Used only to test/demo the pipeline offline; nobody on the team speaks Swahili natively.

Regenerate: `HF_HUB_OFFLINE=1 .venv-tts/bin/python scripts/make_demo_audio.py`
Format: 16 kHz, mono, int16 WAV. Fixed seed (1234), speaking_rate 0.8.
Scripts: `data/demo_scripts_sw.json` (D*), `data/eval_reports_sw.json` (E*).

## Files
- `SYNTHETIC_D1.wav` (8.1s) — Mimi ni Noor kutoka Ondera Juu. Kahawa yangu ina kutu ya kahawa, majani yana madoa ya njano.
- `SYNTHETIC_D2.wav` (7.9s) — Habari afisa. Kuna mashimo kwenye matunda ya kahawa yangu, na wadudu wadogo ndani.
- `SYNTHETIC_D3.wav` (6.0s) — Kuna ukame shambani kwangu. Majani yananyauka na mvua hainyeshi.
- `SYNTHETIC_D4.wav` (6.1s) — Habari, shamba langu lina shida kidogo. Sijui ni nini.
- `SYNTHETIC_D5.wav` (7.7s) — Niko Ondera Juu. Kutu ya kahawa imeingia shambani, majani yana madoa ya njano.
- `eval/SYNTHETIC_E01.wav` (11.4s) — Habari afisa, mimi niko Ondera Juu. Majani ya kahawa yangu yana vumbi la rangi ya chungwa chini yake, na sasa yanaanguka.
- `eval/SYNTHETIC_E02.wav` (8.7s) — Kahawa yangu ina ugonjwa, majani yana madoa ya manjano upande wa chini, kama unga. Shamba langu liko Kilimani.
- `eval/SYNTHETIC_E03.wav` (9.9s) — Miti yangu ya kahawa imebaki bila majani karibu yote. Kabla ya kuanguka, majani yalikuwa na madoa ya rangi ya machungwa.
- `eval/SYNTHETIC_E04.wav` (7.2s) — Hapa Nyakio kuna kutu kwenye kahawa. Ukigusa jani, unga wa njano unabaki kwenye vidole.
- `eval/SYNTHETIC_E05.wav` (8.4s) — Matunda mabichi ya kahawa yana madoa meusi yaliyozama, kisha yanaoza na kudondoka. Niko Ondera Chini.
- `eval/SYNTHETIC_E06.wav` (8.4s) — Cherries za kahawa zinageuka nyeusi zikiwa bado kijani, na nyingi zimeanguka chini ya mti.
- `eval/SYNTHETIC_E07.wav` (8.0s) — Shambani kwangu Mto Safi, buni changa zina vidonda vya rangi ya kahawia iliyokolea, zinakauka kwenye tawi.
- `eval/SYNTHETIC_E08.wav` (7.9s) — Tangu mvua ianze, matunda ya kahawa yanapata madoa meusi na kuoza kabla ya kuiva.
- `eval/SYNTHETIC_E09.wav` (8.0s) — Nimeona matundu madogo kwenye buni za kahawa, na nikifungua kuna mdudu mdogo mweusi ndani.
- `eval/SYNTHETIC_E10.wav` (11.8s) — Hapa Ondera Juu, cherries nyingi zina tundu dogo upande wa chini, na ndani maharagwe ya kahawa yameliwa.
- `eval/SYNTHETIC_E11.wav` (7.0s) — Kuna wadudu wanaotoboa matunda ya kahawa. Kila tunda lina shimo dogo kama la sindano.
- `eval/SYNTHETIC_E12.wav` (10.8s) — Mimi ni mkulima wa Kilimani. Nikivuna kahawa naona unga mweupe kwenye vitundu vya matunda, na funza wadogo ndani.
- `eval/SYNTHETIC_E13.wav` (8.0s) — Kuna wadudu wenye umbo kama ngao, rangi ya kahawia na madoa meupe, wanakaa kwenye matunda ya kahawa.
- `eval/SYNTHETIC_E14.wav` (9.7s) — Ninaishi Nyakio. Wadudu wananyonya buni za kahawa, na nikimenya, maharagwe ndani yameharibika na yana rangi nyeusi.
- `eval/SYNTHETIC_E15.wav` (9.6s) — Matunda ya kahawa yamepinda na kuwa na umbo baya, na kuna wadudu wananuka vibaya ukiwagusa.
- `eval/SYNTHETIC_E16.wav` (9.6s) — Mto Safi, kahawa yangu ina wadudu wengi kwenye vishada vya matunda, maua yananyauka na matunda hayakui vizuri.
- `eval/SYNTHETIC_E17.wav` (7.1s) — Mvua haijanyesha kwa wiki sita sasa. Majani ya kahawa yamelegea mchana na matunda yanakauka.
- `eval/SYNTHETIC_E18.wav` (8.9s) — Huku Ondera Chini kuna jua kali sana na hakuna maji. Mahindi yangu yamejikunja majani na yanakauka.
- `eval/SYNTHETIC_E19.wav` (10.3s) — Kiangazi kimekuwa kirefu, udongo umepasuka, na miti ya kahawa inaonekana imechoka, majani yanageuka kahawia pembeni.
- `eval/SYNTHETIC_E20.wav` (9.4s) — Maharagwe yangu ya Kilimani yananyauka kwa sababu mvua imekataa kunyesha, maua yanadondoka kabla ya kuzaa.
- `eval/SYNTHETIC_E21.wav` (7.3s) — Baada ya mvua kubwa, maji yamesimama shambani kwa siku nyingi, na mizizi ya kahawa imeanza kuoza.
- `eval/SYNTHETIC_E22.wav` (9.7s) — Shamba langu Mto Safi limejaa maji kama bwawa. Mahindi yamegeuka manjano chini na mashina yanaoza.
- `eval/SYNTHETIC_E23.wav` (8.6s) — Mafuriko yamekuja Ondera Juu, kahawa iko kwenye matope, majani yananyauka ingawa kuna maji mengi.
- `eval/SYNTHETIC_E24.wav` (9.6s) — Majani yote ya kahawa yamepauka, yana rangi ya kijani hafifu karibu nyeupe, na miti haikui. Sijaweka mbolea mwaka huu.
- `eval/SYNTHETIC_E25.wav` (11.5s) — Mahindi yangu ni mafupi na majani ya chini yamegeuka manjano kuanzia ncha. Sina pesa ya kununua samadi wala mbolea. Niko Nyakio.
- `eval/SYNTHETIC_E26.wav` (8.7s) — Kahawa yangu ya Ondera Chini inazaa kidogo sana, majani ni madogo na ya njano kote, udongo umechoka.
- `eval/SYNTHETIC_E27.wav` (7.6s) — Maharagwe yamedumaa, majani yamepauka, hayana nguvu. Jirani yangu aliweka mbolea na yake ni mazuri.
- `eval/SYNTHETIC_E28.wav` (8.6s) — Habari, nina shida na shamba langu, kitu hakiko sawa lakini sijui ni nini. Naomba msaada.
- `eval/SYNTHETIC_E29.wav` (6.0s) — Nauliza bei ya kahawa msimu huu itakuwa kiasi gani kule Kilimani.
- `eval/SYNTHETIC_E30.wav` (5.4s) — Ng'ombe wa jirani aliingia shambani akakanyaga mimea yangu ya maharagwe.
