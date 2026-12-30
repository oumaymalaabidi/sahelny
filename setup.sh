#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

ENV_FILE="$ROOT/.env"
LOG_DIR="$ROOT/logs"
RESET=0

usage() {
  cat <<'EOF'
Usage: bash setup.sh [--reset]

Sets up everything needed to run Sahelny on a fresh Ubuntu/Debian/WSL machine:
Node.js, PostgreSQL + pgvector, Ollama + local models, database schema/seed,
golden-truth RAG ingestion, demo PDFs, and starts the server.

  --reset   Recreate the demo database from scratch
  --help    Show this help
EOF
}

for arg in "$@"; do
  case "$arg" in
    --reset) RESET=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; usage >&2; exit 2 ;;
  esac
done

log() { printf '\n==> %s\n' "$*"; }
warn() { printf 'Warning: %s\n' "$*" >&2; }
die() { printf 'Error: %s\n' "$*" >&2; exit 1; }

SUDO_READY=0

require_sudo() {
  if [[ ${EUID} -eq 0 ]]; then
    return 0
  fi
  command -v sudo >/dev/null 2>&1 || die "sudo is required. Run as root or install sudo."
  if [[ "$SUDO_READY" -eq 0 ]]; then
    sudo -v || die "sudo access is required to install PostgreSQL, pgvector, and Ollama."
    SUDO_READY=1
  fi
}

as_root() {
  if [[ ${EUID} -eq 0 ]]; then
    "$@"
  else
    command -v sudo >/dev/null 2>&1 || die "sudo is required. Run as root or install sudo."
    if [[ "$SUDO_READY" -eq 0 ]]; then
      sudo -v || die "sudo access is required to install PostgreSQL, pgvector, and Ollama."
      SUDO_READY=1
    fi
    sudo "$@"
  fi
}

as_postgres() {
  if [[ ${EUID} -eq 0 ]]; then
    runuser -u postgres -- "$@"
  else
    command -v sudo >/dev/null 2>&1 || die "sudo is required. Run as root or install sudo."
    if [[ "$SUDO_READY" -eq 0 ]]; then
      sudo -v || die "sudo access is required to install PostgreSQL, pgvector, and Ollama."
      SUDO_READY=1
    fi
    sudo -u postgres "$@"
  fi
}

if [[ -r /etc/os-release ]]; then
  # shellcheck disable=SC1091
  . /etc/os-release
  case "${ID:-}${ID_LIKE:-}" in
    *ubuntu*|*debian*) : ;;
    *) warn "This script targets Ubuntu/Debian/WSL (detected: ${PRETTY_NAME:-unknown}). Continuing anyway." ;;
  esac
fi

command -v apt-get >/dev/null 2>&1 || die "This setup script requires apt-get (Ubuntu/Debian/WSL)."

[[ -f "$ENV_FILE" ]] || { cp "$ROOT/.env.example" "$ENV_FILE"; echo "Created .env from .env.example"; }

