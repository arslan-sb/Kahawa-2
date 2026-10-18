#!/usr/bin/env bash
# End-to-end API smoke test (no browser). Server must run on :8000 (or set B=...).
# Resets the DB, then checks: approved answer, fail-safe, near-match confirm, triage signal,
# officer warning, Noor's inbox, stacked reply. Every step is ASSERTED: prints "ok" or
# "FAIL: <step> expected <x> got <y>", runs all steps, then exits 1 if any check failed
# (exit 2 if the server is unreachable / returns an HTTP error).
# Expected values come from data/*.json (answers, farmers, seed reports), not hard-coded copies.
set -euo pipefail
B=${B:-http://localhost:8000}
DATA=${DATA:-"$(cd "$(dirname "$0")/.." && pwd)/data"}
py() { python3 -c "import json,sys; d=json.load(sys.stdin); $1"; }

die() { echo "!!! smoke: $*" >&2; exit 2; }
# HTTP helpers: abort the whole run if the server is unreachable or returns an HTTP error.
get()  { curl -sSf "$B$1" || die "GET $1 failed (server unreachable or HTTP error)"; }
post() { curl -sSf -H 'content-type: application/json' -d "$2" "$B$1" || die "POST $1 failed (server unreachable or HTTP error)"; }
report() { curl -sSf -F farmer_id="$1" -F "text=$2" "$B/api/call/report" || die "POST /api/call/report failed"; }
# jf JSON EXPR -> value of python EXPR over d (strings raw, everything else as JSON)
jf() { printf '%s' "$1" | python3 -c "import json,sys; d=json.load(sys.stdin); r=($2); print(r if isinstance(r,str) else json.dumps(r))"; }
# dv EXPR -> python EXPR over the data files (A = answers by id, F = farmers, S = seed reports)
dv() { python3 -c "
import json, datetime
A = {a['id']: a for a in json.load(open('$DATA/answers.json'))}
F = json.load(open('$DATA/farmers.json'))
S = json.load(open('$DATA/seed_reports.json'))['reports']
r = ($1); print(r if isinstance(r, str) else json.dumps(r))"; }

CHECKS=0; FAILED=0
check() {  # check STEP EXPECTED ACTUAL
  CHECKS=$((CHECKS + 1))
  if [ "$2" == "$3" ]; then echo "    ok   $1"
  else FAILED=$((FAILED + 1)); echo "    FAIL: $1 expected <$2> got <$3>"; fi
}

# Extractor unit tests first (no server, no DB): any failing case counts as one failed check.
CHECKS=$((CHECKS + 1))
"${PY:-$(dirname "$0")/../.venv/bin/python}" "$(dirname "$0")/test_extract.py" || FAILED=$((FAILED+1))

# Fail-safe tests (isolated temp DB, no server, no ASR): every non-auto-answer path returns the exact fixed message.
CHECKS=$((CHECKS + 1))
"${PY:-$(dirname "$0")/../.venv/bin/python}" "$(dirname "$0")/test_failsafe.py" || FAILED=$((FAILED+1))

# SMS texts: GSM-7 only, <= 2 segments (no 'ŋ', no curly quotes).
CHECKS=$((CHECKS + 1))
"${PY:-$(dirname "$0")/../.venv/bin/python}" "$(dirname "$0")/test_gsm7.py" >/dev/null || { echo "    FAIL: test_gsm7"; FAILED=$((FAILED+1)); }

# Early-warning triage signal rule (>=3, same problem + village + ISO week) + "village, never name" privacy.
CHECKS=$((CHECKS + 1))
"${PY:-$(dirname "$0")/../.venv/bin/python}" "$(dirname "$0")/test_patterns.py" || FAILED=$((FAILED+1))

curl -sSf "$B/health" >/dev/null || die "server not reachable at $B"
ANS_RUST_SW=$(dv "A['ans_rust']['text_local']")
ANS_WARN_SW=$(dv "A['ans_rust_warn']['text_local']")
ANS_CBB_SW=$(dv "A['ans_cbb']['text_local']")
FAILSAFE_SW="Tewali kuddamu kukakasiddwa. Omukozi w'ebyobulimi ajja kukukubira essimu."

post /api/admin/reset '{}' >/dev/null
post /api/call/consent '{"farmer_id":"F001"}' >/dev/null
sms_count() { jf "$(get /api/sms/F001)" "len(d)"; }

echo "== 1. Nakato reports leaf rust (lexicon + approved answer -> instant answer)"
J=$(report F001 'Ebikoola by emmwanyi biriko obuwunga bwa kyenvu wansi, e Lukolo.')
printf '%s' "$J" | py "print('failsafe =', d['failsafe'], '|', d['reason']); print('reply   =', d['reply_local'][:90])"
check "1 failsafe" false "$(jf "$J" "d['failsafe']")"
check "1 status" auto_answered "$(jf "$J" "d['status']")"
check "1 answer_id" ans_rust "$(jf "$J" "d['answer_id']")"
check "1 problem" coffee_leaf_rust "$(jf "$J" "d['fields']['problem']")"
check "1 reply_local = ans_rust text" "$ANS_RUST_SW" "$(jf "$J" "d['reply_local']")"
check "1 evidence has 'obuwunga bwa kyenvu'" true "$(jf "$J" "any(s['text'] == 'obuwunga bwa kyenvu' for s in d['evidence_spans'])")"
check "1 SMS sent" 1 "$(sms_count)"

echo "== 2. Vague report (unknown problem -> FAIL-SAFE)"
J=$(report F001 'Ennimiro yange erina ekizibu, simanyi kiki.')
printf '%s' "$J" | py "print('failsafe =', d['failsafe'], '|', d['reason']); print('reply   =', d['reply_local'])"
check "2 failsafe" true "$(jf "$J" "d['failsafe']")"
check "2 reply_local = fail-safe" "$FAILSAFE_SW" "$(jf "$J" "d['reply_local']")"
check "2 status" needs_officer "$(jf "$J" "d['status']")"
check "2 problem" unknown_other "$(jf "$J" "d['fields']['problem']")"
check "2 SMS sent" 2 "$(sms_count)"

echo "== 2b. Near-match (ASR-style 'obutuli mu mwanyi') -> asks 'Did you say ...?', farmer presses 1"
J=$(report F001 'Ndabye obutuli mu mwanyi.')
RID=$(jf "$J" "d['report_id']")
printf '%s' "$J" | py "print('  needs_confirmation =', d.get('needs_confirmation'), '|', d.get('confirm_local'))"
check "2b needs_confirmation" true "$(jf "$J" "d.get('needs_confirmation')")"
check "2b confirm_local starts 'Oyogedde nti:'" true "$(jf "$J" "(d.get('confirm_local') or '').startswith('Oyogedde nti:')")"
check "2b no SMS before confirmation" 2 "$(sms_count)"
J=$(post "/api/reports/$RID/confirm" '{"yes": true}')
printf '%s' "$J" | py "print('  pressed 1 -> failsafe =', d['failsafe'], '|', d['reply_local'][:60])"
check "2b pressed 1 failsafe" false "$(jf "$J" "d['failsafe']")"
check "2b pressed 1 answer_id" ans_cbb "$(jf "$J" "d['answer_id']")"
check "2b pressed 1 reply_local = ans_cbb text" "$ANS_CBB_SW" "$(jf "$J" "d['reply_local']")"
check "2b answer SMS added" "3 answer" "$(jf "$(get /api/sms/F001)" "f\"{len(d)} {d[0]['kind']}\"")"

echo "== 2c. Near-match, farmer presses 2 -> officer queue + FAIL-SAFE"
J=$(report F001 'Twig borrer erumbye emmwanyi.')
RID_NO=$(jf "$J" "d['report_id']")
printf '%s' "$J" | py "print('  needs_confirmation =', d.get('needs_confirmation'), '|', d.get('confirm_local'))"
check "2c needs_confirmation" true "$(jf "$J" "d.get('needs_confirmation')")"
J=$(post "/api/reports/$RID_NO/confirm" '{"yes": false}')
printf '%s' "$J" | py "print('  pressed 2 -> failsafe =', d['failsafe'], '|', d['reply_local'])"
check "2c pressed 2 failsafe" true "$(jf "$J" "d['failsafe']")"
check "2c pressed 2 reply_local = fail-safe" "$FAILSAFE_SW" "$(jf "$J" "d['reply_local']")"
R=$(get /api/reports)
printf '%s' "$R" | py "r=[x for x in d if x['id']=='$RID_NO'][0]; print('  officer view:', r['status'], '| confirmation =', r['confirmation'], '|', r['reason'])"
check "2c report status" needs_officer "$(jf "$R" "[x for x in d if x['id']=='$RID_NO'][0]['status']")"
check "2c report confirmation" no "$(jf "$R" "[x for x in d if x['id']=='$RID_NO'][0]['confirmation']")"

echo "== 3. Triage signals (>=3 same problem + village + week)"
J=$(get /api/patterns)
printf '%s' "$J" | py "[print(' ', p['count'], p['problem'], p['village'], p['week'], '-', p['label']) for p in d] or print('  none')"
WEEK=$(python3 -c "import datetime; y,w,_=datetime.date.today().isocalendar(); print(f'{y}-W{w:02d}')")
# All seeds are dated inside this ISO week (db._seed_time), so on EVERY weekday the signal is:
# rust seeds in Lukolo (gold labels) + step 1 (2b is berry borer; 2c was answered 'no' and is excluded).
EXP=$(dv "1 + sum(1 for s in S if s['gold']['problem'] == 'coffee_leaf_rust' and s['gold']['location'] == 'Lukolo')")
check "3 rust/Lukolo signal expected (>=3)" true "$([ "$EXP" -ge 3 ] && echo true || echo false)"
check "3 rust/Lukolo/$WEEK count" "$EXP" "$(jf "$J" "next((str(p['count']) for p in d if (p['problem'], p['village'], p['week']) == ('coffee_leaf_rust', 'Lukolo', '$WEEK')), 'none')")"
check "3 all signals >=3 and labelled triage" true "$(jf "$J" "all(p['count'] >= 3 and p['label'] == 'early-warning triage signal' for p in d)")"

echo "== 4. Officer sends village warning"
AID=$(jf "$(get /api/answers)" "next(a['id'] for a in d if a['problem']=='coffee_leaf_rust' and a['kind']=='warning' and a['status']=='approved')")
J=$(post /api/warnings "{\"problem\":\"coffee_leaf_rust\",\"village\":\"Lukolo\",\"answer_id\":\"$AID\"}")
printf '%s' "$J" | py "print('  sent to', d['sent'], 'farms')"
check "4 warning answer" ans_rust_warn "$AID"
check "4 sent = farmers in Lukolo" "$(dv "sum(f['village'] == 'Lukolo' for f in F)")" "$(jf "$J" "d['sent']")"
check "4 warning SMS = ans_rust_warn text" "$ANS_WARN_SW" "$(jf "$(get /api/sms/F002)" "d[0]['text_local']")"

echo "== 5. Nakato's SMS inbox"
J=$(get /api/sms/F001)
printf '%s' "$J" | py "[print(' ', s['kind'].ljust(9), s['text_local'][:70]) for s in d]"
check "5 inbox kinds (newest first)" "warning failsafe answer failsafe answer" "$(jf "$J" "' '.join(s['kind'] for s in d)")"
EXP_TEXTS=$(python3 -c "import json,sys; print(json.dumps(sys.argv[1:]))" "$ANS_WARN_SW" "$FAILSAFE_SW" "$ANS_CBB_SW" "$FAILSAFE_SW" "$ANS_RUST_SW")
check "5 inbox texts" "$EXP_TEXTS" "$(jf "$J" "[s['text_local'] for s in d]")"

echo "== 6. Stacked reply: draft refused; officer approves, picks reports; the 'no' report is skipped"
STACK_IDS=$(dv "sorted(s['id'] for s in S if s['gold']['problem'] == 'leaf_caterpillars')")
OUT=$(curl -sS -w '\n%{http_code}' -H 'content-type: application/json' \
  -d "{\"answer_id\":\"ans_caterpillar\",\"report_ids\":$STACK_IDS}" "$B/api/stacks/send") || die "POST /api/stacks/send failed"
CODE=${OUT##*$'\n'}; J=${OUT%$'\n'*}
printf '%s' "$J" | py "print('  draft answer ->', d.get('detail'))"
check "6 draft refused HTTP" 400 "$CODE"
check "6 draft refused message" true "$(jf "$J" "'only an officer-approved advice answer' in (d.get('detail') or '')")"
curl -sSf -X PUT -H 'content-type: application/json' -d '{"status":"approved"}' "$B/api/answers/ans_caterpillar" >/dev/null || die "PUT /api/answers/ans_caterpillar failed"
J=$(post /api/stacks/send "{\"answer_id\":\"ans_caterpillar\",\"report_ids\":$STACK_IDS}")
printf '%s' "$J" | py "print('  sent to', d['sent_farmers'], 'farmers:', d['report_ids'])"
check "6 stack sent report_ids" "$STACK_IDS" "$(jf "$J" "sorted(d['report_ids'])")"
check "6 stack sent farmers" "$(dv "len({s['farmer_id'] for s in S if s['gold']['problem'] == 'leaf_caterpillars'})")" "$(jf "$J" "d['sent_farmers']")"
NO=$(jf "$(get /api/reports)" "next(r['id'] for r in d if r.get('confirmation')=='no')")
J=$(post /api/stacks/send "{\"answer_id\":\"ans_bctb\",\"report_ids\":[\"$NO\"]}")
printf '%s' "$J" | py "print('  report', '$NO', '->', d['skipped'][0]['reason'])"
check "6 'no' report is the 2c report" "$RID_NO" "$NO"
check "6 'no' report skipped, nothing sent" "[] 1" "$(jf "$J" "f\"{json.dumps(d['report_ids'])} {len(d['skipped'])}\"")"
check "6 skip reason has 'farmer said NO'" true "$(jf "$J" "'farmer said NO' in d['skipped'][0]['reason']")"

echo "smoke: $CHECKS checks, $FAILED failed"
[ "$FAILED" -eq 0 ]
