# Шаг 1 — отдельный Python image-service для Kandinsky

## Что сделано

На этом шаге в проект добавлен отдельный Python-сервис `image_service` для генерации изображений по HTTP.

### Добавленные модули

- `image_service/app.py` — FastAPI приложение с endpoint'ами:
  - `GET /healthz`
  - `GET /readyz`
  - `GET /v1/images/models`
  - `GET /v1/images/stats`
  - `POST /v1/images/warmup`
  - `POST /v1/images/generate`
- `image_service/config.py` — загрузка конфигурации через переменные окружения.
- `image_service/schemas.py` — Pydantic-схемы запросов и ответов.
- `image_service/runtime.py` — runtime-слой с двумя режимами:
  - `mock`
  - `kandinsky5`
- `image_service/style_prompts.py` — серверные стилевые префиксы для режимов изображений.
- `image_service/requirements.txt` — зависимости сервиса.
- `image_service/.env.example` — пример конфигурации.
- `image_service/run_local.sh` — локальный запуск.
- `image_service/README_RU.md` — инструкция по запуску сервиса.
- `tests_py/test_image_service.py` — Python-тесты сервиса.

## Что реализовано по ТЗ уже сейчас

- отдельный HTTP image-service вне Node-процесса;
- поддержка обязательных endpoint'ов `healthz`, `readyz`, `generate`, `warmup`;
- подготовка к real-mode через Kandinsky 5 T2I Lite;
- mock-режим для разработки и CI без GPU;
- сервисная статистика и список загруженных моделей;
- лимит параллелизма через semaphore;
- структура ответа, совместимая с будущим Node provider-adapter.

## Что пока не делалось

Этот шаг **не включает** интеграцию с Node-презентатором. Она будет делаться на следующих шагах по плану.

Пока также не выполнялся реальный запуск на Python 3.10 и с настоящим Kandinsky GPU runtime, потому что в текущей среде проверки доступны:
- Python 3.13.5
- Node 22.16.0

Но код и конфиги ориентированы на целевое окружение проекта:
- Node 20
- Python 3.10

## Проведённые тесты

### 1. Unit / API тесты сервиса
Команда:

```bash
python -m unittest tests_py/test_image_service.py
```

Результат:
- `2 tests` — `OK`

Проверено:
- старт приложения;
- `GET /healthz`;
- `GET /readyz`;
- `POST /v1/images/warmup`;
- `POST /v1/images/generate`;
- создание PNG-файла на диске;
- обновление статистики сервиса.

### 2. Runtime smoke-test через uvicorn
Проверено вручную через реальные HTTP-запросы:
- сервис поднялся на `127.0.0.1:8011`;
- `healthz` вернул `ok: true`;
- `readyz` вернул `ready: true`, `warmupDone: true`;
- `generate` вернул путь к реально созданному PNG.

### 3. Compile check
Команда:

```bash
python -m compileall image_service
```

Результат:
- ошибок компиляции нет.

## Артефакты шага

- логи установки pip;
- лог unittest;
- лог uvicorn;
- ответы `health`, `ready`, `generate`;
- пример PNG, созданный сервисом в mock-режиме.

## Следующий шаг

Следующий шаг по плану — добавить image-конфиг в Node-проект и начать прокидывать новые настройки изображений через UI и backend.
