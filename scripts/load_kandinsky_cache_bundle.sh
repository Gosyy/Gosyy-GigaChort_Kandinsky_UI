#!/usr/bin/env bash
set -euo pipefail

KANDINSKY_CACHE_ARCHIVE_PATH="${KANDINSKY_CACHE_ARCHIVE_PATH:-gigaglavk_kandinsky_cache_v1.0_linux_amd64.tar.gz}"
KANDINSKY_CACHE_VOLUME_NAME="${KANDINSKY_CACHE_VOLUME_NAME:-kandinsky_cache}"
SEED_IMAGE="${SEED_IMAGE:-busybox:1.36}"

if [[ ! -f "$KANDINSKY_CACHE_ARCHIVE_PATH" ]]; then
  echo "Kandinsky cache archive not found: $KANDINSKY_CACHE_ARCHIVE_PATH" >&2
  exit 1
fi

echo "[load_kandinsky_cache_bundle] creating volume: $KANDINSKY_CACHE_VOLUME_NAME"
docker volume create "$KANDINSKY_CACHE_VOLUME_NAME" >/dev/null

echo "[load_kandinsky_cache_bundle] extracting archive into volume"
cat "$KANDINSKY_CACHE_ARCHIVE_PATH" | docker run --rm -i   -v "$KANDINSKY_CACHE_VOLUME_NAME:/target"   "$SEED_IMAGE" sh -c 'mkdir -p /target && tar -xzf - -C /target'

echo "[load_kandinsky_cache_bundle] done"
