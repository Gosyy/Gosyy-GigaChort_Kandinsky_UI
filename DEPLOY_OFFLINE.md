# DEPLOY_OFFLINE

Этот документ описывает self-contained offline deployment двухсервисного стека GigaGlavk:

- `app` — основной Node.js сервис;
- `image-service` — отдельный Python сервис генерации изображений.

Целевые версии окружения:
- **Node 20**
- **Python 3.10**

---

## 1. Что исправлено перед offline deployment

Перед этим этапом в проекте уже исправлены критичные дефекты, которые могли мешать реальному deployment:

1. **HF offline preload defect**
   - embedding preload во время build теперь выполняется online;
   - `HF_HUB_OFFLINE=1` и `TRANSFORMERS_OFFLINE=1` включаются только после preload.

2. **Masking baked model**
   - базовый compose больше не монтирует `./models:/app/models`;
   - внешний bind-mount моделей вынесен в `docker-compose.models.yml`.

3. **Двухсервисная offline упаковка**
   - offline build теперь включает оба image:
     - `gigaglavk/app:offline-v1.0`
     - `gigaglavk/image-service:offline-v1.0`

4. **Runtime env для image-service**
   - compose использует `image_service/.env`, а не `.env.example`.

---

## 2. Подготовка online build-машины

На build-машине нужен доступ в интернет и Docker с compose plugin.

Подготовьте env-файлы:

```bash
cp .env.example .env
cp image_service/.env.example image_service/.env
```

Заполните `.env` и `image_service/.env` под ваши адреса LLM / image-service / storage.

---

## 3. Сборка offline image архива

```bash
./scripts/build_offline_image.sh
```

На выходе получится archive стека:

```text
gigaglavk_offline_stack_v1.0_linux_amd64.tar.gz
```

Он содержит **оба** образа:
- `gigaglavk/app:offline-v1.0`
- `gigaglavk/image-service:offline-v1.0`

Если `KANDINSKY_WEIGHTS_MODE=external-cache`, дополнительно нужен cache bundle `gigaglavk_kandinsky_cache_v1.0_linux_amd64.tar.gz`, который собирается отдельным flow внутри `build_offline_image.sh`.

### 3.1. Когда включать `PRELOAD_EMBEDDING_MODEL=true`
Только на машине **со сборкой и интернетом**.

Если preload включён, build-step временно использует:
- `HF_HUB_OFFLINE=0`
- `TRANSFORMERS_OFFLINE=0`

После preload runtime-контейнер переводится в:
- `HF_HUB_OFFLINE=1`
- `TRANSFORMERS_OFFLINE=1`

Это позволяет bake-in скачать embedding-модель внутрь образа, а потом использовать образ на offline-сервере.

---

## 4. Что перенести на offline runtime-машину

Минимально нужно перенести:
- `gigaglavk_offline_stack_v1.0_linux_amd64.tar.gz`
- `.env`
- `image_service/.env`
- `docker-compose.offline.yml`
- каталог проекта целиком или минимум нужные compose/env/scripts

---

## 5. Загрузка archive и запуск без пересборки

```bash
mkdir -p outputs uploads
./scripts/load_offline_image.sh gigaglavk_offline_stack_v1.0_linux_amd64.tar.gz
```

После загрузки image запускайте только offline compose. Для `external-cache` режима `load_offline_image.sh` сначала загружает stack archive, затем наполняет Docker volume `kandinsky_cache` из cache bundle, и только после этого делает `docker compose ... up -d --no-build`:

```bash
docker compose -f docker-compose.offline.yml up -d

`docker-compose.offline.yml` по умолчанию включает реальный offline runtime для `image-service`:
- `KANDINSKY_PROVIDER_MODE=kandinsky5`
- `KANDINSKY_WEIGHTS_MODE=baked`
- `KANDINSKY_OFFLINE_RUNTIME=true`
- `HF_HUB_OFFLINE=1`
- `TRANSFORMERS_OFFLINE=1`
```

**Важно:** `docker-compose.offline.yml` не содержит `build:` и использует только локально загруженные image.

---

## 6. Compose-режимы

### 6.1. Базовый локальный стек
```bash
docker compose -f docker-compose.yml up --build -d
```

### 6.2. Реальный GPU Kandinsky 5
```bash
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up --build -d
```

### 6.3. Внешний bind-mount моделей
```bash
docker compose -f docker-compose.yml -f docker-compose.models.yml up -d
```

### 6.4. Offline runtime
```bash
docker compose -f docker-compose.offline.yml up -d

`docker-compose.offline.yml` по умолчанию включает реальный offline runtime для `image-service`:
- `KANDINSKY_PROVIDER_MODE=kandinsky5`
- `KANDINSKY_WEIGHTS_MODE=baked`
- `KANDINSKY_OFFLINE_RUNTIME=true`
- `HF_HUB_OFFLINE=1`
- `TRANSFORMERS_OFFLINE=1`
```

---

## 7. Проверка запуска и защита от restart loop

После `docker compose up -d` рекомендуется сразу прогнать:

```bash
./scripts/docker-smoke-check.sh --skip-up
```

Если стек ещё не поднят:

```bash
./scripts/docker-smoke-check.sh --build
```

