# GigaGlavk / ГигаГлавк

GigaGlavk — многопользовательский генератор презентаций на **Node 20** и **Python 3.10**, который строит `.pptx`-презентации по свободному запросу пользователя, опционально использует **RAG** по загруженным документам и умеет добавлять изображения на слайды через отдельный **Kandinsky image-service**.

Проект состоит из двух сервисов:

- **app** — основной Node.js 20 сервис презентаций;
- **image-service** — отдельный Python 3.10 сервис генерации изображений.

Поддерживаются режимы:
- локальный запуск;
- GPU-режим для реального Kandinsky 5;
- self-contained offline deployment;
- многопользовательский режим с ownership checks и лимитами.

---

## 1. Обязательные версии окружения

**Правило проекта:**

- **Node.js 20.x**
- **Python 3.10.x**

В репозитории уже добавлены:

- `.nvmrc` → `20`
- `.node-version` → `20`
- `.python-version` → `3.10`
- Dockerfile для app на Node 20 + Python 3.10
- Dockerfile для `image_service` на Python 3.10

Перед локальной установкой зависимостей выполните runtime-preflight из `LOCAL_ENVIRONMENT.md`:

```bash
nvm use 20
python3.10 -m venv .venv
source .venv/bin/activate
npm run check:runtime
```

`npm ci` дополнительно запускает Node-only preinstall-проверку, поэтому установка под Node 21/22 должна завершаться ошибкой до установки зависимостей.

---

## 2. Концепция проекта

Пользователь задаёт тему, число слайдов, служебные поля титула и при необходимости загружает документы. Система:

1. разбирает запрос и параметры генерации;
2. строит outline презентации через LLM;
3. при необходимости использует RAG по загруженным документам;
4. генерирует содержимое слайдов;
5. при включённых изображениях выбирает нужные слайды;
6. строит отдельный `imagePrompt` для каждого выбранного слайда;
7. вызывает внешний Kandinsky image-service;
8. нормализует изображения через `sharp` под фиксированные `imageBox` координаты;
9. собирает итоговый `.pptx`.

Pipeline изображений:

`slide text -> image prompt per slide -> Kandinsky -> sharp normalization -> insert via fixed imageBox coordinates`

---

## 3. Поддерживаемые режимы изображений

На UI доступны:

- чекбокс **«Добавлять изображения на слайды»**;
- селектор стиля:
  - **Реалистичный editorial**
  - **Чистая корпоративная иллюстрация**
- селектор покрытия:
  - **Картинки на все содержательные**
  - **Картинки только на ключевые**

---

## 4. Общая архитектура

```mermaid
flowchart LR
    UI[Web UI] --> APP[Node.js 20 app]
    APP --> QUEUE[Job manager / worker queue]
    QUEUE --> LLM[HTTP LLM adapter]
    QUEUE --> RAG[RAG + embeddings]
    QUEUE --> IMGSEL[Image selection policy]
    IMGSEL --> PROMPT[Image prompt builder]
    PROMPT --> IMGSVC[Python 3.10 Kandinsky image-service]
    IMGSVC --> NORM[sharp normalization]
    NORM --> PPTX[PPTX generator]
    PPTX --> OUT[outputs/*.pptx]
```

### 4.1. Основной Node-сервис
Отвечает за:
- UI и HTTP API;
- загрузку файлов;
- очередь задач и worker lifecycle;
- RAG и интеграцию с LLM;
- прогресс и статусы;
- ownership checks;
- сборку PPTX.

### 4.2. Python image-service
Отвечает за:
- health/readiness;
- warmup модели;
- mock режим;
- `kandinsky5` режим;
- генерацию изображений по HTTP.

### 4.3. Диагностика
Для каждой job сохраняются:
- `job.json`
- `images-summary.json`
- `image-diagnostics.json`
- `image-selection-diagnostics.json`
- debug-артефакты outline/deck при необходимости.

---

## 5. Структура проекта

Ключевые файлы и каталоги:

