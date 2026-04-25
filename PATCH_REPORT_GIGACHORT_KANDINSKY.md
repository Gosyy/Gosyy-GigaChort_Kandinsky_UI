# GigaChort Kandinsky — разбор и исправления

## Что было найдено

### 1. Картинка вставлялась в одном месте
Файл: `image-orchestrator.js` + `presentation-layout.js`.

Причина: при отсутствии явного `layoutMode` оркестратор всегда выбирал `right_panel`. Поэтому все изображения стабильно попадали в одну и ту же правую область.

Исправление: добавлен `chooseImageLayoutMode()`, который сохраняет явные режимы, но для автоматически выбранных слайдов чередует `right_panel` и `left_panel`.

### 2. Картинка выходила за края слайда / визуально вылезала из шаблона
Файл: `presentation-layout.js`.

Причина: старый прямоугольник изображения был слишком крупным (`w: 3.05`, `h: 4.15`) и использовал режим `cover`, который обрезает изображение и может выглядеть как выход за границы.

Исправление: правый и левый image-box уменьшены и перенесены внутрь голубой области шаблона. Режим масштабирования изменён на `contain`, чтобы сохранять пропорции и не растягивать/обрезать изображение.

### 3. Презентация уходила в рынок/конкурентов/тенденции независимо от темы
Файл: `generate-from-topic.mjs`.

Причина: LLM получала общий официальный/аналитический режим и могла подменять обычную тему рыночным анализом. Также cover-title мог браться из ответа модели, а не из поля `topic`.

Исправление:
- добавлен guard против незапрошенного рыночного анализа;
- outline и slide prompts теперь явно запрещают рынок/конкурентов/продажи/тренды, если пользователь это не просил;
- `validateOutline`, `validateSlide`, `validateDeck` ловят незапрошенные market-секции;
- title на обложке теперь берётся из `coverTitle/title/topic` с приоритетом над ответом модели;
- fallback-outline стал нейтральным: «Что это такое», «Происхождение и контекст», «Ключевые особенности», «Практическое применение» и т.д.

### 4. На титульном слайде была лишняя рамка заголовка
Файл: `generator.js`.

Причина: `addCover()` и `addClosing()` рисовали `addHeroPanel()` вокруг title.

Исправление: title-panel удалён с титульного и финального слайдов. Вместо него используется многослойный заголовок с `Georgia`, увеличенным размером, теневым слоем и PPTX shadow.

### 5. Звезда была вытянута горизонтально
Файлы: `assets/cover-bg.png`, `assets/cover-clean.png`, `assets/blank-bg.png`, `assets/content-bg.png`, `assets/content-shell.png`, `assets/content-shell-v3.png`.

Причина: звезда была частью растрового шаблона и уже находилась в искажённом состоянии.

Исправление:
- фоновые PNG пересобраны в разрешении `3200x1800` вместо `1600x901`;
- верхняя правая звезда заменена на симметричную векторную форму;
- сохранено соотношение сторон 16:9, чтобы фон не выходил за рамки слайда;
- `logo.png` не трогался, потому что это отдельный маленький служебный логотип, не фон слайда.

### 6. Заголовок/доп. информация/руководитель не заполнялись при заполнении только темы
Файл: `generate-from-topic.mjs` + уже существующая логика `request-options.js`.

Исправление: `normalizeCover()` теперь жёстко отдаёт приоритет пользовательским данным: `coverTitle/title/topic`. Если пользователь заполнил только `topic`, заголовок титульного слайда становится равен теме. Остальные поля используют дефолты из проекта: `Руководитель проекта`, `Иванов И.И.`, `Поле для доп. информации / Экз. № 1`.

## Изменённые файлы

- `presentation-layout.js`
- `image-orchestrator.js`
- `generator.js`
- `generate-from-topic.mjs`
- `tests/test-image-layouts.js`
- `tests/test-generate-helpers.mjs`
- `assets/cover-bg.png`
- `assets/cover-clean.png`
- `assets/blank-bg.png`
- `assets/content-bg.png`
- `assets/content-shell.png`
- `assets/content-shell-v3.png`

## Проверки

Пройдены:

```bash
node -c presentation-layout.js
node -c image-orchestrator.js
node -c generator.js
node -c generate-from-topic.mjs
node tests/test-image-layouts.js
node tests/test-image-prompt-builder.js
node tests/test-generator-image-render.js
node tests/test-generate-helpers.mjs
node tests/test-request-options.js
node tests/test-image-orchestrator.js
node tests/test-image-postprocess.js
node tests/test-image-selection-policy.js
node tests/test-image-cache.js
node tests/test-image-config.js
node tests/test-image-progress.js
node tests/test-image-diagnostics.js
node tests/test-image-cache-integration.js
node tests/test-server-persistence.js
node tests/test-rag-fallback.mjs
node tests/test-rag-policy.mjs
node tests/test-image-warmup.js
node tests/test-ollama-warmup.js
node tests/test-multi-user-policy.js
node tests/test-job-manager-multi-user.js
node tests/test-image-global-semaphore.js
node tests/test-docker-smoke-check.js
node tests/test-compose-modes.js
node tests/test-deployment-docs.js
node tests/test-kandinsky-docker-preload.js
node tests/test-kandinsky-weights-modes.js
node tests/test-kandinsky-bind-mounts.js
node tests/test-kandinsky-offline-bundle.js
node tests/test-kandinsky-offline-compose.js
```

Не был исправлен в рамках этой задачи, потому что ошибка уже есть в исходном архиве и не связана с текущими правками:

```bash
node tests/test-kandinsky-offline-smoke-check.js
```

Падает с утверждением: `script must log ready body when kandinsky offline mode is enabled`.
Проверка на исходном архиве даёт тот же результат.

## Ограничение проверки

Полный реальный прогон через LLM/Kandinsky не выполнялся: для него нужна запущенная локальная модель/сервис генерации изображений в окружении пользователя. Проверены синтаксис, модульные тесты, сборка sample PPTX через `generator.js` и структура изменённых шаблонов.
