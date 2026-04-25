# План исправления проблем проекта GigaGlavk/Kandinsky

## Цель

Довести текущий deployment на Ubuntu 24.04 до стабильного тестового/закрытого серверного режима, а затем подготовить безопасный production-режим.

## P0 — немедленно, до публичного доступа

### 1. Секреты и `.env`

**Проблема:** в рабочий архив попали реальные `.env` и токены.

**Действия:**

1. Отозвать старые API-токены.
2. Выпустить новые токены.
3. Удалить реальные `.env` из git index:

```bash
git rm --cached .env 2>/dev/null || true
git rm --cached image_service/.env 2>/dev/null || true
```

4. Хранить в репозитории только `.env.example`.
5. Архив для передачи собирать через:

```bash
git archive --format=zip -o gigaglavk_clean.zip HEAD
```

**Критерий готовности:** `git status --short` не показывает `.env`, токены отсутствуют в репозитории и архивах.

---

### 2. Ollama/LLM connectivity и автоматический прогрев

**Проблема:** первая генерация может падать или зависать из-за холодной загрузки модели Ollama; в логах уже были `fetch failed`, `timeout_llm_http_90000ms`, worker timeout.

**Действия:**

1. Использовать OpenAI-compatible endpoint Ollama:

```env
LLM_BASE_URL=http://host.docker.internal:11434/v1
LLM_CHAT_PATH=/chat/completions
LLM_MODEL=qwen2.5:3b
LLM_PROTOCOL=openai
```

2. Включить прогрев:

```env
OLLAMA_WARMUP_ON_START=true
OLLAMA_WARMUP_TIMEOUT_MS=120000
OLLAMA_WARMUP_MAX_TOKENS=8
```

3. Проверить из контейнера app:

```bash
docker exec -it gigaglavk_app sh -lc 'curl -fsS http://host.docker.internal:11434/v1/models && echo'
```

4. Проверить API прогрева:

```bash
curl -fsS http://127.0.0.1:8081/api/ollama/warmup/status | jq .
curl -fsS -X POST http://127.0.0.1:8081/api/ollama/warmup \
  -H 'Content-Type: application/json' \
  -d '{"mode":"manual"}' | jq .
```

**Критерий готовности:** `/api/health` показывает `ollamaWarmup.warmupDone=true`, первая пользовательская генерация не тратит время на холодную загрузку модели.

---

### 3. RAG model path

**Проблема:** `.env.example` раньше указывал `/opt/models/...`, а Docker preload использует `/app/models/...`.

**Действия:**

```env
RAG_EMBEDDING_PROVIDER=sentence_transformers
RAG_EMBEDDING_MODEL=/app/models/paraphrase-multilingual-MiniLM-L12-v2
```

Пересборка:

```bash
PRELOAD_EMBEDDING_MODEL=true docker compose -f docker-compose.build.yml build app
docker compose up -d --build
```

**Критерий готовности:** RAG не уходит в fallback из-за `model not found`.

---

### 4. Закрыть image-service наружу

**Проблема:** image-service публикует `8091:8091`; если сервер доступен из интернета, endpoint генерации изображений открыт без auth.

**Действия для тестового закрытого сервера:**

```yaml
ports:
  - "127.0.0.1:8091:8091"
```

**Действия для production:** убрать `ports` и оставить только внутренний Docker network:

```yaml
expose:
  - "8091"
```

**Критерий готовности:** снаружи сервера порт 8091 недоступен.

---

### 5. Multi-user access

**Проблема:** `x-user-id`, query `userId` и body `userId` можно подделать.

**Минимальный безопасный патч:**

1. При создании job генерировать `accessToken`.
2. Для `/status`, `/download`, `/cancel` требовать `requestId + accessToken`.
3. Проверять токен через HMAC:

```text
HMAC(APP_SECRET, requestId + ':' + ownerId + ':' + createdAt)
```

**Production-вариант:** JWT/session cookie/reverse-proxy auth.

**Критерий готовности:** чужой `userId` не даёт доступ к чужому job.

---

## P1 — стабилизация runtime

### 6. Worker timeout

**Проблема:** генерация с LLM+RAG+image может занимать больше текущего лимита.

**Действия:**

```env
LLM_TIMEOUT_MS=600000
LLM_MAX_RETRIES=2
GENERATION_WORKER_TIMEOUT_MS=1800000
GENERATION_WORKER_CONCURRENCY=1
```

**Критерий готовности:** длинная генерация завершается job status `completed`, а не `failed/interrupted`.

---

### 7. Healthcheck image-service

**Проблема:** HTTP 200 от `/readyz` не всегда означает реальную готовность модели.

**Действия:** проверять JSON `ready === true`, а не только status code.

**Критерий готовности:** container health становится `healthy` только после фактической готовности сервиса.

---

### 8. Upload hardening

**Проблема:** есть limits, но нет строгого whitelist по расширениям/mime/magic bytes.

**Действия:**

1. Разрешить только нужные форматы: `.pdf`, `.txt`, `.md`, `.docx`, `.csv`, `.json`.
2. Добавить MIME/magic-byte проверку.
3. На reverse proxy поставить `client_max_body_size`.

**Критерий готовности:** исполняемые/опасные файлы не принимаются upload endpoint'ом.

---

## P2 — production hardening

### 9. TLS verify

Для теста `LLM_VERIFY_SSL=false` допустим, но не должен попадать в production. Следующий production-патч должен убрать глобальное изменение `NODE_TLS_REJECT_UNAUTHORIZED=0` и заменить его на scoped HTTPS agent для конкретного LLM-клиента.

### 10. Dependency update

Планово обновить `multer` до 2.x и прогнать upload-тесты.

### 11. Clean release artifact

Собирать релиз только из tracked files, не zip'ом всей рабочей директории.

### 12. Observability

Минимум:

- structured JSON logs уже есть;
- добавить request id в HTTP logs;
- добавить отдельные события: `llm_request_started`, `llm_request_completed`, `llm_request_failed`, `worker_timeout`, `rag_backend_selected`;
- по необходимости добавить Prometheus/Grafana/Sentry.
