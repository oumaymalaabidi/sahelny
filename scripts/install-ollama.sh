#!/usr/bin/env bash
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Please run with sudo: sudo bash scripts/install-ollama.sh"
  exit 1
fi

if ! command -v zstd >/dev/null 2>&1; then
  apt-get update
  DEBIAN_FRONTEND=noninteractive apt-get install -y zstd
fi

if ! command -v ollama >/dev/null 2>&1; then
  curl -fsSL https://ollama.com/install.sh | sh
fi

systemctl enable --now ollama

echo "Pulling embedding model nomic-embed-text..."
ollama pull nomic-embed-text
echo "Pulling underwriting model qwen2.5:1.5b..."
ollama pull qwen2.5:1.5b

echo ""
echo "Ollama is ready at http://127.0.0.1:11434"
ollama list
