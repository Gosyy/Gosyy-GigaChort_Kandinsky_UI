#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PYTHONPATH="${PYTHONPATH:-}:$PWD"
uvicorn image_service.app:create_app --factory --host 0.0.0.0 --port 8000