- `server.js` — основной HTTP-сервис
- `job-manager.js` — очередь задач и lifecycle
- `generation-worker.js` — отдельный worker/process queue
- `generate-from-topic.mjs` — основной pipeline генерации
- `generator.js` — сборка PPTX
- `presentation-layout.js` — фиксированные координаты layout
- `rag.js` / `rag-policy.js` — RAG и политики ограничений
- `image-prompt-builder.js` — генерация image prompt
- `image-selection-policy.js` — выбор слайдов под изображения
- `image-provider*.js` — Node adapter к image-service
- `image-postprocess.js` — `sharp`-нормализация
- `image-orchestrator.js` — image pipeline внутри worker
- `image-warmup.js` — startup/manual warmup image-service
- `image-cache.js` — cache изображений
- `multi-user-policy.js` — multi-user ограничения и ownership
- `image-global-semaphore.js` — файловый глобальный semaphore
- `image_service/` — отдельный Python сервис
- `scripts/` — build/deploy/cleanup/smoke-check scripts
- `tests/` и `tests_py/` — тесты Node и Python

---

## 6. Переменные окружения

### 6.1. Основной сервис (`.env`)
Минимально важные:
- `PORT`
- `LLM_BASE_URL`
- `LLM_MODEL`
- `EMBED_BASE_URL`
- `EMBED_MODEL`
- `IMAGE_PROVIDER`
- `IMAGE_SERVER_URL`
- `IMAGE_ENABLED_DEFAULT`
- `IMAGE_STYLE_DEFAULT`
- `IMAGE_SELECTION_DEFAULT`
- `IMAGE_CACHE_ENABLED`
- `MULTI_USER_ENABLED`
- `MULTI_USER_SESSION_SECRET`
- `MULTI_USER_SESSION_COOKIE_NAME`
- `MULTI_USER_SESSION_COOKIE_SECURE`
- `MULTI_USER_TRUST_PROXY_HEADERS`
- `MULTI_USER_TRUST_QUERY_IDENTITY`
- `MULTI_USER_TRUST_BODY_IDENTITY`
- `ADMIN_ENDPOINTS_ENABLED`
- `ADMIN_ENDPOINTS_LOCAL_ONLY`
- `ADMIN_API_TOKEN`
- `ADMIN_ENDPOINTS_RATE_LIMIT_MAX`
- `MAX_ACTIVE_JOBS_PER_USER`


### 6.1.1. Secrets preflight

Перед публикацией локального/intranet-релиза запустите проверку секретов:

```bash
npm run check:secrets
npm run check:secrets:strict
```

`check:secrets` допускает локальный dev-режим с предупреждениями. `check:secrets:strict` завершает процесс ошибкой, если обнаружены небезопасные настройки: отсутствует `MULTI_USER_SESSION_SECRET`, включены query/body identity overrides, либо admin endpoints открыты не только на loopback без `ADMIN_API_TOKEN`.

### 6.1.1. Multi-user ownership

По умолчанию ownership задач привязан к server-issued signed cookie `ggc_session`. Клиент больше не передаёт `userId` и `sessionId` через FormData или query string, поэтому ссылки статуса, отмены и скачивания не содержат пользовательских идентификаторов.

Рекомендуется явно задать постоянный секрет для локального/intranet deployment:

```bash
MULTI_USER_SESSION_SECRET=<long-random-secret>
```

Legacy-идентификация через `x-user-id`, query/body `userId` отключена по умолчанию. Включайте её только за доверенным reverse proxy или для контролируемых тестовых сценариев:

```bash
MULTI_USER_TRUST_PROXY_HEADERS=true
MULTI_USER_TRUST_QUERY_IDENTITY=false
MULTI_USER_TRUST_BODY_IDENTITY=false
```


### 6.1.1. Safe runtime logging

Runtime logs, `/api/health`, and diagnostics must never expose raw session secrets. `JobManager.metrics()` returns only redacted multi-user settings such as `sessionSecret: "(set)"`. If a secret appears in logs, rotate it immediately and apply the redaction patch.

