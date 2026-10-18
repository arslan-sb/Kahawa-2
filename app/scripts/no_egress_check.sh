#!/usr/bin/env bash
# Proof that the backend makes ZERO outbound network attempts.
# It traces every connect() of the server (and all its threads) with strace while the full demo runs:
# smoke test, consent, demo clips D1-D5 through Whisper + VAD, then EGRESS_IDLE seconds idle
# (onnxruntime telemetry used to fire ~9 s after the first VAD use). Failed attempts count too.
#
#   ./scripts/no_egress_check.sh              native: .venv on this laptop, port 8032
#   ./scripts/no_egress_check.sh --docker     same run inside one container with --network none
#   ./scripts/no_egress_check.sh --self-test  only prove the detector itself works
# Exit 0 = "NO EGRESS: 0 outbound attempts". Exit 1 = any attempt, or smoke / D1-D5 mismatch.
set -euo pipefail
cd "$(dirname "$0")/.."
MODE=${1:-native}
PORT=${PORT:-8032}
EGRESS_IDLE=${EGRESS_IDLE:-30}
OUT=${OUT_DIR:-$(mktemp -d /tmp/no_egress.XXXXXX)}
mkdir -p "$OUT"
TRACE=(strace -f -qq -tt -e trace=connect,sendto,sendmsg,sendmmsg)

# --- Parser: reads an strace log, prints every outbound attempt, exits 1 if there is any. ---
# Counted: connect() to any AF_INET/AF_INET6 address outside 127.0.0.0/8 and ::1, any connect() to
# port 53 (a DNS query, even to the local resolver 127.0.0.53), and name-service sockets
# (nscd, systemd-resolved, avahi/mDNS), because a lookup means an outside name is being resolved.
# Also counted: sendto/sendmsg/sendmmsg that carry an outside destination address (UDP without connect()).
# The result does not matter: 0, EINPROGRESS, ENETUNREACH, ECONNREFUSED ... are all attempts.
parse() {
  python3 - "$1" <<'PY'
import ipaddress, re, sys
NAME_SOCKETS = ("/nscd/socket", "/systemd/resolve/", "avahi-daemon/socket")
pending, rows = {}, []
for line in open(sys.argv[1], errors="replace"):
    m = re.match(r"(\d+)\s+(\S+)\s+(.*)", line.rstrip("\n"))
    if not m:
        continue
    pid, t, rest = m.groups()
    SYS = ("connect(", "sendto(", "sendmsg(", "sendmmsg(")
    if re.match(r"<\.\.\. (connect|sendto|sendmsg|sendmmsg) resumed>", rest):  # 2nd half of a split call
        if pid in pending:
            call = pending.pop(pid) + rest.split("resumed>", 1)[1]
        else:
            continue
    elif rest.startswith(SYS) and rest.endswith("<unfinished ...>"):
        pending[pid] = rest[: -len("<unfinished ...>")]
        continue
    elif rest.startswith(SYS):
        call = rest
    else:
        continue
    is_send = not call.startswith("connect(")
    if is_send and "sa_family=AF_INET" not in call:
        continue                                  # send on an already-connected socket: its connect() is counted
    result = call.rsplit(" = ", 1)[1] if " = " in call else "?"
    fam = re.search(r"sa_family=(\w+)", call)
    fam = fam.group(1) if fam else "?"
    if fam == "AF_UNIX" and not is_send:
        path = re.search(r'sun_path=@?"([^"]*)"', call)
        path = path.group(1) if path else ""
        if any(s in path for s in NAME_SOCKETS):
            rows.append((t, pid, path, "-", result, "name-service lookup"))
        continue
    if fam not in ("AF_INET", "AF_INET6"):
        continue                                  # AF_NETLINK, AF_UNSPEC (UDP disconnect), ...
    port = re.search(r"sin6?_port=htons\((\d+)\)", call)
    addr = re.search(r'inet_addr\("([^"]+)"\)|inet_pton\(AF_INET6, "([^"]+)"', call)
    port = int(port.group(1)) if port else -1
    addr = (addr.group(1) or addr.group(2)) if addr else "?"
    try:
        ip = ipaddress.ip_address(addr)
        ip = getattr(ip, "ipv4_mapped", None) or ip
        loop = ip.is_loopback
    except ValueError:
        loop = False
    if port == 53:
        rows.append((t, pid, addr, port, result, "DNS query"))
    elif not loop:
        rows.append((t, pid, addr, port, result, "outbound send (no connect)" if is_send else "outbound connect"))
print(f"{'time':<16} {'pid/tid':<8} {'destination':<34} {'port':<5} kind / result")
for t, pid, dest, port, res, kind in rows:
    print(f"{t:<16} {pid:<8} {dest:<34} {str(port):<5} {kind}: {res}")
print(f"ATTEMPTS={len(rows)}")
sys.exit(1 if rows else 0)
PY
}

