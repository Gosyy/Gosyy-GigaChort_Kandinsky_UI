# Dockerfile
# ---------------------------------------------
# Репродуцируемая offline-сборка под целевые runtime:
# - Node.js 20
# - Python 3.10
#
# Python-зависимости и venv собираются в отдельном stage на python:3.10,
# затем runtime переносится в node:20 image.

FROM python:3.10-slim-bookworm AS pydeps

WORKDIR /opt/build
COPY requirements-rag.txt ./
RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:/usr/local/bin:$PATH"
RUN pip install --upgrade pip && pip install --no-cache-dir -r requirements-rag.txt

FROM node:20-bookworm-slim

ARG MODEL_REPO=sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2
ARG PRELOAD_EMBEDDING_MODEL=false
ARG APP_PORT=8081

RUN apt-get update && apt-get install -y --no-install-recommends \
    poppler-utils \
    unzip \
    ca-certificates \
    libgomp1 \
 && rm -rf /var/lib/apt/lists/*

COPY --from=pydeps /usr/local /usr/local
COPY --from=pydeps /opt/venv /opt/venv

WORKDIR /app
ENV PATH="/opt/venv/bin:/usr/local/bin:$PATH"
ENV PYTHONUNBUFFERED=1
ENV LLM_FORCE_NO_TOOLS=true

COPY package.json package-lock.json ./
RUN npm config set fund false && \
    npm config set audit false && \
    npm config set registry https://registry.npmjs.org/ && \
    npm config set fetch-retries 5 && \
    npm config set fetch-retry-mintimeout 20000 && \
    npm config set fetch-retry-maxtimeout 120000 && \
    npm cache clean --force && \
    npm install --omit=dev --no-audit --no-fund --legacy-peer-deps --loglevel=warn && \
    node -e "console.log('express=', require.resolve('express')); console.log('multer=', require.resolve('multer')); console.log('pptxgenjs=', require.resolve('pptxgenjs')); console.log('sharp=', require.resolve('sharp'))"


COPY requirements-rag.txt ./
COPY assets ./assets
COPY public ./public
COPY scripts ./scripts
COPY tests ./tests
COPY server.js ./
COPY job-manager.js ./
COPY logger.js ./
COPY config.js ./
COPY deck-helpers.js ./
COPY presentation-layout.js ./
COPY required-sections.js ./
COPY progress-tracker.js ./
COPY rag-policy.js ./
COPY generation-worker.js ./
COPY generator.js ./
COPY generate-from-topic.mjs ./
COPY rag.js ./
COPY rag_embedder.py ./
COPY request-options.js ./
COPY generation-options.js ./
COPY sample-input.json ./
COPY README.md ./
COPY SERVICE_GUIDE.md ./
COPY DEPLOY_OFFLINE.md ./
COPY .env.example ./
COPY .nvmrc ./
COPY .python-version ./
COPY image-selection-policy.js ./
COPY image-prompt-builder.js ./
COPY image-provider-kandinsky.js ./
COPY image-provider.js ./
COPY image-postprocess.js ./
COPY image-orchestrator.js ./
COPY ollama-warmup.js ./
COPY image-warmup.js ./
COPY image-cache.js ./
COPY multi-user-policy.js ./
COPY image-global-semaphore.js ./

COPY scripts/docker-preload-model.sh /tmp/docker-preload-model.sh
ENV HF_HOME=/opt/hf-cache
ENV MODEL_REPO=${MODEL_REPO}
# Важно: preload embedding-модели должен выполняться online,
# иначе чистая сборка с PRELOAD_EMBEDDING_MODEL=true гарантированно упадёт.
RUN chmod +x /tmp/docker-preload-model.sh &&     HF_HUB_OFFLINE=0 TRANSFORMERS_OFFLINE=0 /tmp/docker-preload-model.sh

# Runtime контейнера после сборки работает в offline-режиме.
ENV HF_HUB_OFFLINE=1
ENV TRANSFORMERS_OFFLINE=1
ENV PORT=${APP_PORT}
ENV RAG_EMBEDDING_MODEL=/app/models/paraphrase-multilingual-MiniLM-L12-v2
ENV RAG_EMBEDDING_PROVIDER=sentence_transformers

RUN mkdir -p /app/outputs /app/uploads /app/models

EXPOSE 8081

CMD ["npm", "start"]
