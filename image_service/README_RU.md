# Kandinsky image-service

Это отдельный Python 3.10 сервис для генерации изображений по HTTP. Он предназначен для работы вместе с основным Node-сервисом GigaGlavk.

## 1. Назначение

Сервис принимает prompt и параметры генерации от основного Node-приложения, а затем:
- в `mock` режиме быстро создаёт тестовое изображение без GPU;
- в `kandinsky5` режиме работает как backend для реального Kandinsky 5.

## 2. Целевое окружение

- **Python 3.10**
- для режима `kandinsky5` — GPU-сервер и online build/подготовка

## 3. API

- `GET /healthz`
- `GET /readyz`
- `GET /v1/images/models`
- `GET /v1/images/stats`
- `POST /v1/images/warmup`
- `POST /v1/images/generate`

## 4. Режимы работы

### 4.1. `mock`
Используется для:
- локальной разработки;
- unit/integration тестов;
- end-to-end проверок без GPU.

### 4.2. `kandinsky5`
Используется для реального T2I inference.

Сервис работает в **fail-fast** режиме:
- если `KANDINSKY_PROVIDER_MODE=kandinsky5`, но не установлены обязательные зависимости (`torch`, `kandinsky`) или не найден `KANDINSKY_MODEL_CONFIG`, сервис не будет молча считаться готовым;
- причина отображается в `startupError` внутри `/healthz` и `/readyz`.


## 5. Cache и режимы хранения весов

Новые обязательные параметры конфигурации для контура Kandinsky weights:

- `KANDINSKY_CACHE_DIR` — базовый каталог локального cache Kandinsky
- `KANDINSKY_WEIGHTS_MODE` — режим хранения весов:
  - `baked` — основной production/offline режим
  - `external-cache` — дополнительный режим с внешним cache/volume
- `KANDINSKY_PRELOAD_ON_BUILD` — разрешение preload во время Docker build
- `KANDINSKY_OFFLINE_RUNTIME` — runtime должен работать только с локальным cache
- `HF_HOME` — каталог Hugging Face cache для image-service

Рекомендуемые значения:

```env
KANDINSKY_CACHE_DIR=/opt/kandinsky-cache
KANDINSKY_WEIGHTS_MODE=baked
KANDINSKY_PRELOAD_ON_BUILD=false
KANDINSKY_OFFLINE_RUNTIME=true
HF_HOME=/opt/kandinsky-cache/hf
```

Теперь в сервисе есть отдельный preload-скрипт:

```bash
python -m image_service.scripts.preload_kandinsky_weights --mode manual
```

Режимы запуска preload-скрипта:
- `--mode manual` — ручной запуск администратором
- `--mode build` — вызов из Docker build
- `--mode startup` — отдельный сервисный сценарий, если потребуется позже
- `--dry-run` — только валидация и запись manifest без принудительного preload pipeline

Скрипт всегда пишет `preload-manifest.json` в `KANDINSKY_CACHE_DIR`, чтобы можно было проверить:
- где ожидается cache;
- в каком режиме запускался preload;
- прошёл ли preload успешно;
- какая ошибка произошла при неуспешном запуске.

В `mock` режиме preload не скачивает реальные веса, а создаёт marker-файл и manifest для проверки wiring/cache path. В реальном `kandinsky5` режиме preload использует тот же runtime-конфиг и предназначен для этапа online build/подготовки cache.

## 6. Preload Kandinsky weights

```bash
# ручной preload
python -m image_service.scripts.preload_kandinsky_weights --mode manual

# проверочный dry-run без принудительного загрузчика pipeline
python -m image_service.scripts.preload_kandinsky_weights --mode build --dry-run
```

## 7. Локальный запуск через venv

```bash
python3.10 -m venv .venv-image-service
source .venv-image-service/bin/activate
pip install -r image_service/requirements.txt
cp image_service/.env.example image_service/.env
uvicorn image_service.app:create_app --factory --host 0.0.0.0 --port 8091
```

## 8. Локальный запуск через Docker

```bash
docker build -f image_service/Dockerfile -t gigaglavk/image-service:py310 .
docker run --rm -p 8091:8091   --env-file image_service/.env   -v $(pwd)/image_service_output:/srv/image-service-output   gigaglavk/image-service:py310
```

## 9. Профили зависимостей

### 7.1. Базовый профиль
- `image_service/requirements.txt`
- используется для API и `mock` режима

### 7.2. Профиль подготовки real runtime
- `image_service/requirements-kandinsky.txt`
- используется вместе с официальным репозиторием `kandinskylab/kandinsky-5`

## 10. Docker build профили

### 8.1. Mock профиль
```bash
docker build   -f image_service/Dockerfile   --build-arg KANDINSKY_RUNTIME_PROFILE=mock   -t gigaglavk/image-service:py310 .
```

