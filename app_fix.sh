#!/usr/bin/env bash
set -euo pipefail

# Temporary hotfix for a broken app image where /app/node_modules is present
# but dependencies like express cannot be resolved.
#
# What it does:
# 1) Stops the compose stack
# 2) Creates a temporary container from the current app image
# 3) Reinstalls runtime dependencies with npm ci --omit=dev inside that container
# 4) Verifies that express resolves correctly
# 5) Commits the fixed writable layer back into the same image tag
# 6) Starts the stack again without rebuilding
#
# Usage:
#   chmod +x app_fix.sh
#   ./app_fix.sh
#
# Optional env vars:
#   APP_IMAGE_NAME=gigaglavk/app:node20-py310
#   FIX_CONTAINER_NAME=gigaglavk_app_fix
#   COMPOSE_FILES="docker-compose.yml"

APP_IMAGE_NAME="${APP_IMAGE_NAME:-gigaglavk/app:node20-py310}"
FIX_CONTAINER_NAME="${FIX_CONTAINER_NAME:-gigaglavk_app_fix}"
COMPOSE_FILES="${COMPOSE_FILES:-docker-compose.yml}"

run_compose() {
  docker compose $(for f in ${COMPOSE_FILES}; do printf ' -f %q' "$f"; done) "$@"
}

echo "[app_fix] stopping compose stack"
run_compose down || true

echo "[app_fix] removing old temp container if present"
docker rm -f "$FIX_CONTAINER_NAME" >/dev/null 2>&1 || true

echo "[app_fix] creating temp container from $APP_IMAGE_NAME"
docker create --name "$FIX_CONTAINER_NAME" --entrypoint sh "$APP_IMAGE_NAME" -lc "sleep infinity" >/dev/null

echo "[app_fix] starting temp container"
docker start "$FIX_CONTAINER_NAME" >/dev/null

echo "[app_fix] reinstalling runtime dependencies inside /app"
docker exec "$FIX_CONTAINER_NAME" sh -lc 'cd /app && rm -rf node_modules && npm ci --omit=dev'

echo "[app_fix] verifying express resolution"
docker exec "$FIX_CONTAINER_NAME" sh -lc 'node -e "console.log(require.resolve(\"express\"))"'

echo "[app_fix] committing temp container back into image tag $APP_IMAGE_NAME"
docker commit "$FIX_CONTAINER_NAME" "$APP_IMAGE_NAME" >/dev/null

echo "[app_fix] cleaning temp container"
docker rm -f "$FIX_CONTAINER_NAME" >/dev/null

echo "[app_fix] starting compose stack without rebuild"
run_compose up -d --no-build

echo "[app_fix] compose status"
run_compose ps

echo "[app_fix] health probe"
set +e
curl -fsS http://127.0.0.1:8081/api/health || true
set -e

echo
echo "[app_fix] done"
