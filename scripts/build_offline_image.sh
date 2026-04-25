#!/usr/bin/env bash
set -euo pipefail

APP_IMAGE_NAME="${APP_IMAGE_NAME:-gigaglavk/app:offline-v1.0}"
IMAGE_SERVICE_IMAGE_NAME="${IMAGE_SERVICE_IMAGE_NAME:-gigaglavk/image-service:offline-v1.0}"
PLATFORM="${PLATFORM:-linux/amd64}"
STACK_ARCHIVE_NAME="${STACK_ARCHIVE_NAME:-gigaglavk_offline_stack_v1.0_linux_amd64.tar.gz}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.build.yml}"
KANDINSKY_WEIGHTS_MODE="${KANDINSKY_WEIGHTS_MODE:-baked}"
KANDINSKY_CACHE_BUNDLE_ENABLED="${KANDINSKY_CACHE_BUNDLE_ENABLED:-auto}"
KANDINSKY_CACHE_SOURCE_DIR="${KANDINSKY_CACHE_SOURCE_DIR:-./kandinsky_cache}"
KANDINSKY_CACHE_ARCHIVE_NAME="${KANDINSKY_CACHE_ARCHIVE_NAME:-gigaglavk_kandinsky_cache_v1.0_linux_amd64.tar.gz}"

if [[ "$KANDINSKY_CACHE_BUNDLE_ENABLED" == "auto" ]]; then
  if [[ "$KANDINSKY_WEIGHTS_MODE" == "external-cache" ]]; then
    KANDINSKY_CACHE_BUNDLE_ENABLED="true"
  else
    KANDINSKY_CACHE_BUNDLE_ENABLED="false"
  fi
fi

export APP_IMAGE_NAME
export IMAGE_SERVICE_IMAGE_NAME
export PLATFORM
export KANDINSKY_WEIGHTS_MODE

echo "[build_offline_image] compose file: $COMPOSE_FILE"
echo "[build_offline_image] app image: $APP_IMAGE_NAME"
echo "[build_offline_image] image-service image: $IMAGE_SERVICE_IMAGE_NAME"
echo "[build_offline_image] weights mode: $KANDINSKY_WEIGHTS_MODE"

docker compose -f "$COMPOSE_FILE" build app image-service

tmp_archive="${STACK_ARCHIVE_NAME%.gz}"
docker image save -o "$tmp_archive" "$APP_IMAGE_NAME" "$IMAGE_SERVICE_IMAGE_NAME"
gzip -f "$tmp_archive"
echo "[build_offline_image] stack archive ready: $STACK_ARCHIVE_NAME"

if [[ "$KANDINSKY_CACHE_BUNDLE_ENABLED" == "true" ]]; then
  echo "[build_offline_image] external-cache mode detected, bundling Kandinsky cache"
  KANDINSKY_CACHE_SOURCE_DIR="$KANDINSKY_CACHE_SOURCE_DIR"   KANDINSKY_CACHE_ARCHIVE_NAME="$KANDINSKY_CACHE_ARCHIVE_NAME"     ./scripts/build_kandinsky_cache_bundle.sh
  echo "[build_offline_image] cache bundle ready: $KANDINSKY_CACHE_ARCHIVE_NAME"
fi
