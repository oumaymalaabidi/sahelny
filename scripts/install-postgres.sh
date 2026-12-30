#!/usr/bin/env bash
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Please run this script with sudo:"
  echo "  sudo bash scripts/install-postgres.sh"
  exit 1
fi

echo "Installing PostgreSQL 18..."
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y postgresql postgresql-contrib postgresql-18-pgvector

echo "Starting PostgreSQL..."
systemctl enable --now postgresql

echo "Creating the sahelny role and database..."
runuser -u postgres -- psql -v ON_ERROR_STOP=1 <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sahelny') THEN
    CREATE ROLE sahelny LOGIN PASSWORD 'sahelny_dev';
  ELSE
    ALTER ROLE sahelny WITH LOGIN PASSWORD 'sahelny_dev';
  END IF;
END
$$;
SQL

if ! runuser -u postgres -- psql -tAc "SELECT 1 FROM pg_database WHERE datname = 'sahelny'" | grep -q 1; then
  runuser -u postgres -- createdb -O sahelny sahelny
fi
runuser -u postgres -- psql -d sahelny -v ON_ERROR_STOP=1 -c "CREATE EXTENSION IF NOT EXISTS vector;"

echo ""
echo "PostgreSQL is ready."
echo "  Database: sahelny"
echo "  User:     sahelny"
echo "  Password: sahelny_dev (development only)"
echo ""
echo "Next: npm install && npm run db:setup && npm run samples && npm start"
