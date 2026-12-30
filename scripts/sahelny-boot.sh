#!/usr/bin/env bash
set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

LOG_DIR="$ROOT/logs"
mkdir -p "$LOG_DIR"
PID_FILE="$LOG_DIR/server.pid"
SERVER_LOG="$LOG_DIR/server.log"

ENV_FILE="$ROOT/.env"
if [ ! -f "$ENV_FILE" ]; then
  cp "$ROOT/.env.example" "$ENV_FILE"
fi

PORT="$(grep -E '^PORT=' "$ENV_FILE" | head -n1 | cut -d= -f2- || true)"
PORT="${PORT:-3000}"
BASE_URL="http://localhost:${PORT}"

DB_URL="$(grep -E '^DATABASE_URL=' "$ENV_FILE" | head -n1 | cut -d= -f2- || true)"
DB_URL="${DB_URL:-postgresql://sahelny:sahelny_dev@127.0.0.1:5432/sahelny}"

MODE="auto"
for arg in "$@"; do
  case "$arg" in
    --auto) MODE="auto" ;;
    --full) MODE="full" ;;
    --reset) MODE="reset" ;;
    --stop) MODE="stop" ;;
    --help|-h)
      echo "Usage: $0 [--auto|--full|--reset|--stop]"
      echo "  --auto   Start if needed; print status if already running (default)"
      echo "  --full   Start if needed and run db:report, tests, and smoke tests"
      echo "  --reset  Reset/reseed the database and demo PDFs, then run full checks"
      echo "  --stop   Stop the Sahelny server"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 2
      ;;
  esac
done

exec 9>"$LOG_DIR/boot.lock"
if ! flock -w 20 9; then
  echo "Another Sahelny startup is still running; try again in a moment."
  exit 0
fi

server_healthy() {
  curl -fsS --max-time 2 "$BASE_URL/api/health" 2>/dev/null | grep -q '"ok":true'
}

postgres_ready() {
  pg_isready -h 127.0.0.1 -p 5432 -q >/dev/null 2>&1
}

stop_server() {
  local pid cwd
  if [ -f "$PID_FILE" ]; then
    pid="$(cat "$PID_FILE" 2>/dev/null || true)"
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
    fi
    rm -f "$PID_FILE"
  fi
  for pid in $(pgrep -f '^node server/index\.js$' 2>/dev/null || true); do
    [ "$pid" = "$$" ] && continue
    cwd="$(readlink -f "/proc/$pid/cwd" 2>/dev/null || true)"
    if [ "$cwd" = "$ROOT" ]; then
      kill "$pid" 2>/dev/null || true
    fi
  done
  sleep 0.5
}

ensure_postgres() {
  if postgres_ready; then
    return 0
  fi
  if command -v systemctl >/dev/null 2>&1; then
    sudo -n systemctl start postgresql >/dev/null 2>&1 || true
  fi
  for _ in $(seq 1 10); do
    if postgres_ready; then
      return 0
    fi
    sleep 1
  done
  echo "PostgreSQL is not running." >&2
  echo "Start it with: sudo systemctl start postgresql" >&2
  return 1
}

ensure_dependencies() {
  if [ ! -d "$ROOT/node_modules" ]; then
    echo "Installing npm dependencies..."
    npm install --no-audit --no-fund >>"$LOG_DIR/npm-install.log" 2>&1 || {
      echo "npm install failed. See $LOG_DIR/npm-install.log" >&2
      return 1
    }
  fi
}

client_count() {
  psql "$DB_URL" -tAc 'SELECT count(*) FROM clients' 2>/dev/null | tr -d '[:space:]'
}

ensure_database() {
  local count
  if [ "$MODE" = "reset" ] || [ "${SAHELNY_RESET_ON_START:-0}" = "1" ]; then
    echo "Resetting and reseeding the Sahelny database..."
    npm run setup >>"$LOG_DIR/setup.log" 2>&1 || {
      echo "Database setup failed. See $LOG_DIR/setup.log" >&2
      return 1
    }
    return 0
  fi

  count="$(client_count || true)"
  if ! [[ "$count" =~ ^[0-9]+$ ]] || [ "$count" -lt 1 ]; then
    echo "Initializing the Sahelny database and demo PDFs..."
    npm run setup >>"$LOG_DIR/setup.log" 2>&1 || {
      echo "Database setup failed. See $LOG_DIR/setup.log" >&2
      return 1
    }
  fi
}

ensure_samples() {
  local sample
  for sample in fiche_paie_demo.pdf contrat_pret_demo.pdf carte_grise_demo.pdf attestation_assurance_demo.pdf cnam_attestation_demo.pdf contrat_travail_demo.pdf; do
    if [ ! -f "$ROOT/samples/$sample" ]; then
      npm run samples >>"$LOG_DIR/samples.log" 2>&1 || {
        echo "Sample PDF generation failed. See $LOG_DIR/samples.log" >&2
        return 1
      }
      return 0
    fi
  done
}