### 6.1.2. Operator diagnostics bundle

Для локального аудита перед публикацией патча или релиза можно собрать диагностический JSON без раскрытия секретов:

```bash
npm run diagnostics
```

Команда сохраняет файл в `outputs/_diagnostics/diagnostics-*.json` и включает:

- безопасный runtime/config snapshot;
- версии Node/Python и сведения о платформе;
- проверку наличия и доступности ключевых директорий;
- краткую сводку последних job из `outputs/*/job.json`;
- наличие важных env-переменных без значений секретов;
- предупреждения по failed jobs, runtime и небезопасным настройкам.

Для вывода в stdout вместо файла:

```bash
npm run diagnostics:stdout
```


### 6.1.3. Warmup/admin endpoints

Manual warmup endpoints запускают дорогие операции: загрузку image-service/Kandinsky и прогрев LLM/Ollama. Поэтому `POST /api/image/warmup` и `POST /api/ollama/warmup` защищены отдельным admin guard.

Без дополнительной настройки эти endpoints доступны только с loopback-адресов (`127.0.0.1` / `localhost`) и ограничены rate limit. Для доступа через intranet/reverse proxy задайте постоянный токен:

```bash
ADMIN_ENDPOINTS_ENABLED=true
ADMIN_ENDPOINTS_LOCAL_ONLY=true
ADMIN_API_TOKEN=<long-random-admin-token>
ADMIN_ENDPOINTS_RATE_LIMIT_WINDOW_MS=60000
ADMIN_ENDPOINTS_RATE_LIMIT_MAX=10
```

Запуск с токеном:

```bash
curl -X POST http://127.0.0.1:8081/api/image/warmup \
  -H "Authorization: Bearer $ADMIN_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"mode":"manual"}'
```

Отключить ручные admin endpoints полностью:

```bash
ADMIN_ENDPOINTS_ENABLED=false
```

### 6.2. Image service (`image_service/.env`)
Минимально важные:
- `KANDINSKY_PROVIDER_MODE=mock|kandinsky5`
- `KANDINSKY_HOST`
- `KANDINSKY_PORT`
- `KANDINSKY_OUTPUT_DIR`
- `KANDINSKY_MODEL_CONFIG`
- `KANDINSKY_DEVICE`

**Важно:** `image_service/.env.example` — только шаблон. Для runtime compose и локального запуска используйте `image_service/.env`.

---

## 7. Compose-режимы

В проекте используются отдельные compose-файлы под разные сценарии:

- `docker-compose.yml` — базовый локальный стек `app + image-service`;
- `docker-compose.gpu.yml` — override для реального `kandinsky5` на GPU-хосте;
- `docker-compose.models.yml` — override для осознанного bind-mount `/app/models`;
- `docker-compose.offline.yml` — self-contained runtime без `build`, только из локально загруженных image;
- `docker-compose.build.yml` — build-контур для подготовки offline image архива.

### 7.1. Базовый локальный запуск
```bash
cp .env.example .env
cp image_service/.env.example image_service/.env
docker compose up --build -d
```

### 7.2. Реальный Kandinsky 5 на GPU
```bash
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up --build -d
```

### 7.3. Внешний bind-mount моделей
Используйте только если вы **осознанно** хотите внешний каталог моделей:
```bash
docker compose -f docker-compose.yml -f docker-compose.models.yml up -d
```

### 7.4. Offline runtime
После загрузки заранее подготовленных image:
```bash
docker compose -f docker-compose.offline.yml up -d

`docker-compose.offline.yml` теперь по умолчанию запускает `image-service` в режиме `kandinsky5` с `KANDINSKY_WEIGHTS_MODE=baked`, `KANDINSKY_OFFLINE_RUNTIME=true`, `HF_HUB_OFFLINE=1` и `TRANSFORMERS_OFFLINE=1`.
```

---

## 8. Self-contained offline deployment

### 8.1. На online build-машине
```bash
cp .env.example .env
cp image_service/.env.example image_service/.env
./scripts/build_offline_image.sh
```

