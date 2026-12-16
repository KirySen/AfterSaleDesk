#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 || ! -f "$1" ]]; then
  echo "Usage: RESTORE_CONFIRM=YES npm run db:restore -- <backup.dump>" >&2
  exit 2
fi

if [[ "${RESTORE_CONFIRM:-}" != "YES" ]]; then
  echo "Restore replaces objects in the target database." >&2
  echo "Set RESTORE_CONFIRM=YES only after verifying the target and backup." >&2
  exit 2
fi

backup_file="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
root_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root_dir"
project="${COMPOSE_PROJECT_NAME:-aftersale-desk}"
service="${DB_SERVICE:-db}"
restore_database="${RESTORE_DATABASE:-}"

PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH" \
  docker compose -p "$project" exec -T -e "RESTORE_DATABASE=$restore_database" "$service" \
  sh -c 'pg_restore --exit-on-error --clean --if-exists --no-owner --no-acl -U "$POSTGRES_USER" -d "${RESTORE_DATABASE:-$POSTGRES_DB}"' \
  < "$backup_file"

printf 'Database restore completed into Compose service %s database %s.\n' \
  "$service" "${restore_database:-compose-default}"
