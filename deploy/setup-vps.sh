#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Taraznegar VPS Safe Deploy & Update Script
# Designed to run in /var/www/taraznegar alongside existing Docker apps
# (/var/www/karkardyar and /var/www/app) without any port, volume, or container conflicts.
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${PROJECT_DIR}"

echo "==> Taraznegar deployment directory: ${PROJECT_DIR}"

if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: docker is not installed on this server." >&2
  exit 1
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "ERROR: docker compose (v2 plugin) is not available." >&2
  exit 1
fi

# 1. Create .env automatically if missing, generating strong random secrets
if [ ! -f ".env" ]; then
  echo "==> Creating .env from .env.example with auto-generated secrets..."
  cp .env.example .env

  if command -v openssl >/dev/null 2>&1; then
    GEN_DB_PASS="$(openssl rand -hex 24)"
    GEN_SESSION_SECRET="$(openssl rand -hex 32)"
    sed -i "s|CHANGE_ME_STRONG_DB_PASSWORD|${GEN_DB_PASS}|g" .env
    sed -i "s|CHANGE_ME_RANDOM_64_CHAR_SECRET|${GEN_SESSION_SECRET}|g" .env
  else
    echo "WARNING: openssl not found. Please manually replace CHANGE_ME_* values in .env."
  fi

  # Auto-pick a free port starting from 3095 if 3095 happens to be occupied
  CHOSEN_PORT=3095
  if command -v ss >/dev/null 2>&1; then
    while ss -tln 2>/dev/null | grep -qE "[:.]${CHOSEN_PORT}[[:space:]]"; do
      CHOSEN_PORT=$((CHOSEN_PORT + 1))
    done
  fi
  sed -i "s|^APP_PORT=.*|APP_PORT=${CHOSEN_PORT}|g" .env

  chmod 600 .env
  echo ""
  echo "IMPORTANT: .env has been created (selected free APP_PORT=${CHOSEN_PORT})."
  echo "Before starting, open .env and set at least:"
  echo "  - INIT_ADMIN_USERNAME & INIT_ADMIN_PASSWORD (your first admin login)"
  echo "  - APP_URL (your domain, e.g., https://taraz.yourdomain.com)"
  echo "  - APP_PORT (auto-selected ${CHOSEN_PORT}; make sure Nginx proxy_pass matches)"
  echo ""
  echo "Run:  nano ${PROJECT_DIR}/.env"
  echo "Then re-run:  bash ${PROJECT_DIR}/deploy/setup-vps.sh"
  exit 0
fi

# 2. Load .env values safely for pre-flight checks
set -a
# shellcheck disable=SC1091
source .env
set +a

APP_PORT="${APP_PORT:-3095}"

if [[ "${SQL_PASSWORD:-}" == CHANGE_ME* ]] || [[ -z "${SQL_PASSWORD:-}" ]]; then
  echo "ERROR: SQL_PASSWORD in .env must be set to a strong password." >&2
  exit 1
fi

if [[ "${SESSION_SECRET:-}" == CHANGE_ME* ]] || [[ ${#SESSION_SECRET} -lt 32 ]]; then
  echo "ERROR: SESSION_SECRET in .env must be a random string of at least 32 characters." >&2
  exit 1
fi

if [[ "${INIT_ADMIN_PASSWORD:-}" == CHANGE_ME* ]]; then
  echo "WARNING: INIT_ADMIN_PASSWORD still uses the placeholder value."
  echo "         Initial admin auto-seeding will be skipped until you change it in .env."
fi

# 3. Verify APP_PORT is not already occupied by another app (e.g. karkardyar or app)
EXISTING_CONTAINER="$(docker ps --filter "name=^taraznegar-app$" --format "{{.Names}}" || true)"
if [ -z "${EXISTING_CONTAINER}" ]; then
  if ss -tln 2>/dev/null | grep -qE "[:.]${APP_PORT}[[:space:]]"; then
    echo "ERROR: Port ${APP_PORT} is already in use by another service on this VPS!" >&2
    echo "       Change APP_PORT in .env (e.g., 3096 or 3190) and update Nginx proxy_pass." >&2
    exit 1
  fi
fi

# 4. Build and start only Taraznegar containers (never affects karkardyar or app)
echo "==> Building and starting taraznegar-db and taraznegar-app on 127.0.0.1:${APP_PORT}..."
docker compose up -d --build

# 5. Wait for health endpoint
echo "==> Waiting for Taraznegar health check on http://127.0.0.1:${APP_PORT}/api/health ..."
for i in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${APP_PORT}/api/health" >/dev/null 2>&1; then
    echo ""
    echo "SUCCESS: Taraznegar is up and healthy on http://127.0.0.1:${APP_PORT}"
    docker compose ps
    exit 0
  fi
  sleep 2
done

echo "WARNING: App container started, but /api/health did not respond within 60s."
echo "Check logs with: docker compose logs -f app"
exit 1
