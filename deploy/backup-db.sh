#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Taraznegar PostgreSQL Backup Script
# Usage: bash /var/www/taraznegar/deploy/backup-db.sh
# Cron (daily 03:30): 30 3 * * * /var/www/taraznegar/deploy/backup-db.sh
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
BACKUP_DIR="${PROJECT_DIR}/backups"
RETENTION_DAYS=14

mkdir -p "${BACKUP_DIR}"

set -a
# shellcheck disable=SC1091
source "${PROJECT_DIR}/.env"
set +a

DB_NAME="${SQL_DB_NAME:-taraznegar}"
DB_USER="${SQL_USER:-taraznegar_user}"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
OUT_FILE="${BACKUP_DIR}/${DB_NAME}-${TIMESTAMP}.sql.gz"

docker exec taraznegar-db pg_dump -U "${DB_USER}" "${DB_NAME}" | gzip > "${OUT_FILE}"
chmod 600 "${OUT_FILE}"

# Delete backups older than RETENTION_DAYS
find "${BACKUP_DIR}" -type f -name "*.sql.gz" -mtime +"${RETENTION_DAYS}" -delete

echo "Backup saved: ${OUT_FILE}"
