#!/usr/bin/env bash
set -euo pipefail

root_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root_dir"

backup_dir="${BACKUP_DIR:-$root_dir/backups}"
project="${COMPOSE_PROJECT_NAME:-aftersale-desk}"
service="${DB_SERVICE:-db}"
timestamp="$(date -u '+%Y%m%dT%H%M%SZ')"
backup_file="$backup_dir/aftersale-$timestamp.dump"

mkdir -p "$backup_dir"
umask 077

PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH" \
  docker compose -p "$project" exec -T "$service" \
  sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' \
  > "$backup_file"

shasum -a 256 "$backup_file" > "$backup_file.sha256"
printf 'Database backup created: %s\n' "$backup_file"
