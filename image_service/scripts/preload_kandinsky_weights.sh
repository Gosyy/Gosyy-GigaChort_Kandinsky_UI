#!/usr/bin/env bash
set -euo pipefail

python -m image_service.scripts.preload_kandinsky_weights "$@"
