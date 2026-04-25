#!/usr/bin/env bash
set -euo pipefail

STACK_ARCHIVE_PATH="${1:-gigaglavk_offline_stack_v1.0_linux_amd64.tar.gz}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.offline.yml}"
KANDINSKY_WEIGHTS_MODE="${KANDINSKY_WEIGHTS_MODE:-baked}"
KANDINSKY_CACHE_BUNDLE_ENABLED="${KANDINSKY_CACHE_BUNDLE_ENABLED:-auto}"
KANDINSKY_CACHE_ARCHIVE_PATH="${KANDINSKY_CACHE_ARCHIVE_PATH:-}"
KANDINSKY_CACHE_VOLUME_NAME="${KANDINSKY_CACHE_VOLUME_NAME:-kandinsky_cache}"

if [[ ! -f "$STACK_ARCHIVE_PATH" ]]; then
  echo "Archive not found: $STACK_ARCHIVE_PATH" >&2
  exit 1
fi

if [[ "$KANDINSKY_CACHE_BUNDLE_ENABLED" == "auto" ]]; then
  if [[ "$KANDINSKY_WEIGHTS_MODE" == "external-cache" ]]; then
    KANDINSKY_CACHE_BUNDLE_ENABLED="true"
  else
    KANDINSKY_CACHE_BUNDLE_ENABLED="false"
  fi
fi

echo "[load_offline_image] loading stack archive: $STACK_ARCHIVE_PATH"
gunzip -c "$STACK_ARCHIVE_PATH" | docker image load

if [[ "$KANDINSKY_CACHE_BUNDLE_ENABLED" == "true" ]]; then
  if [[ -z "$KANDINSKY_CACHE_ARCHIVE_PATH" ]]; then
    inferred="$(dirname "$STACK_ARCHIVE_PATH")/gigaglavk_kandinsky_cache_v1.0_linux_amd64.tar.gz"
    if [[ -f "$inferred" ]]; then
      KANDINSKY_CACHE_ARCHIVE_PATH="$inferred"
    else
      echo "Kandinsky cache bundle required for external-cache mode but not found." >&2
      echo "Set KANDINSKY_CACHE_ARCHIVE_PATH or place bundle next to stack archive." >&2
      exit 1
    fi
  fi

  KANDINSKY_CACHE_ARCHIVE_PATH="$KANDINSKY_CACHE_ARCHIVE_PATH"   KANDINSKY_CACHE_VOLUME_NAME="$KANDINSKY_CACHE_VOLUME_NAME"     ./scripts/load_kandinsky_cache_bundle.sh
fi

echo "[load_offline_image] starting compose without rebuild"
docker compose -f "$COMPOSE_FILE" up -d --no-build
docker compose -f "$COMPOSE_FILE" ps
