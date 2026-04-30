#!/usr/bin/env bash
set -euo pipefail

KANDINSKY_CACHE_SOURCE_DIR="${KANDINSKY_CACHE_SOURCE_DIR:-./kandinsky_cache}"
KANDINSKY_CACHE_ARCHIVE_NAME="${KANDINSKY_CACHE_ARCHIVE_NAME:-gigaglavk_kandinsky_cache_v1.0_linux_amd64.tar.gz}"

if [[ ! -d "$KANDINSKY_CACHE_SOURCE_DIR" ]]; then
  echo "Kandinsky cache source directory not found: $KANDINSKY_CACHE_SOURCE_DIR" >&2
  exit 1
fi

if [[ -z "$(find "$KANDINSKY_CACHE_SOURCE_DIR" -mindepth 1 -maxdepth 1 -print -quit 2>/dev/null)" ]]; then
  echo "Kandinsky cache source directory is empty: $KANDINSKY_CACHE_SOURCE_DIR" >&2
  exit 1
fi

echo "[build_kandinsky_cache_bundle] source: $KANDINSKY_CACHE_SOURCE_DIR"
echo "[build_kandinsky_cache_bundle] archive: $KANDINSKY_CACHE_ARCHIVE_NAME"

tar -czf "$KANDINSKY_CACHE_ARCHIVE_NAME" -C "$KANDINSKY_CACHE_SOURCE_DIR" .
echo "[build_kandinsky_cache_bundle] done"
