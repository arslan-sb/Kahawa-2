# Luganda demo clips: SYNTHETIC TTS -> offline ASR -> lexicon -> decide

`scripts/check_demo_lg.py`, 2 run(s) per condition. Text = frozen eval set (L01–L20), Sunbird TTS voices (clean, studio-like: optimistic vs real phone calls). Same author wrote text and lexicon.

| id | gold | clean | phone_line | transcript (clean, run 1) |
|---|---|---|---|---|
| L01 | coffee_wilt_disease | confirm:coffee_wilt_disease | failsafe ✗ | Emiti gyange gy'emmwanyi gikala gyonna ebikoola liwotoka ku ludda lumu ne bigwa, emiti esa |
| L02 | coffee_wilt_disease | failsafe ✗ | failsafe ✗ | Omuti gwe miwanyi bwonna gukaze mu wiiki bbiri kwe kugamba bufudde, ne ku lusuku lwamulira |
| L03 | coffee_wilt_disease | failsafe ✗ | failsafe ✗ | “Nsaba obuyambi, kofi bw’eryetuuse mu nnimiro yange, erukolo, enti gifa.” |
| L04 | black_coffee_twig_borer | failsafe ✗ | failsafe ✗ | Amatabi g'emmwanyi gagala era ndabye obutuli obutono ke nnyo ku matabi. |
| L05 | black_coffee_twig_borer | answer:black_coffee_twig_borer | answer:black_coffee_twig_borer | Obukoobuddugavu busima mu matabi g'emmwanyi, amatabi ne gakala n'emmwanyi n'eziggwa. |
| L06 | black_coffee_twig_borer | failsafe ✗ | failsafe ✗ | Twigg olwe lye lungi emwanyi zange ekizinga amata bimangi gafudde. |
| L07 | coffee_red_blister | failsafe | failsafe | Emmwanyi ziriko amabala amamyufu zifuuka kye takati teziŋŋaba kwengera. |
| L08 | coffee_red_blister | failsafe | failsafe | Kuŋŋaanya ezitannengera kuliko ebiwundu, ebimyufu, ebinene. |
| L09 | leaf_caterpillars | failsafe | failsafe | Ebisaanyi mirya ebikoola bimwanyi, ebikoola bisigadde nga bulimu ebituli. |
| L10 | leaf_caterpillars | failsafe | failsafe | Ndabyesiginganyi ku bikoola by'emmwanyi zirya ebikoola byonna. |
| L11 | coffee_berry_borer | answer:coffee_berry_borer | answer:coffee_berry_borer | Emmwanyi zirina obutuli obutono wansi, yamunda mulimu obuuka obutono. |
| L12 | coffee_berry_borer | answer:coffee_berry_borer | confirm:coffee_berry_borer | Obuuka bufunita emmwanyi, emmwanyi nnyingi ezigudde wansi zirimu obutuli. |
| L13 | coffee_leaf_rust | failsafe ✗ | failsafe ✗ | Ebikoola by'emmwanyi biriko amabala aga kyenvu era wansi wabye waliwo obungu obwakakyungwa |
| L14 | coffee_leaf_rust | confirm:coffee_leaf_rust | failsafe ✗ | Ebikoola biggwa era biriko obuwunva obw'alangi aky'envu wansi. |
| L15 | unknown_other | failsafe | failsafe | Temuwaanyi zange tezibala bulungi omwaka buno simanyi kiki? |
| L16 | unknown_other | failsafe | failsafe | Enkuba tetonye ettaka likaze nnyo mu nnimiro. |
| L17 | unknown_other | failsafe | failsafe | Njagala okumanya bbeeyi y'emmwanyi leero. |
| L18 | coffee_wilt_disease | confirm:coffee_wilt_disease | failsafe ✗ | Ebikoola by'omuti gumu bifuuse kyenvu n'ebiwotoka ate omuti gwonna okalankolampola. |
| L19 | black_coffee_twig_borer | confirm:black_coffee_twig_borer | failsafe ✗ | Obutuliyo butono buli ku matabi si ku nwanyi. |
| L20 | unknown_other | failsafe | failsafe | “Ebisaani n'obuka bingi mu nnimiro.” |

OK = answer for the gold problem, a confirm question naming the gold problem, or the fail-safe for unknown/draft-answer problems (red blister and caterpillars have no approved answer yet). WRONG = an answer or confirm naming another problem (the dangerous case).

- clean: 15/20 OK; direct answer 3, asks to confirm 4, fail-safe 13, WRONG 0
- phone_line: 11/20 OK; direct answer 2, asks to confirm 1, fail-safe 17, WRONG 0

Demo picks (clips.json): D1=L18, D2=L05, D3=L11, D4=L14, D5=L19, D6=L15
