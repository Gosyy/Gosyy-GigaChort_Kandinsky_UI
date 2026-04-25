# Отчёт по исправлениям проекта GigaGlavk Offline

## Что исправлено в первую очередь
1. Введён единый `config.js` для загрузки `.env` и всех runtime-настроек.
2. Исправлен контракт LLM: теперь понимаются форматы `choices[0].message.content`, `result`, `response`; добавлен режим `LLM_PROTOCOL=legacy-openai`.
3. Вынесена единая логика расчёта числа слайдов в `deck-helpers.js`.
4. Исправлена проверка обязательных разделов через `required-sections.js`: теперь учитываются синонимы и канонизация названий.
5. Реализован реальный backend progress по этапам генерации.
6. Статусы job сохраняются в `outputs/<requestId>/job.json` и восстанавливаются после рестарта.
7. Убран public static доступ к `uploads`; скачивание результата переведено на `/api/download/:requestId`.
8. Унифицирована обработка API/multer ошибок на backend и безопасный разбор ответов на frontend.
9. Вынесены layout-константы презентации в `presentation-layout.js`; исправлены PPTX metadata.
10. Добавлен cleanup-скрипт для устаревших `uploads/outputs`.

## Изменённые файлы
- `config.js` — новый общий конфиг и загрузка `.env`
- `deck-helpers.js` — единый расчёт числа слайдов
- `required-sections.js` — канонизация/синонимы обязательных разделов
- `request-options.js` — улучшен разбор темы и обязательных секций
- `generate-from-topic.mjs` — прогресс, LLM contract, единая логика outline/deck validation, ленивый импорт генератора
- `server.js` — persisted jobs, download endpoint, cleanup, upload error handling
- `rag.js` — чтение дефолтов из общего конфига
- `generator.js` + `presentation-layout.js` — централизация layout и обновление metadata
- `public/app.js` — безопасный разбор ответов API
- `scripts/cleanup-old-files.mjs` — очистка старых артефактов
- `.env.example`, `Dockerfile`, `package.json`, `README.md`, `SERVICE_GUIDE.md`, `DEPLOY_OFFLINE.md`
- `tests/*` — smoke/unit тесты

## Что протестировано
### Синтаксические проверки
Успешно выполнены:
- `node --check config.js`
- `node --check deck-helpers.js`
- `node --check required-sections.js`
- `node --check request-options.js`
- `node --check server.js`
- `node --check rag.js`
- `node --check generator.js`
- `node --check generate-from-topic.mjs`
- `node --check public/app.js`
- `node --check scripts/cleanup-old-files.mjs`

### Unit / smoke tests
- `tests/test-request-options.js` — проверка выделения темы, числа слайдов и canonical required sections
- `tests/test-server-persistence.js` — проверка записи/чтения persisted job state
- `tests/test-generate-helpers.mjs` — проверка LLM extractor, request payload builder и validator logic
- `tests/test-pipeline.mjs` — интеграционный smoke-test полного pipeline с mock LLM и stub PPTX runtime

Результаты тестов:
- `test-request-options: ok`
- `test-server-persistence: ok`
- `test-generate-helpers: ok`
- `test-pipeline: ok`

## Ограничения
1. Полный переход RAG-слоя на неблокирующие `spawn/async` вызовы не выполнялся, чтобы не ломать рабочую extraction-цепочку в этом цикле правок.
2. Воспроизводимая Docker-сборка улучшена частично: Dockerfile обновлён, но полноценный `package-lock.json` не формировался в этой среде.
3. E2E запуск HTTP-сервера с реальным `express`/`multer` не выполнялся, потому что зависимости не устанавливались в среде анализа; вместо этого выполнены syntax/unit/smoke tests и интеграционный pipeline test.

## Рекомендуемый следующий шаг на вашей Ubuntu 24
1. Разархивировать проект.
2. Выполнить `npm install`.
3. Запустить `npm run test:smoke`.
4. Запустить `npm start`.
5. Проверить генерацию через UI и статус `/api/generate/status/:requestId`.