### 8.2. Структура под реальный `kandinsky5`
```bash
docker build   -f image_service/Dockerfile   --build-arg KANDINSKY_RUNTIME_PROFILE=kandinsky5   --build-arg KANDINSKY_REPO_URL=https://github.com/kandinskylab/kandinsky-5.git   --build-arg KANDINSKY_REPO_REF=main   -t gigaglavk/image-service:kandinsky5 .
```

В этом профиле Dockerfile:
- клонирует официальный `kandinskylab/kandinsky-5`;
- ставит его `requirements.txt`;
- добавляет repo в `PYTHONPATH`.

## 11. Подготовка env-файла

```bash
cp image_service/.env.example image_service/.env
```

**Важно:**
- `image_service/.env.example` — только шаблон;
- для compose и локального запуска используйте `image_service/.env`.

## 12. Health / Ready / startupError

### Проверка mock режима
```bash
curl http://127.0.0.1:8091/healthz
curl http://127.0.0.1:8091/readyz
```

### Проверка fail-fast в `kandinsky5`
Если runtime не готов, ответы будут содержать:
- `ready: false`
- `startupError: "...человекочитаемая причина..."`

## 13. Связь с основным сервисом

Основной Node-сервис использует этот backend через `IMAGE_SERVER_URL` и проходит этапы:
- `warmup`
- `generate`
- health/readiness

Для многопользовательского проекта image-service сам по себе не управляет ownership; он является stateless backend по генерации изображений, а все multi-user ограничения живут на стороне основного Node-сервиса.


## Build-time preload Kandinsky weights

`image_service/Dockerfile` поддерживает build-time preload через `KANDINSKY_PRELOAD_ON_BUILD=true`. Этот режим предназначен только для online build-машины. На шаге preload Dockerfile временно отключает offline-флаги Hugging Face, запускает `python -m image_service.scripts.preload_kandinsky_weights --mode build`, а затем включает offline runtime обратно.


## Режимы хранения весов

### baked
Основной production/offline режим. Контейнер ожидает, что веса уже baked into image и доступны по `KANDINSKY_CACHE_DIR`.

### external-cache
Дополнительный режим. Контейнер использует заранее подготовленный внешний cache и должен запускаться с override `docker-compose.kandinsky-cache.yml`.


## Kandinsky dev/runtime mounts

- `docker-compose.gpu.yml` больше не монтирует `./vendor/kandinsky-5` и не должен перекрывать repo, запечённый в образ.
- Для локальной разработки и ручного подменного repo используйте отдельный override `docker-compose.kandinsky-dev.yml`.
- Для режима `external-cache` используйте `docker-compose.kandinsky-cache.yml`, который подключает **named volume** `kandinsky_cache`, а не bind-mount `./kandinsky_cache`.


## Fail-fast при отсутствии весов
Если `KANDINSKY_PROVIDER_MODE=kandinsky5` и `KANDINSKY_OFFLINE_RUNTIME=true`, но в `KANDINSKY_CACHE_DIR` нет подготовленных весов и `preload-manifest.json`, сервис перейдёт в `ready=false` и вернёт сообщение: `Kandinsky weights not found in offline cache directory ...`.


## 18. Жизненный цикл Kandinsky weights

### 18.1. Основной режим: `baked`
Это основной production/offline режим для `image_service`.

- веса заранее preload-ятся на online build-машине;
- preload пишет `preload-manifest.json` в `KANDINSKY_CACHE_DIR`;
- после build контейнер запускается в offline-режиме и использует baked weights из локального cache path.

### 18.2. Дополнительный режим: `external-cache`
В этом режиме контейнер ожидает подготовленный внешний cache/volume.

- weights не обязаны быть baked into image;
- runtime использует `KANDINSKY_CACHE_DIR`, подключённый снаружи;
- если cache пустой или manifest отсутствует, сервис не считается ready.

### 18.3. Что проверяет fail-fast
Для `KANDINSKY_PROVIDER_MODE=kandinsky5` сервис валидирует:
- Python runtime dependencies;
- наличие model config;
- наличие подготовленного cache/weights в offline-режиме;
- наличие `preload-manifest.json` и marker/artifact files.

Если что-то отсутствует, `/readyz` возвращает `ready=false`, а `/healthz` и `/readyz` содержат `startupError`.

### 18.4. Какой режим использовать
- `KANDINSKY_WEIGHTS_MODE=baked` — основной production/offline режим;
- `KANDINSKY_WEIGHTS_MODE=external-cache` — дополнительный сценарий для больших cache/volume.

### 18.5. Какой preload использовать
- ручной preload: `python -m image_service.scripts.preload_kandinsky_weights --mode manual`
- build-time preload: `KANDINSKY_PRELOAD_ON_BUILD=true`
- startup warmup — это не preload weights, а только прогрев уже готового runtime.

