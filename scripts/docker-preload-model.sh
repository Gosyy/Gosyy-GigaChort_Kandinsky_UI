#!/usr/bin/env bash
set -euo pipefail
mkdir -p /app/models
if [ "${PRELOAD_EMBEDDING_MODEL:-false}" != "true" ]; then
  echo 'skip embedding preload'
  exit 0
fi
python - <<'PY'
from sentence_transformers import SentenceTransformer
import os
model = SentenceTransformer(os.environ.get('MODEL_REPO', 'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2'))
model.save('/app/models/paraphrase-multilingual-MiniLM-L12-v2')
print('saved local model')
PY