Результат: архив стека `gigaglavk_offline_stack_v1.0_linux_amd64.tar.gz` с **двумя образами**:
- `gigaglavk/app:offline-v1.0`
- `gigaglavk/image-service:offline-v1.0`

Если используется `KANDINSKY_WEIGHTS_MODE=external-cache`, дополнительно собирается bundle `gigaglavk_kandinsky_cache_v1.0_linux_amd64.tar.gz` через `scripts/build_kandinsky_cache_bundle.sh` (скрипт вызывается автоматически из `build_offline_image.sh` в режиме `external-cache`).

### 8.2. На offline runtime-машине
```bash
mkdir -p outputs uploads
./scripts/load_offline_image.sh gigaglavk_offline_stack_v1.0_linux_amd64.tar.gz

# Для external-cache режима рядом должен лежать
# gigaglavk_kandinsky_cache_v1.0_linux_amd64.tar.gz
# или нужно передать KANDINSKY_CACHE_ARCHIVE_PATH.
```

Затем:
```bash
docker compose -f docker-compose.offline.yml up -d

`docker-compose.offline.yml` теперь по умолчанию запускает `image-service` в режиме `kandinsky5` с `KANDINSKY_WEIGHTS_MODE=baked`, `KANDINSKY_OFFLINE_RUNTIME=true`, `HF_HUB_OFFLINE=1` и `TRANSFORMERS_OFFLINE=1`.
```

### 8.3. Почему offline build раньше мог ломаться
Если включить `PRELOAD_EMBEDDING_MODEL=true`, embedding preload должен выполняться **online** во время build. В проекте это уже исправлено:
- на preload-шаге принудительно используются `HF_HUB_OFFLINE=0` и `TRANSFORMERS_OFFLINE=0`;
- после preload runtime переводится в `HF_HUB_OFFLINE=1` и `TRANSFORMERS_OFFLINE=1`.

---

## 9. Важно: не перекрывайте `/app/models` пустым bind-mount

В базовом runtime-сценарии `docker-compose.yml` **не** монтирует `./models:/app/models`. Это обязательное условие для self-contained/offline образа: предзагруженная embedding-модель хранится внутри image, и пустой host bind-mount может скрыть её содержимое.

Если нужен внешний каталог моделей, используйте только `docker-compose.models.yml`.

---

## 10. Image-service: mock vs kandinsky5

### 10.1. Mock режим
Используется для:
- локальной разработки;
- тестов;
- end-to-end проверки без GPU.

### 10.2. Реальный `kandinsky5` режим
Сервис работает в **fail-fast** режиме:
- если `KANDINSKY_PROVIDER_MODE=kandinsky5`, но не установлены обязательные зависимости (`torch`, `kandinsky`) или не найден `KANDINSKY_MODEL_CONFIG`, сервис не считается готовым;
- ошибка отражается в `/healthz` и `/readyz` в поле `startupError`.

### 10.3. Структура зависимостей
- `image_service/requirements.txt` — лёгкий базовый профиль для API и `mock` режима;
- `image_service/requirements-kandinsky.txt` — дополнительный профиль для подготовки real `kandinsky5` runtime.

### 10.4. Как устроен Dockerfile image-service
`image_service/Dockerfile` поддерживает build-arg:
```bash
docker build -f image_service/Dockerfile   --build-arg KANDINSKY_RUNTIME_PROFILE=mock   -t gigaglavk/image-service:py310 .
```

Для структуры под real runtime:
```bash
docker build -f image_service/Dockerfile   --build-arg KANDINSKY_RUNTIME_PROFILE=kandinsky5   --build-arg KANDINSKY_REPO_URL=https://github.com/kandinskylab/kandinsky-5.git   --build-arg KANDINSKY_REPO_REF=main   -t gigaglavk/image-service:kandinsky5 .
```

В профиле `kandinsky5` Dockerfile:
- клонирует официальный репозиторий `kandinskylab/kandinsky-5`;
- ставит его `requirements.txt`;
- добавляет repo в `PYTHONPATH`.