# --- Self-test: a broken parser must never pass silently. ---
self_test() {
  echo "== self-test: detector must count a TEST-NET connect and ignore localhost"
  "${TRACE[@]}" -o "$OUT/self_out.log" python3 -c "
import socket
try: socket.create_connection(('192.0.2.1', 443), 2)
except OSError as e: print('  expected failure:', e)"
  local rc=0; parse "$OUT/self_out.log" > "$OUT/self_out.txt" || rc=$?     # exit 1 expected here
  if [ "$rc" = 1 ] && grep -q '^ATTEMPTS=1$' "$OUT/self_out.txt"; then echo "  outbound: counted 1, exit 1 (OK)"
  else cat "$OUT/self_out.txt"; echo "SELF-TEST FAILED: TEST-NET attempt not counted exactly once"; exit 1; fi
  "${TRACE[@]}" -o "$OUT/self_dns.log" python3 -c "
import socket
try: socket.getaddrinfo('egress-selftest.invalid', 443)
except OSError: pass"
  rc=0; parse "$OUT/self_dns.log" > "$OUT/self_dns.txt" || rc=$?
  if [ "$rc" = 1 ]; then echo "  name lookup: counted $(grep -o '[0-9]*$' "$OUT/self_dns.txt" | tail -1) (OK)"
  else cat "$OUT/self_dns.txt"; echo "SELF-TEST FAILED: DNS lookup not counted"; exit 1; fi
  "${TRACE[@]}" -o "$OUT/self_udp.log" python3 -c "
import socket
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
try: s.sendto(b'x', ('192.0.2.1', 9))
except OSError: pass"
  rc=0; parse "$OUT/self_udp.log" > "$OUT/self_udp.txt" || rc=$?
  if [ "$rc" = 1 ] && grep -q '^ATTEMPTS=1$' "$OUT/self_udp.txt"; then echo "  UDP sendto without connect: counted 1 (OK)"
  else cat "$OUT/self_udp.txt"; echo "SELF-TEST FAILED: unconnected UDP send not counted"; exit 1; fi
  "${TRACE[@]}" -o "$OUT/self_loop.log" python3 -c "
import socket
try: socket.create_connection(('127.0.0.1', $PORT), 2)
except OSError: pass"
  if parse "$OUT/self_loop.log" > "$OUT/self_loop.txt"; then echo "  localhost: counted 0 (OK)"
  else cat "$OUT/self_loop.txt"; echo "SELF-TEST FAILED: localhost counted as egress"; exit 1; fi
}

# --- One full demo run against a server traced into $1 (used natively and inside the container). ---
run_demo() {
  local log=$1 uvicorn=$2 B=http://127.0.0.1:$PORT
  echo "== starting traced backend on :$PORT (log $log)"
  HF_HUB_OFFLINE=1 RESET_DB=1 "${TRACE[@]}" -o "$log" \
    sh -c "echo \$\$ > '$OUT/server.pid'; exec $uvicorn app.main:app --host 127.0.0.1 --port $PORT" \
    > "$OUT/server.log" 2>&1 &
  TRACER=$!
  # Killing strace would only detach it and leave uvicorn running, so kill the traced server itself
  # (its PID was written by the sh wrapper before exec), then wait for strace to finish the log.
  stop() { kill "$(cat "$OUT/server.pid" 2>/dev/null)" 2>/dev/null || true; wait "$TRACER" 2>/dev/null || true; }
  trap stop EXIT
  for _ in $(seq 1 90); do curl -sf "$B/health" >/dev/null && break; sleep 1; done
  curl -sf "$B/health" >/dev/null || { tail -20 "$OUT/server.log"; echo "FAIL: server did not start"; exit 1; }

  echo "== smoke test"
  B=$B ./scripts/smoke.sh > "$OUT/smoke.txt" 2>&1 || { cat "$OUT/smoke.txt"; echo "FAIL: smoke.sh"; exit 1; }
  echo "  smoke.sh passed"

  echo "== demo clips D1-D5 (audio -> Whisper + VAD)"
  curl -sf -H 'content-type: application/json' -d '{"farmer_id":"F001"}' "$B/api/call/consent" >/dev/null
  local d want
  for d in 1 2 3 4 5; do
    case $d in 1|2) want="d.get('needs_confirmation') is True";;
               3|4) want="d['failsafe'] is True";;
               5)   want="d['failsafe'] is False and d['answer_id'] == 'ans_rust'";; esac
    curl -sf -F farmer_id=F001 -F "audio=@data/demo_audio/SYNTHETIC_D$d.wav" "$B/api/call/report" \
      | python3 -c "import json,sys; d=json.load(sys.stdin); ok=$want
print('  D$d', 'OK  ' if ok else 'FAIL', 'failsafe=%s needs_confirmation=%s answer_id=%s' % (d['failsafe'], d.get('needs_confirmation'), d.get('answer_id')))
sys.exit(0 if ok else 1)" || { echo "FAIL: D$d expectation ($want)"; exit 1; }
  done
  echo "== idle ${EGRESS_IDLE}s (telemetry used to fire ~9 s after first VAD use)"
  sleep "$EGRESS_IDLE"
  stop; trap - EXIT
}

report() {
  echo "== outbound attempts in $1"
  if parse "$1"; then echo "NO EGRESS: 0 outbound attempts"; else echo "EGRESS DETECTED (failed attempts count too)"; exit 1; fi
}

case $MODE in
  --self-test) self_test ;;
  --inside)    run_demo /out/strace.log uvicorn ;;    # called inside the --docker container
  native|--native)
    self_test
    run_demo "$OUT/strace.log" .venv/bin/uvicorn
    report "$OUT/strace.log" ;;
  --docker)
    self_test
    echo "== building images (needs internet once: pip, Whisper, apt)"
    docker build -q -t kahawa:offline . >/dev/null
    docker build -q -t kahawa:egress-check -f docker/Dockerfile.egress-check docker >/dev/null
    chmod 777 "$OUT"
    docker run --rm --network none --cap-add SYS_PTRACE -e PORT="$PORT" -e EGRESS_IDLE="$EGRESS_IDLE" \
      -e OUT_DIR=/out -v "$OUT:/out" -v "$PWD/scripts:/app/scripts:ro" \
      kahawa:egress-check bash scripts/no_egress_check.sh --inside
    report "$OUT/strace.log" ;;
  *) echo "usage: $0 [--docker | --self-test]"; exit 2 ;;
esac