read_env_var() {
  local key="$1" fallback="${2:-}" value
  value="${!key:-}"
  if [[ -z "$value" && -f "$ENV_FILE" ]]; then
    value="$(grep -E "^${key}=" "$ENV_FILE" | tail -n1 | cut -d= -f2- || true)"
    value="${value%$'\r'}"
    if [[ "$value" == \"*\" && "$value" == *\" ]]; then
      value="${value:1:${#value}-2}"
    elif [[ "$value" == \'*\' && "$value" == *\' ]]; then
      value="${value:1:${#value}-2}"
    fi
  fi
  printf '%s' "${value:-$fallback}"
}

PORT="$(read_env_var PORT 3000)"
DATABASE_URL="$(read_env_var DATABASE_URL 'postgresql://sahelny:sahelny_dev@127.0.0.1:5432/sahelny')"
OLLAMA_BASE_URL="$(read_env_var OLLAMA_BASE_URL 'http://127.0.0.1:11434')"
CHAT_MODEL="$(read_env_var OLLAMA_CHAT_MODEL 'qwen2.5:1.5b')"
EMBED_MODEL="$(read_env_var OLLAMA_EMBED_MODEL 'nomic-embed-text')"
OLLAMA_HOST_ADDR="${OLLAMA_BASE_URL#http://}"
OLLAMA_HOST_ADDR="${OLLAMA_HOST_ADDR#https://}"
OLLAMA_HOST_ADDR="${OLLAMA_HOST_ADDR%/}"

ensure_base_tools() {
  local missing=()
  command -v curl >/dev/null 2>&1 || missing+=(curl)
  command -v gpg >/dev/null 2>&1 || missing+=(gnupg)
  [[ -f /etc/ssl/certs/ca-certificates.crt ]] || missing+=(ca-certificates)
  if [[ ${#missing[@]} -gt 0 ]]; then
    log "Installing base tools: ${missing[*]}"
    as_root apt-get update
    as_root env DEBIAN_FRONTEND=noninteractive apt-get install -y "${missing[@]}"
  fi
}

node_ok() {
  command -v node >/dev/null 2>&1 &&
    command -v npm >/dev/null 2>&1 &&
    [[ "$(node -p 'Number(process.versions.node.split(".")[0])' 2>/dev/null || echo 0)" -ge 20 ]]
}

ensure_node() {
  if node_ok; then
    echo "Node.js $(node -v) and npm $(npm -v) are ready."
    return
  fi

  log "Installing Node.js 22..."
  as_root apt-get update
  if curl -fsSL https://deb.nodesource.com/setup_22.x -o /tmp/sahelny-nodesource.sh; then
    as_root bash /tmp/sahelny-nodesource.sh
    rm -f /tmp/sahelny-nodesource.sh
    as_root env DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs
  else
    warn "Could not download the NodeSource setup script; falling back to the distro packages."
    as_root env DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs npm
  fi
  hash -r
  node_ok || die "Node.js 20+ and npm are required. Please install them manually and re-run this script."
}

add_pgdg_repo() {
  local codename
  # shellcheck disable=SC1091
  . /etc/os-release
  codename="${VERSION_CODENAME:-}"
  [[ -n "$codename" ]] || die "Could not determine the distro codename to add the PostgreSQL repository."

  log "Adding the official PostgreSQL apt repository..."
  as_root install -d /usr/share/postgresql-common/pgdg
  curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc -o /tmp/sahelny-pgdg.asc
  as_root gpg --dearmor --yes -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.gpg /tmp/sahelny-pgdg.asc
  rm -f /tmp/sahelny-pgdg.asc
  printf 'deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.gpg] https://apt.postgresql.org/pub/repos/apt %s-pgdg main\n' "$codename" |
    as_root tee /etc/apt/sources.list.d/pgdg.list >/dev/null
}

ensure_postgres_packages() {
  if ! command -v psql >/dev/null 2>&1 || ! command -v pg_lsclusters >/dev/null 2>&1; then
    log "Installing PostgreSQL..."
    as_root apt-get update
    as_root env DEBIAN_FRONTEND=noninteractive apt-get install -y postgresql postgresql-contrib
  fi

  local major=""
  if command -v pg_lsclusters >/dev/null 2>&1; then
    major="$(pg_lsclusters -h 2>/dev/null | awk 'NR==1 {print $1}')"
  fi
  if [[ -z "$major" ]]; then
    major="$(psql --version | awk '{print $3}' | cut -d. -f1)"
  fi
  [[ -n "$major" ]] || die "Could not determine the PostgreSQL server version."

  if ! dpkg -s "postgresql-${major}-pgvector" >/dev/null 2>&1; then
    log "Installing pgvector for PostgreSQL ${major}..."
    as_root apt-get update
    if ! as_root env DEBIAN_FRONTEND=noninteractive apt-get install -y "postgresql-${major}-pgvector"; then
      warn "postgresql-${major}-pgvector was not found in the default repositories."
      add_pgdg_repo
      as_root apt-get update
      as_root env DEBIAN_FRONTEND=noninteractive apt-get install -y "postgresql-${major}-pgvector"
    fi
  fi
}

start_postgres() {
  if pg_isready -h 127.0.0.1 -q >/dev/null 2>&1; then
    return 0
  fi

  log "Starting PostgreSQL..."
  if command -v systemctl >/dev/null 2>&1; then
    as_root systemctl enable --now postgresql >/dev/null 2>&1 || true
  fi
  if ! pg_isready -h 127.0.0.1 -q >/dev/null 2>&1 && command -v service >/dev/null 2>&1; then
    as_root service postgresql start >/dev/null 2>&1 || true
  fi
  if ! pg_isready -h 127.0.0.1 -q >/dev/null 2>&1 && command -v pg_ctlcluster >/dev/null 2>&1; then
    local major
    major="$(pg_lsclusters -h 2>/dev/null | awk 'NR==1 {print $1}')"
    if [[ -n "$major" ]]; then
      as_root pg_ctlcluster "$major" main start >/dev/null 2>&1 || true
    fi
  fi

  for _ in $(seq 1 30); do
    if pg_isready -h 127.0.0.1 -q >/dev/null 2>&1; then
      return 0
    fi
    sleep 0.5
  done
  die "PostgreSQL did not start. Try: sudo service postgresql start"
}

provision_database() {
  local db_user db_pass db_name vector_ready
  if psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc 'SELECT 1' >/dev/null 2>&1; then
    vector_ready="$(psql "$DATABASE_URL" -tAc "SELECT 1 FROM pg_extension WHERE extname = 'vector'" 2>/dev/null | tr -d '[:space:]' || true)"
    if [[ "$vector_ready" == "1" ]]; then
      echo "PostgreSQL database and pgvector extension are ready."
      return 0
    fi
    if psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "CREATE EXTENSION IF NOT EXISTS vector" >/dev/null 2>&1; then
      echo "PostgreSQL database and pgvector extension are ready."
      return 0
    fi
  fi

  db_user="$(node -e 'console.log(decodeURIComponent(new URL(process.argv[1]).username))' "$DATABASE_URL")"
  db_pass="$(node -e 'console.log(decodeURIComponent(new URL(process.argv[1]).password))' "$DATABASE_URL")"
  db_name="$(node -e 'const u = new URL(process.argv[1]); console.log(decodeURIComponent(u.pathname.replace(/^\//, "")))' "$DATABASE_URL")"
  [[ -n "$db_user" && -n "$db_name" ]] || die "DATABASE_URL must include a username and database name."

  log "Ensuring PostgreSQL role, database, and pgvector extension..."
  as_postgres psql -v ON_ERROR_STOP=1 --set=db_user="$db_user" --set=db_pass="$db_pass" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'db_user', :'db_pass')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'db_user') \gexec
SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L', :'db_user', :'db_pass') \gexec
SQL

  if ! as_postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname = '$db_name'" | grep -q 1; then
    as_postgres createdb -O "$db_user" "$db_name"
  fi
  as_postgres psql -d "$db_name" -v ON_ERROR_STOP=1 -c "CREATE EXTENSION IF NOT EXISTS vector;" >/dev/null

  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc 'SELECT 1' >/dev/null ||
    die "Could not connect to PostgreSQL with DATABASE_URL from .env"
}

ollama_api_ready() {
  curl -fsS --max-time 2 "$OLLAMA_BASE_URL/api/tags" >/dev/null 2>&1
}

ollama_cli() {
  OLLAMA_HOST="$OLLAMA_HOST_ADDR" ollama "$@"
}

ensure_ollama() {
  if ! command -v ollama >/dev/null 2>&1; then
    log "Installing Ollama..."
    curl -fsSL https://ollama.com/install.sh -o /tmp/sahelny-ollama-install.sh
    as_root sh /tmp/sahelny-ollama-install.sh || warn "The Ollama installer reported an issue; checking the installation."
    rm -f /tmp/sahelny-ollama-install.sh
    hash -r
    command -v ollama >/dev/null 2>&1 || die "Ollama installation failed."
  fi

  if ! ollama_api_ready; then
    log "Starting Ollama..."
    if command -v systemctl >/dev/null 2>&1; then
      as_root systemctl enable --now ollama >/dev/null 2>&1 || true
    fi
    for _ in $(seq 1 10); do
      ollama_api_ready && break
      sleep 0.5
    done
  fi

  if ! ollama_api_ready; then
    mkdir -p "$LOG_DIR"
    nohup env OLLAMA_HOST="$OLLAMA_HOST_ADDR" ollama serve >>"$LOG_DIR/ollama.log" 2>&1 </dev/null &
    echo $! >"$LOG_DIR/ollama.pid"
    for _ in $(seq 1 60); do
      ollama_api_ready && break
      sleep 0.5
    done
  fi
  ollama_api_ready || die "Ollama is not responding at $OLLAMA_BASE_URL. See $LOG_DIR/ollama.log"
}

model_present() {
  local model="$1"
  ollama_cli list 2>/dev/null | awk -v model="$model" 'NR > 1 { if ($1 == model || $1 == model ":latest") found = 1 } END { exit !found }'
}

pull_model() {
  local model="$1"
  if model_present "$model"; then
    echo "Model $model is already downloaded."
    return
  fi
  log "Downloading Ollama model $model (this can take a few minutes)..."
  ollama_cli pull "$model"
}

ensure_models() {
  pull_model "$EMBED_MODEL"
  pull_model "$CHAT_MODEL"
}

install_npm_dependencies() {
  log "Installing npm dependencies..."
  npm install --no-audit --no-fund
}

db_query() {
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "$1" 2>/dev/null | tr -d '[:space:]'
}

db_ready() {
  local count
  count="$(db_query 'SELECT count(*) FROM clients' || true)"
  [[ "$count" =~ ^[0-9]+$ && "$count" -ge 20 ]] || return 1
  count="$(db_query 'SELECT count(*) FROM users' || true)"
  [[ "$count" =~ ^[0-9]+$ && "$count" -ge 17 ]] || return 1
  count="$(db_query 'SELECT count(*) FROM golden_truths' || true)"
  [[ "$count" =~ ^[0-9]+$ && "$count" -ge 30 ]] || return 1
  count="$(db_query 'SELECT count(*) FROM rag_evaluations' || true)"
  [[ "$count" =~ ^[0-9]+$ && "$count" -ge 1 ]] || return 1
  return 0
}

server_healthy() {
  curl -fsS --max-time 2 "http://127.0.0.1:${PORT}/api/health" 2>/dev/null | grep -q '"ok":true'
}

stop_server() {
  local pid
  if [[ -f "$LOG_DIR/server.pid" ]]; then
    pid="$(cat "$LOG_DIR/server.pid" 2>/dev/null || true)"
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
    fi
    rm -f "$LOG_DIR/server.pid"
  fi
  for pid in $(pgrep -f '^node server/index\.js$' 2>/dev/null || true); do
    if [[ "$(readlink -f "/proc/$pid/cwd" 2>/dev/null || true)" == "$ROOT" ]]; then
      kill "$pid" 2>/dev/null || true
    fi
  done
  sleep 0.5
}

setup_database() {
  if [[ "$RESET" -eq 1 ]] || ! db_ready; then
    stop_server
    log "Creating database tables, demo data, golden truths, and RAG queue..."
    npm run setup
    db_ready || die "Database setup did not complete correctly."
  else
    log "Database already initialized. Keeping existing data (use --reset to rebuild it)."
  fi

  local sample
  for sample in fiche_paie_demo.pdf contrat_pret_demo.pdf carte_grise_demo.pdf \
    attestation_assurance_demo.pdf cnam_attestation_demo.pdf contrat_travail_demo.pdf; do
    if [[ ! -f "$ROOT/samples/$sample" ]]; then
      log "Generating demo PDFs..."
      npm run samples
      break
    fi
  done
}

start_server() {
  mkdir -p "$LOG_DIR"
  if server_healthy; then
    log "Sahelny server is already running at http://localhost:${PORT}"
    return 0
  fi

  log "Starting Sahelny server..."
  nohup node server/index.js >>"$LOG_DIR/server.log" 2>&1 </dev/null &
  echo $! >"$LOG_DIR/server.pid"

  for _ in $(seq 1 60); do
    if server_healthy; then
      return 0
    fi
    if ! kill -0 "$(cat "$LOG_DIR/server.pid" 2>/dev/null || echo 0)" 2>/dev/null; then
      break
    fi
    sleep 0.5
  done

  warn "Server did not become healthy. Last log lines:"
  tail -n 20 "$LOG_DIR/server.log" >&2 || true
  die "Could not start the Sahelny server."
}

open_browser() {
  if [[ "${SAHELNY_OPEN_BROWSER:-1}" == "0" ]]; then
    return 0
  fi
  local url="http://localhost:${PORT}/"
  if command -v powershell.exe >/dev/null 2>&1; then
    powershell.exe -NoProfile -Command "Start-Process '$url'" >/dev/null 2>&1 &
  elif command -v wslview >/dev/null 2>&1; then
    wslview "$url" >/dev/null 2>&1 &
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$url" >/dev/null 2>&1 &
  fi
}

ensure_base_tools
ensure_node
ensure_postgres_packages
start_postgres
provision_database
ensure_ollama
ensure_models
install_npm_dependencies
setup_database
start_server

cat <<EOF

Sahelny is ready.

  URL: http://localhost:${PORT}/
  You can also open public/index.html directly; it redirects to the server.

Demo logins:
  Bank agents:       bank1 ... bank5 / Bank@123
  Insurance agents:  insurance1 ... insurance5 / Insure@123
  Client portal:     client1 ... client5 / Client@123
  Supervisors:       supervisor1 ... supervisor2 / Supervisor@123

Local models:
  Chat:              ${CHAT_MODEL}
  Embeddings:        ${EMBED_MODEL}

Logs:      ${LOG_DIR}/server.log
Re-run:    bash setup.sh            (keeps existing data)
Reset:     bash setup.sh --reset    (rebuilds demo data)
Stop:      kill \$(cat ${LOG_DIR}/server.pid)
EOF

open_browser