ensure_rag_rules() {
  local count
  count="$(psql "$DB_URL" -tAc 'SELECT count(*) FROM golden_truths' 2>/dev/null | tr -d '[:space:]' || true)"
  if ! [[ "$count" =~ ^[0-9]+$ ]] || [ "$count" -lt 30 ]; then
    echo "Loading the 30 golden-truth rules into the RAG vector store..."
    npm run rag:ingest >>"$LOG_DIR/rag-ingest.log" 2>&1 || {
      echo "RAG ingestion failed. See $LOG_DIR/rag-ingest.log" >&2
      return 1
    }
  fi
}

started_server=0

start_server() {
  if server_healthy; then
    return 0
  fi

  stop_server
  echo "Starting Sahelny..."
  nohup node server/index.js 9>&- >>"$SERVER_LOG" 2>&1 &
  echo $! >"$PID_FILE"

  for _ in $(seq 1 40); do
    if server_healthy; then
      started_server=1
      return 0
    fi
    if ! kill -0 "$(cat "$PID_FILE" 2>/dev/null || echo 0)" 2>/dev/null; then
      break
    fi
    sleep 0.5
  done

  echo "Sahelny failed to start. Last server log lines:" >&2
  tail -n 20 "$SERVER_LOG" >&2
  return 1
}

open_browser() {
  if [ "${SAHELNY_OPEN_BROWSER:-1}" != "1" ]; then
    return 0
  fi
  if command -v powershell.exe >/dev/null 2>&1; then
    powershell.exe -NoProfile -Command "Start-Process '$BASE_URL'" 9>&- >/dev/null 2>&1 &
  elif command -v wslview >/dev/null 2>&1; then
    wslview "$BASE_URL" 9>&- >/dev/null 2>&1 &
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$BASE_URL" 9>&- >/dev/null 2>&1 &
  fi
}

run_checks() {
  local db_ok=1 test_ok=1 smoke_ok=1 test_pass=0 test_fail=0 smoke_line

  npm run db:report >"$LOG_DIR/db-report.log" 2>&1 || db_ok=0
  npm test >"$LOG_DIR/test.log" 2>&1 || test_ok=0
  SAHELNY_URL="$BASE_URL" npm run smoke >"$LOG_DIR/smoke.log" 2>&1 || smoke_ok=0

  test_pass="$(awk '/^# pass / {print $3}' "$LOG_DIR/test.log" | tail -n1)"
  test_fail="$(awk '/^# fail / {print $3}' "$LOG_DIR/test.log" | tail -n1)"
  test_pass="${test_pass:-0}"
  test_fail="${test_fail:-0}"
  smoke_line="$(grep -E '[0-9]+ passed, [0-9]+ failed' "$LOG_DIR/smoke.log" | tail -n1)"

  echo ""
  echo "Sahelny: $BASE_URL"
  echo "PostgreSQL: $(postgres_ready && echo ready || echo unavailable)"
  echo "Server: $([ "$started_server" = "1" ] && echo started || echo already running)"
  if [ "$db_ok" = "1" ]; then
    echo "Database report: $LOG_DIR/db-report.log"
    grep -E '^(clients|users|insurance_policies|loan_requests|insurance_requests|bank_transactions|documents|pipeline_events|golden_truths|rag_evaluations|supervisor_decisions): ' "$LOG_DIR/db-report.log" | sed 's/^/  /'
  else
    echo "Database report: FAILED. See $LOG_DIR/db-report.log"
  fi
  if [ "$test_ok" = "1" ]; then
    echo "Tests: $test_pass passed, $test_fail failed"
  else
    echo "Tests: FAILED. See $LOG_DIR/test.log"
  fi
  if [ "$smoke_ok" = "1" ]; then
    echo "Smoke: ${smoke_line:-passed}"
  else
    echo "Smoke: FAILED. See $LOG_DIR/smoke.log"
  fi
  echo ""
  echo "Logins:"
  echo "  Bank:      bank1 ... bank5 / Bank@123"
  echo "  Insurance: insurance1 ... insurance5 / Insure@123"
  echo "  Client:    client1 ... client5 / Client@123"
  echo "  Supervisor: supervisor1 ... supervisor2 / Supervisor@123"
  echo ""
  echo "Commands: sahelny-full | sahelny-reset | sahelny-stop"
  echo ""
}

if [ "$MODE" = "stop" ]; then
  stop_server
  echo "Sahelny stopped."
  exit 0
fi

if [ "$MODE" = "auto" ] && server_healthy; then
  echo "Sahelny is already running at $BASE_URL"
  exit 0
fi

ensure_postgres || exit 1
ensure_dependencies || exit 1
ensure_database || exit 1
ensure_samples || exit 1
ensure_rag_rules || exit 1
start_server || exit 1

if [ "$started_server" = "1" ]; then
  open_browser
fi

if [ "$MODE" = "full" ] || [ "$MODE" = "reset" ] || [ "$started_server" = "1" ]; then
  run_checks
else
  echo "Sahelny is running at $BASE_URL"
fi