---

## 11. Docker runtime smoke-check

После локального запуска или загрузки offline image рекомендуется прогнать быстрый runtime smoke-check:

```bash
./scripts/docker-smoke-check.sh --skip-up
```

Если стек ещё не поднят и на машине доступен Docker Compose plugin:

```bash
./scripts/docker-smoke-check.sh --build
```

Smoke-check:
- проверяет `docker compose ps --all`;
- ловит `Restarting`, `Exited`, `Dead`;
- проверяет `app` через `http://127.0.0.1:8081/api/health`;
- проверяет `image-service` через `http://127.0.0.1:8091/readyz`.

---

## 12. Установка и запуск через npm / venv

### 12.1. App
```bash
nvm use 20 || true
npm ci
cp .env.example .env
npm start
```

### 12.2. Image service
```bash
python3.10 -m venv .venv-image-service
source .venv-image-service/bin/activate
pip install -r image_service/requirements.txt
cp image_service/.env.example image_service/.env
uvicorn image_service.app:create_app --factory --host 0.0.0.0 --port 8091
```

---

## 13. Итоговая схема развёртывания по серверам

### Вариант A. Всё на одной машине
- `app` и `image-service` живут в одном compose-стеке.

### Вариант B. App и image-service на разных серверах
- `app` работает на Node-хосте;
- `image-service` работает на GPU-хосте;
- `IMAGE_SERVER_URL` указывает на внешний Kandinsky service.

### Вариант C. Offline runtime
- build выполняется на online-машине;
- образы экспортируются;
- на offline-машине загружаются локально и поднимаются через `docker-compose.offline.yml`.

---

## 14. Типовые ошибки и как их избежать

### 14.1. Контейнер ушёл в `restart loop`
Проверьте:
- `./scripts/docker-smoke-check.sh --skip-up`
- `docker compose ps --all`
- `docker logs <container>`

### 14.2. Embedding preload ломается при build
Причина: offline-флаги HF включены слишком рано. В проекте это уже исправлено, но если будете менять Dockerfile вручную — не переносите `HF_HUB_OFFLINE=1` выше preload-шага.

### 14.3. Модель исчезла в runtime
Причина: кто-то перекрыл `/app/models` пустым bind-mount. Используйте `docker-compose.models.yml` только осознанно.

### 14.4. `image-service` не ready в `kandinsky5`
Проверьте:
- `startupError` в `/readyz`;
- наличие `torch`, `kandinsky`;
- `KANDINSKY_MODEL_CONFIG`;
- корректный `PYTHONPATH`.

### 14.5. Неправильный runtime env для image-service
Не используйте `.env.example` как runtime `env_file`. Для compose и запуска должен использоваться `image_service/.env`.

---

## 15. Тесты

Node:
```bash
npm run test:smoke
npm run test:full
```

Python:
```bash
python -m unittest tests_py/test_image_service.py
python -m unittest tests_py/test_image_service_failfast.py
python -m unittest tests_py/test_image_service_runtime_profile.py
```

---

## 16. Ограничения текущей проверки

В моей среде разработки не было возможности реально выполнить:
- `docker compose up --build`;
- GPU build/run для `kandinsky5`.

Поэтому часть Docker/GPU сценариев подтверждена:
- shell/syntax/static inspection;
- mock/integration тестами;
- документационно и структурно.

Целевые версии проекта остаются обязательными:
- **Node 20**
- **Python 3.10**


## Preload Kandinsky weights

Для image-service добавлен отдельный preload-скрипт:

```bash
python -m image_service.scripts.preload_kandinsky_weights --mode manual
python -m image_service.scripts.preload_kandinsky_weights --mode build --dry-run
```

Скрипт пишет `preload-manifest.json` в `KANDINSKY_CACHE_DIR` и будет использоваться в следующих шагах для online build / offline runtime сценария.


### Режимы хранения весов Kandinsky

