#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

APP_URL="${APP_URL:-http://127.0.0.1:8081/api/health}"
IMAGE_URL="${IMAGE_URL:-http://127.0.0.1:8091/readyz}"
WAIT_SECONDS="${WAIT_SECONDS:-120}"
POLL_INTERVAL="${POLL_INTERVAL:-5}"
BUILD_FLAG=""
SKIP_UP="false"
COMPOSE_FILES=("docker-compose.yml")
KANDINSKY_OFFLINE_MODE="false"

usage() {
  cat <<USAGE
Usage: scripts/docker-smoke-check.sh [options]

Options:
  --build                 Run 'docker compose up --build -d'
  --skip-up               Do not run 'docker compose up'; only inspect/check running stack
  --gpu                   Add docker-compose.gpu.yml override
  --models                Add docker-compose.models.yml override
  --compose-file <path>   Add custom compose override (can be repeated)
  --kandinsky-offline     Require image-service ready JSON to report ready=true for offline kandinsky runtime
  --wait-seconds <n>      Max seconds to wait for healthy services (default: ${WAIT_SECONDS})
  --app-url <url>         Health URL for app (default: ${APP_URL})
  --image-url <url>       Ready URL for image-service (default: ${IMAGE_URL})
  -h, --help              Show this help
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --build)
      BUILD_FLAG="--build"
      ;;
    --skip-up)
      SKIP_UP="true"
      ;;
    --gpu)
      COMPOSE_FILES+=("docker-compose.gpu.yml")
      ;;
    --models)
      COMPOSE_FILES+=("docker-compose.models.yml")
      ;;
    --compose-file)
      shift
      COMPOSE_FILES+=("$1")
      ;;
    --kandinsky-offline)
      KANDINSKY_OFFLINE_MODE="true"
      ;;
    --wait-seconds)
      shift
      WAIT_SECONDS="$1"
      ;;
    --app-url)
      shift
      APP_URL="$1"
      ;;
    --image-url)
      shift
      IMAGE_URL="$1"
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
  shift
done

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "Missing required command: $1" >&2
    exit 127
  }
}

need_cmd docker
need_cmd awk
need_cmd grep
need_cmd sed

if ! docker compose version >/dev/null 2>&1; then
  echo "docker compose plugin is not available" >&2
  exit 127
fi

http_status() {
  local url="$1"
  if command -v curl >/dev/null 2>&1; then
    curl -fsS -o /dev/null -w '%{http_code}' "$url" || true
    return 0
  fi
  if command -v python3 >/dev/null 2>&1; then
    python3 - "$url" <<'PY'
import sys, urllib.request
url = sys.argv[1]
try:
    with urllib.request.urlopen(url, timeout=5) as r:
        print(r.status)
except Exception:
    print(0)
PY
    return 0
  fi
  echo "Neither curl nor python3 is available for HTTP checks" >&2
  exit 127
}


http_body() {
  local url="$1"
  if command -v curl >/dev/null 2>&1; then
    curl -fsS "$url" 2>/dev/null || true
    return 0
  fi
  if command -v python3 >/dev/null 2>&1; then
    python3 - "$url" <<'PY'
import sys, urllib.request
url = sys.argv[1]
try:
    with urllib.request.urlopen(url, timeout=5) as r:
        print(r.read().decode("utf-8", errors="replace"))
except Exception:
    print("")
PY
    return 0
  fi
  echo "Neither curl nor python3 is available for HTTP checks" >&2
  exit 127
}

json_ready_true() {
  local body="$1"
  if command -v python3 >/dev/null 2>&1; then
    python3 - <<'PY' "$body"
import json, sys
body = sys.argv[1]
try:
    data = json.loads(body)
except Exception:
    print(0)
    raise SystemExit(0)
print(1 if data.get("ready") is True else 0)
PY
    return 0
  fi
  if echo "$body" | grep -q '"ready"[[:space:]]*:[[:space:]]*true'; then
    echo 1
  else
    echo 0
  fi
}

compose_cmd=(docker compose)
for file in "${COMPOSE_FILES[@]}"; do
  compose_cmd+=( -f "$file" )
done

printf 'Compose files: %s\n' "${COMPOSE_FILES[*]}"

if [[ "$SKIP_UP" != "true" ]]; then
  echo "Starting stack: ${compose_cmd[*]} up ${BUILD_FLAG} -d"
  "${compose_cmd[@]}" up ${BUILD_FLAG} -d
fi

end_ts=$(( $(date +%s) + WAIT_SECONDS ))
while :; do
  ps_out="$("${compose_cmd[@]}" ps --all 2>&1 || true)"
  echo "$ps_out"

  if echo "$ps_out" | grep -E '(Restarting|Exited|Dead)'; then
    echo "Detected non-running container state (Restarting/Exited/Dead)" >&2
    exit 1
  fi

  app_status="$(http_status "$APP_URL")"
  image_status="$(http_status "$IMAGE_URL")"
  printf 'App health HTTP status: %s\n' "$app_status"
  printf 'Image-service ready HTTP status: %s\n' "$image_status"

  if [[ "$app_status" == "200" && "$image_status" == "200" ]]; then
    if [[ "$KANDINSKY_OFFLINE_MODE" == "true" ]]; then
      image_body="$(http_body "$IMAGE_URL")"
      printf 'Image-service ready body: %s
' "$image_body"
      if [[ "$(json_ready_true "$image_body")" != "1" ]]; then
        echo "Image-service /readyz did not report ready=true in kandinsky offline mode" >&2
        exit 1
      fi
    fi
    echo "docker smoke check: OK"
    exit 0
  fi

  if [[ $(date +%s) -ge $end_ts ]]; then
    echo "Timed out waiting for stack readiness" >&2
    exit 1
  fi

  sleep "$POLL_INTERVAL"
done