Smoke-check:
- проверяет `docker compose ps --all`;
- ловит `Restarting`, `Exited`, `Dead`;
- проверяет `app` через `http://127.0.0.1:8081/api/health`;
- проверяет `image-service` через `http://127.0.0.1:8091/readyz`.

Это основной способ быстро убедиться, что контейнеры не ушли в restart loop.

---

## 8. Типовые ошибки и симптомы

### 8.1. Контейнер `app` или `image-service` уходит в restart loop
Проверьте:
```bash
docker compose ps --all
docker logs <container_name>
./scripts/docker-smoke-check.sh --skip-up
```

### 8.2. В runtime не видна embedding-модель
Причина: перекрыли `/app/models` пустым bind-mount. В базовом compose этого больше нет. Используйте `docker-compose.models.yml` только осознанно.

### 8.3. `image-service` не готов в режиме `kandinsky5`
Проверьте:
- `curl http://127.0.0.1:8091/healthz`
- `curl http://127.0.0.1:8091/readyz`
- поле `startupError`

### 8.4. Build с preload embedding ломается
Если вы вручную меняли Dockerfile, убедитесь, что offline-флаги HF не включены выше preload-шага.

### 8.5. Compose использует `.env.example`
Это неверно. Runtime должен использовать:
- `.env`
- `image_service/.env`

---

## 9. Проверка image-service отдельно

Mock режим:
```bash
curl http://127.0.0.1:8091/healthz
curl http://127.0.0.1:8091/readyz
```

Для реального `kandinsky5` режим работает fail-fast:
- если не установлены `torch` / `kandinsky` или не найден `KANDINSKY_MODEL_CONFIG`, readiness будет `false`, а `startupError` покажет причину.

---

## 10. Итог

Правильный offline deployment теперь выглядит так:

1. На online build-машине:
   - подготовить `.env` и `image_service/.env`
   - выполнить `./scripts/build_offline_image.sh`
2. Перенести archive и env-файлы на offline сервер
3. Выполнить `./scripts/load_offline_image.sh ...`
4. Запустить `docker compose -f docker-compose.offline.yml up -d`
5. Проверить `./scripts/docker-smoke-check.sh --skip-up`


## Preload Kandinsky weights

Для image-service добавлен отдельный preload-скрипт:

```bash
python -m image_service.scripts.preload_kandinsky_weights --mode manual
python -m image_service.scripts.preload_kandinsky_weights --mode build --dry-run
```

Скрипт пишет `preload-manifest.json` в `KANDINSKY_CACHE_DIR` и будет использоваться в следующих шагах для online build / offline runtime сценария.


## Build-time preload Kandinsky weights

Для `image_service` теперь поддерживается build-time preload Kandinsky weights. Используйте `KANDINSKY_PRELOAD_ON_BUILD=true` только на online build-машине. Во время preload Dockerfile принудительно запускает preload с `HF_HUB_OFFLINE=0` и `TRANSFORMERS_OFFLINE=0`, а после этого переводит runtime обратно в offline режим (`HF_HUB_OFFLINE=1`, `TRANSFORMERS_OFFLINE=1`).


## Режимы хранения весов Kandinsky

- `baked` — веса baked into image-service image, основной offline сценарий.
- `external-cache` — веса лежат во внешнем каталоге/volume `./kandinsky_cache`, подключаемом через `docker-compose.kandinsky-cache.yml`.

Для external-cache режима используйте:

```bash
docker compose -f docker-compose.offline.yml -f docker-compose.kandinsky-cache.yml up -d

Этот вариант нужен только для `KANDINSKY_WEIGHTS_MODE=external-cache`, когда веса лежат в Docker volume `kandinsky_cache`, а не baked into image.
```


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


## 12. Жизненный цикл Kandinsky weights в offline deployment

### 12.1. Режим `baked`
Это основной сценарий для production/offline deployment.

- build выполняется на online-машине;
- `KANDINSKY_PRELOAD_ON_BUILD=true` разрешает preload Kandinsky weights во время сборки `image-service`;
- preload идёт при `HF_HUB_OFFLINE=0` и `TRANSFORMERS_OFFLINE=0`;
- после preload runtime возвращается в offline-режим;
- итоговый image `gigaglavk/image-service:offline-v1.0` уже содержит baked weights.

### 12.2. Режим `external-cache`
Это дополнительный сценарий.

- image `image-service` не обязан содержать baked weights;
- отдельно создаётся cache bundle;
- на offline-машине bundle загружается в Docker volume `kandinsky_cache`;
- runtime поднимается через `docker-compose.kandinsky-cache.yml`.

### 12.3. Что обязательно должно быть в offline runtime
Для реального offline `kandinsky5` runtime нужны одновременно:
- `KANDINSKY_PROVIDER_MODE=kandinsky5`
- `KANDINSKY_OFFLINE_RUNTIME=true`
- `KANDINSKY_WEIGHTS_MODE=baked` **или** подготовленный `external-cache`
- `preload-manifest.json`
- доступный `KANDINSKY_CACHE_DIR`

### 12.4. Проверка readiness
После запуска используйте:

```bash
./scripts/docker-smoke-check.sh --skip-up --kandinsky-offline
```

Если в offline runtime нет подготовленных весов, `image-service` вернёт `ready=false` и `startupError`.