Поддерживаются два режима:
- `KANDINSKY_WEIGHTS_MODE=baked` — основной production/offline режим. Веса baked into image-service image и не требуют внешнего cache volume.
- `KANDINSKY_WEIGHTS_MODE=external-cache` — дополнительный режим. Весы заранее готовятся во внешнем cache и контейнер использует его через override `docker-compose.kandinsky-cache.yml`.

Для внешнего cache запускайте стек так:

```bash
docker compose -f docker-compose.yml -f docker-compose.gpu.yml -f docker-compose.kandinsky-cache.yml up -d

Для offline runtime c внешним cache используйте:

```bash
docker compose -f docker-compose.offline.yml -f docker-compose.kandinsky-cache.yml up -d
```
```

Для baked режима этот override не нужен.


## Kandinsky dev/runtime mounts

- `docker-compose.gpu.yml` больше не монтирует `./vendor/kandinsky-5` и не должен перекрывать repo, запечённый в образ.
- Для локальной разработки и ручного подменного repo используйте отдельный override `docker-compose.kandinsky-dev.yml`.
- Для режима `external-cache` используйте `docker-compose.kandinsky-cache.yml`, который подключает **named volume** `kandinsky_cache`, а не bind-mount `./kandinsky_cache`.


## Fail-fast при отсутствии весов
Если `KANDINSKY_PROVIDER_MODE=kandinsky5` и `KANDINSKY_OFFLINE_RUNTIME=true`, но в `KANDINSKY_CACHE_DIR` нет подготовленных весов и `preload-manifest.json`, сервис перейдёт в `ready=false` и вернёт сообщение: `Kandinsky weights not found in offline cache directory ...`.


### Проверка real offline Kandinsky readiness

Для стека с `kandinsky5` и offline weights используйте:

```bash
./scripts/docker-smoke-check.sh --skip-up --kandinsky-offline
```

В этом режиме smoke-check требует не только HTTP 200 от `image-service`, но и JSON `ready=true` в ответе `/readyz`.


## 17. Жизненный цикл Kandinsky weights

Ниже зафиксирован полный lifecycle весов Kandinsky в проекте.

### 17.1. Основной режим: `baked`
Это основной production/offline режим.

1. На **online build-машине** для `image_service` включается `KANDINSKY_PRELOAD_ON_BUILD=true`.
2. Dockerfile временно запускает preload в online-режиме (`HF_HUB_OFFLINE=0`, `TRANSFORMERS_OFFLINE=0`).
3. Скрипт `python -m image_service.scripts.preload_kandinsky_weights --mode build` подготавливает cache в `KANDINSKY_CACHE_DIR` и пишет `preload-manifest.json`.
4. После preload Dockerfile возвращает runtime в offline-режим (`HF_HUB_OFFLINE=1`, `TRANSFORMERS_OFFLINE=1`).
5. Готовый `image-service` image уже содержит baked weights и может запускаться на offline runtime-машине без доступа к Hugging Face.

### 17.2. Дополнительный режим: `external-cache`
Это дополнительный сценарий, когда веса не baked into image, а заранее готовятся и грузятся во внешний cache.

1. На online build/prepare-машине готовится stack archive и отдельный cache bundle.
2. На offline runtime-машине `scripts/load_offline_image.sh` загружает image, а `scripts/load_kandinsky_cache_bundle.sh` наполняет Docker volume `kandinsky_cache`.
3. Runtime использует `docker-compose.kandinsky-cache.yml` и режим `KANDINSKY_WEIGHTS_MODE=external-cache`.

### 17.3. Что считается корректным offline runtime
Корректный offline runtime для `kandinsky5` означает одновременно:
- `KANDINSKY_PROVIDER_MODE=kandinsky5`
- `KANDINSKY_OFFLINE_RUNTIME=true`
- `HF_HUB_OFFLINE=1`
- `TRANSFORMERS_OFFLINE=1`
- подготовленные веса в `KANDINSKY_CACHE_DIR`
- существующий `preload-manifest.json`

