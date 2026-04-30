# SERVICE_GUIDE.md

## 1. Что это за сервис

`gigaglavk_offline` — это сервис генерации презентаций, который:

- получает свободный запрос пользователя;
- извлекает из него параметры презентации;
- при необходимости использует RAG по загруженным документам;
- запрашивает текстовое содержимое слайдов через HTTP LLM adapter;
- собирает итоговый `.pptx` по фиксированному шаблону.

## 2. Архитектура

### Backend
- **Node.js + Express** (`server.js`)
- **multer** для загрузки документов
- **pptxgenjs** для сборки `.pptx`

### RAG
- `rag.js` — извлечение текста, чанки, ranking
- `rag_embedder.py` — локальные эмбеддинги через `sentence-transformers`

### LLM
- `generate-from-topic.mjs`
- вызов идёт в обычный HTTP endpoint по IP / внутреннему URL
- tool/function режим отключён

## 3. Как сервис понимает запрос пользователя

Файл `request-options.js` отвечает за автоматическое извлечение:

- темы;
- количества слайдов;
- аудитории;
- цели;
- режима содержания;
- формальности;
- обязательных разделов.

Логика приоритетов такая:
1. пользователь вручную заполнил поле в UI;
2. иначе параметр пытается извлечься из свободного запроса;
3. иначе берётся встроенный default.

## 4. Как работает количество слайдов

Количество слайдов определяется **только из текста запроса**.

Примеры:
- `сделай на 15 слайдов ...` → будет `15`
- если число в запросе не найдено → используется default `12`

В UI отдельного слайдера нет.

## 5. Как работает RAG

Если чекбокс `Использовать RAG` включён:

1. сервис читает загруженные документы;
2. разбивает их на чанки;
3. строит semantic ranking;
4. возвращает лучший контекст для outline и слайдов.

Если чекбокс выключен, генерация идёт без документного контекста.

## 6. Провайдеры эмбеддингов

В UI можно выбрать semantic backend:

### 6.1 Локальная модель
Используется `sentence-transformers`.
Подходит для полностью offline-сервера.

Основные переменные:
- `RAG_EMBEDDING_PROVIDER=sentence_transformers`
- `RAG_EMBEDDING_MODEL=/opt/models/paraphrase-multilingual-MiniLM-L12-v2`

### 6.2 GigaChat embeddings по HTTP
Используется внутренний HTTP endpoint для эмбеддингов.

Основные переменные:
- `RAG_EMBEDDING_PROVIDER=gigachat`
- `RAG_GIGACHAT_BASE_URL=http://<IP>:<PORT>`
- `RAG_GIGACHAT_EMBEDDINGS_PATH=/embeddings`
- `RAG_GIGACHAT_EMBEDDINGS_URL=` (если хотите задать полный URL сразу)
- `RAG_GIGACHAT_EMBEDDING_MODEL=`

Ожидаемый формат ответа embeddings endpoint — один из следующих:
- `data[].embedding`
- `embeddings[]`
- `result[].embedding`
- `result.embeddings`

## 7. Какой ответ ожидается от основного LLM

Сервис ожидает обычный текстовый ответ в одном из форматов:
- `choices[0].message.content`
- `result`
- `response`

Если LLM возвращает tool/function payload, сервис завершится ошибкой интеграции.

## 8. Поля титульного блока

Поля титульного слайда задаются **через UI**, а не через `.env`:
- `position`
- `author`
- `additionalInfo`

Если пользователь их не укажет, применяются встроенные defaults из `request-options.js`.

## 9. Локальный запуск без Docker

```bash
cp .env.example .env
npm install
npm start
```

## 10. Сборка Docker image

### На машине с интернетом
```bash
docker buildx build --platform linux/amd64 -t gigaglavk_offline:v1.0 --load .
docker image save -o gigaglavk_offline_v1.0_linux_amd64.tar gigaglavk_offline:v1.0
gzip gigaglavk_offline_v1.0_linux_amd64.tar
```

### На машине без интернета
```bash
gunzip -c gigaglavk_offline_v1.0_linux_amd64.tar.gz | docker image load
docker compose up -d
```

## 11. Проверка здоровья сервиса

```bash
curl -i http://127.0.0.1:8081/api/health
```

Ответ должен содержать:

```json
{"ok":true,"service":"gigaglavk_offline"}
```

## 12. Полезные точки входа

- `GET /api/health` — проверка сервиса
- `POST /api/rag/preview` — предпросмотр RAG
- `POST /api/generate` — полная генерация презентации

## 13. Что проверять при ошибках

### Если не поднимается Node server
- проверьте `docker logs <container>`
- проверьте `.env`
- проверьте, что `LLM_BASE_URL`/`LLM_CHAT_PATH` корректны

### Если не работает semantic RAG
- для локальной модели: проверьте `RAG_EMBEDDING_MODEL`
- для GigaChat: проверьте `RAG_GIGACHAT_*` и формат ответа endpoint
- если semantic backend недоступен, сервис может перейти в `keyword-fallback`, если `RAG_FALLBACK_KEYWORD=true`

> Примечание: поле `model` для LLM endpoint необязательно. Если `LLM_MODEL` не задано, либо равно `auto` или `.`, сервис не отправляет `model` в payload и использует дефолтный маршрут вашего внутреннего LLM gateway.


## Изменения после аудита кода
- Единый `config.js` теперь загружает `.env` для `server.js`, `rag.js` и `generate-from-topic.mjs`.
- Статусы генерации сохраняются в `outputs/<requestId>/job.json`, поэтому после рестарта сервера завершённые задачи и ошибки не теряются.
- Endpoint скачивания результата теперь работает через `/api/download/:requestId`; директория `uploads` больше не публикуется как static.
- LLM-слой понимает ответы в форматах `choices[0].message.content`, `result` и `response`. Для legacy-шлюзов поддержан `LLM_PROTOCOL=legacy-openai`.
- Прогресс генерации теперь передаётся с этапами `prepare`, `rag_outline`, `outline_generation`, `slide_generation`, `editorial_pass`, `pptx_build`.
- Добавлены smoke-тесты в каталоге `tests/` и команда `npm run test:smoke`.
