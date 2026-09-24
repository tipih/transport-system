#!/usr/bin/env bash
set -euo pipefail

# Creates a compressed PostgreSQL dump and upload-volume archive.
#
# Usage:
#   bash scripts/backup.sh [backup-directory]
#
# Keep the resulting directory outside Git and copy it to separate storage.

BACKUP_DIR="${1:-./backups}"
PROJECT_NAME="${COMPOSE_PROJECT_NAME:-transport-system}"
DATABASE_VOLUME="${PROJECT_NAME}_pgdata"
UPLOADS_VOLUME="${PROJECT_NAME}_uploads"
DATABASE_USER="${POSTGRES_USER:-transport_user}"
DATABASE_NAME="${POSTGRES_DB:-transport_test_db}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"

mkdir -p "$BACKUP_DIR"

echo "Creating PostgreSQL backup..."
docker compose exec -T database pg_dump \
    -U "$DATABASE_USER" \
    -d "$DATABASE_NAME" \
    | gzip > "$BACKUP_DIR/database-$TIMESTAMP.sql.gz"

echo "Creating uploads backup..."
docker run --rm \
    -v "$UPLOADS_VOLUME:/source:ro" \
    -v "$(realpath "$BACKUP_DIR"):/backup" \
    alpine:latest \
    tar -czf "/backup/uploads-$TIMESTAMP.tar.gz" -C /source .

sha256sum \
    "$BACKUP_DIR/database-$TIMESTAMP.sql.gz" \
    "$BACKUP_DIR/uploads-$TIMESTAMP.tar.gz" \
    > "$BACKUP_DIR/backup-$TIMESTAMP.sha256"

echo "Backup complete: $BACKUP_DIR"