### 17.4. Как проверять готовность
Минимальная последовательность:

```bash
./scripts/docker-smoke-check.sh --skip-up --kandinsky-offline
```

Проверка считается успешной, если:
- контейнеры не находятся в `Restarting` / `Exited` / `Dead`;
- `image-service /readyz` возвращает JSON с `ready=true`;
- в `healthz` нет `startupError`.

### 17.5. Типовые ошибки lifecycle
- **Нет весов в offline runtime** → `startupError: Kandinsky weights not found in offline cache directory ...`
- **Включён bind-mount поверх baked cache/repo** → контейнер не видит встроенные артефакты.
- **Preload запущен при `HF_HUB_OFFLINE=1`** → build не может скачать нужные данные.
- **Использован `.env.example` вместо `.env`** → сервис стартует с шаблонными значениями.

### 17.6. Оценка места на диске
Ориентиры по диску для полного production/offline сценария:
- базовый stack без реальных Kandinsky weights: порядка нескольких гигабайт;
- реальный `kandinsky5` runtime с baked weights: закладывайте **минимум 20–30 ГБ**, безопаснее иметь **40+ ГБ** свободного места.


## Operator backup

Use the built-in operator backup command before risky patches, migrations, or offline transfers:

```bash
npm run backup:dry-run
npm run backup
```

Default backups are written to `backups/gigachort-backup-*.tar.gz` and exclude `node_modules/`, virtualenvs, `.git/`, generated artifacts, uploads, and secret `.env*` files. To include generated outputs or uploads explicitly:

```bash
npm run backup -- --include-artifacts
npm run backup -- --include-uploads
```

Including `.env` is deliberately opt-in:

```bash
npm run backup -- --include-env
```

See `OPERATOR_BACKUP_RUNBOOK.md` for restore steps and operator policy.

## Operator backup verification

Before restoring or moving a backup to another offline host, verify it:

```bash
npm run backup:verify -- backups/gigachort-backup-YYYY-MM-DDTHH-MM-SS.tar.gz
```

Backups created by the current tooling include a checksum inventory in `MANIFEST.json`. The verifier extracts the archive into a temporary directory, validates the manifest and restore checklist, and checks archived file hashes.

### Dependency/security hygiene preflight

For operator deployments, run the offline dependency hygiene check before
creating release/backups:

```bash
npm run check:deps
npm run test:dependency-hygiene
```

For stricter production gates:

```bash
npm run check:deps:strict
```

The check is network-free. It validates the npm lockfile, rejects insecure or
non-registry dependency resolution, requires integrity metadata for npm tarballs,
limits install scripts to the native dependency allowlist, checks bounded Python
requirements, and warns about floating Docker base images.


### Patch 0013: artifact history UI/API

- `GET /api/artifacts/history?limit=20` returns the current signed-cookie session artifact history without leaking filesystem paths.
- The browser UI has an `История` drawer with recent jobs and download links for completed PPTX artifacts.
- Ownership filtering follows the same hardened multi-user policy as status, cancel, and download routes.
- Test command: `npm run test:artifact-history`.

## Postgres schema preflight

The default runtime remains file-backed. For the future Postgres-backed operator mode, the repository now includes a checked schema contract in `db/schema.sql` and an offline preflight:

```bash
npm run check:postgres
npm run check:postgres:stdout > postgres-preflight.json
```

`npm run check:postgres` validates the schema file, required tables/indexes, persistence mode, URL syntax, and safe redaction of database credentials. It does not require a running Postgres server in the default `PERSISTENCE_MODE=file` mode.

For a Postgres deployment candidate:

```bash
PERSISTENCE_MODE=postgres \
POSTGRES_URL=postgresql://gigachort:<password>@127.0.0.1:5432/gigachort \
npm run check:postgres:strict
```

To verify TCP reachability as part of an operator check:

```bash
node scripts/check-postgres-preflight.js --require-postgres --check-connection
```

The preflight never prints the raw database password; URLs are redacted in text and JSON output.
