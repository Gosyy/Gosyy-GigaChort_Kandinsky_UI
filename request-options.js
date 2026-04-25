// request-options.js
// ---------------------------------------------
// Этот модуль отвечает за разбор свободного запроса пользователя
// и собирает финальный набор параметров генерации.
// Всё, что явно не найдено в запросе или не передано из UI,
// подставляется из DEFAULTS.

const { normalizeRequiredSections } = require('./required-sections');

const DEFAULTS = {
  totalSlides: 12,
  useRag: true,
  goal: 'деловой доклад',
  audience: 'руководство',
  contentMode: 'аналитический',
  formality: 'высокая',
  position: 'Руководитель проекта',
  author: 'Иванов И.И.',
  additionalInfo: 'Поле для доп. информации\nЭкз. № 1',
  requiredSections: [],
  imageEnabled: false,
  imageStyleMode: 'editorial_realistic',
  imageSelectionMode: 'all_content',
};

/** Приводит любое значение к аккуратной строке без внешних пробелов. */
function normalizeText(value) {
  return String(value || '').trim();
}

/** Ищет желаемое количество слайдов в свободном русском/английском запросе. */
function detectSlides(text) {
  const source = normalizeText(text).toLowerCase();
  const patterns = [
    /(?:на|из|около)?\s*(\d{1,2})\s*слайд(?:ов|а)?/u,
    /slides?\s*[:=]?\s*(\d{1,2})/iu,
    /deck\s*[:=]?\s*(\d{1,2})/iu,
  ];

  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (!match) continue;
    const value = Number(match[1]);
    if (Number.isFinite(value) && value >= 3 && value <= 40) return value;
  }

  return null;
}

/** Выделяет аудиторию презентации по ключевым словам запроса. */
function detectAudience(text) {
  const source = normalizeText(text).toLowerCase();
  if (/руководств|директор|топ-менедж/u.test(source)) return 'руководство';
  if (/заказчик|клиент/u.test(source)) return 'заказчик';
  if (/техническ|разработчик|инженер|архитектор/u.test(source)) return 'технические специалисты';
  return null;
}

/** Определяет общую цель презентации. */
function detectGoal(text) {
  const source = normalizeText(text).toLowerCase();
  if (/защит[аы]\s+проект|для\s+защиты/u.test(source)) return 'защита проекта';
  if (/аналитическ|обзор/u.test(source)) return 'аналитический обзор';
  if (/доклад|презентац|выступлен/u.test(source)) return 'деловой доклад';
  return null;
}

/** Определяет, каким должен быть характер наполнения слайдов. */
function detectContentMode(text) {
  const source = normalizeText(text).toLowerCase();
  if (/с\s+выводами|с\s+предложени|рекомендац/u.test(source)) return 'с выводами и предложениями';
  if (/обзорн/u.test(source)) return 'обзорный';
  if (/аналитическ/u.test(source)) return 'аналитический';
  return null;
}

/** Определяет уровень формальности формулировок. */
function detectFormality(text) {
  const source = normalizeText(text).toLowerCase();
  if (/максимально\s+официальн|строго\s+официальн|гос/u.test(source)) return 'максимально официальная';
  if (/официальн|строг/u.test(source)) return 'высокая';
  if (/простым\s+языком|менее\s+формальн|неформальн/u.test(source)) return 'средняя';
  return null;
}

/** Убирает типичные вводные конструкции перед реальной темой. */
function stripKnownLead(text) {
  return text
    .replace(/^[\s,.:;!?-]+/u, '')
    .replace(/^(?:пожалуйста\s+)?(?:сделай|подготовь|создай|сгенерируй|собери|сформируй|напиши)\s+/iu, '')
    .replace(/^(?:мне\s+)?(?:нужна|нужно|нужен|хочу)\s+/iu, '')
    .replace(/^(?:краткую|подробную|короткую|большую|небольшую)\s+/iu, '')
    .replace(/^(?:презентацию|презентация|доклад|слайды|материал)\s+/iu, '')
    .replace(/^(?:по\s+теме|на\s+тему|тема[:\s-]*)\s*/iu, '')
    .trim();
}

function stripTrailingMeta(text) {
  return text
    .replace(/\s*,?\s*(?:на|из|около)\s*\d{1,2}\s*слайд(?:ов|а)?\.?$/iu, '')
    .replace(/\s*,?\s*для\s+(?:руководства|руководителей|топ-менеджмента|топ менеджмента|директора|директоров|заказчика|клиента|технических\s+специалистов|разработчиков|инженеров)\.?$/iu, '')
    .replace(/\s*,?\s*(?:в|в максимально)\s+(?:официальном|строгом|обзорном|аналитическом|деловом)\s+стиле\.?$/iu, '')
    .replace(/\s*,?\s*(?:без\s+rag|с\s+rag|по\s+документам|с\s+уч[её]том\s+файлов)\.?$/iu, '')
    .replace(/[\s,.:;!?-]+$/u, '')
    .trim();
}

function splitTopicAndRequirements(text) {
  const source = normalizeText(text);
  if (!source) return { topic: '', requirementsText: '' };

  const leadStripped = stripKnownLead(source)
    .replace(/\bпрезентац(?:ию|ия|ии|ией)?\b/giu, ' ')
    .replace(/\bдоклад\b/giu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const markers = [
    /\s*,\s*(?=с\s+(?:рисками|разделами|выводами|акцентом|фокусом|ограничениями))/iu,
    /\s+(?=с\s+(?:рисками|разделами|выводами|акцентом|фокусом|ограничениями))/iu,
    /\s+(?=включая\s+)/iu,
    /\s+(?=освети\s+)/iu,
    /\s+(?=добавь\s+)/iu,
    /\s+(?=нужно\s+(?:раскрыть|показать|осветить))/iu,
  ];

  for (const marker of markers) {
    const match = leadStripped.match(marker);
    if (!match || match.index == null) continue;
    const topic = stripTrailingMeta(leadStripped.slice(0, match.index));
    const requirementsText = leadStripped.slice(match.index).trim();
    if (topic) return { topic, requirementsText };
  }

  return { topic: stripTrailingMeta(leadStripped), requirementsText: '' };
}

/** Выделяет обязательные смысловые разделы, о которых попросил пользователь. */
function detectRequiredSections(text) {
  const source = normalizeText(text).toLowerCase();
  const found = [];
  const sectionMap = [
    ['риски и ограничения', /риск|ограничени|барьер|проблем/u],
    ['ожидаемый эффект', /эффект|выгода|результат|ценност/u],
    ['практическое применение', /практическ.*примен|использован|сценари/u],
    ['следующие шаги', /следующ.*шаг|план\s+действий|дорожн.*карт/u],
    ['сроки реализации', /срок|таймлайн|этапы/u],
    ['бюджет', /бюджет|стоимост|затрат/u],
  ];

  for (const [label, pattern] of sectionMap) {
    if (pattern.test(source)) found.push(label);
  }
  return normalizeRequiredSections(found);
}

/** Пытается выделить чистую тему из свободного русского запроса. */
function cleanTopic(rawRequest) {
  const original = normalizeText(rawRequest);
  if (!original) return '';
  const split = splitTopicAndRequirements(original);
  return split.topic || original;
}

/** Возвращает строковое значение из UI, если пользователь реально его заполнил. */
function parseExplicitValue(value) {
  const normalized = normalizeText(value);
  return normalized || null;
}

/** Унифицированно разбирает boolean, пришедший из формы. */
function toBool(value, fallback) {
  if (typeof value === 'boolean') return value;
  const normalized = normalizeText(value).toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return fallback;
}

/** Разбивает список обязательных разделов из UI по переводам строк и запятым. */
function splitRequiredSections(value) {
  return normalizeRequiredSections(
    normalizeText(value)
      .split(/\n|,/)
      .map((item) => item.trim())
      .filter(Boolean)
  );
}

function normalizeImageStyleMode(value) {
  const normalized = normalizeText(value).toLowerCase();
  return ['editorial_realistic', 'corporate_clean_illustration'].includes(normalized)
    ? normalized
    : DEFAULTS.imageStyleMode;
}

function normalizeImageSelectionMode(value) {
  const normalized = normalizeText(value).toLowerCase();
  return ['all_content', 'key_only'].includes(normalized)
    ? normalized
    : DEFAULTS.imageSelectionMode;
}

function resolveImageOptions(input = {}) {
  return {
    enabled: toBool(input.imageEnabled, DEFAULTS.imageEnabled),
    styleMode: normalizeImageStyleMode(input.imageStyleMode),
    selectionMode: normalizeImageSelectionMode(input.imageSelectionMode),
  };
}


/**
 * Главная функция модуля.
 * Собирает финальные настройки генерации с приоритетом:
 * 1) явные значения из UI,
 * 2) то, что удалось извлечь из свободного запроса,
 * 3) DEFAULTS.
 */
function resolveGenerationOptions(input = {}) {
  const requestText = normalizeText(input.request || input.prompt || input.topic || '');
  const parsedRequest = splitTopicAndRequirements(requestText);
  const inferred = {
    totalSlides: detectSlides(requestText),
    audience: detectAudience(requestText),
    goal: detectGoal(requestText),
    contentMode: detectContentMode(requestText),
    formality: detectFormality(requestText),
    requiredSections: detectRequiredSections(`${requestText}\n${parsedRequest.requirementsText}`),
    topic: cleanTopic(requestText),
  };

  const explicitRequiredSections = splitRequiredSections(input.requiredSections);

  const result = {
    request: requestText,
    topic: parseExplicitValue(input.topic) || inferred.topic || 'Тема презентации',
    totalSlides: inferred.totalSlides || DEFAULTS.totalSlides,
    useRag: toBool(input.useRag, DEFAULTS.useRag),
    goal: parseExplicitValue(input.goal) || inferred.goal || DEFAULTS.goal,
    audience: inferred.audience || DEFAULTS.audience,
    contentMode: inferred.contentMode || DEFAULTS.contentMode,
    formality: inferred.formality || DEFAULTS.formality,
    position: parseExplicitValue(input.position) || DEFAULTS.position,
    author: parseExplicitValue(input.author) || DEFAULTS.author,
    additionalInfo: parseExplicitValue(input.additionalInfo) || DEFAULTS.additionalInfo,
    requiredSections: explicitRequiredSections.length
      ? explicitRequiredSections
      : (inferred.requiredSections.length ? inferred.requiredSections : DEFAULTS.requiredSections),
    imageOptions: resolveImageOptions(input),
  };

  result.totalSlides = Math.max(3, Math.min(40, Number(result.totalSlides) || DEFAULTS.totalSlides));
  return result;
}

module.exports = {
  DEFAULTS,
  normalizeText,
  detectSlides,
  detectRequiredSections,
  splitTopicAndRequirements,
  cleanTopic,
  normalizeImageStyleMode,
  normalizeImageSelectionMode,
  resolveImageOptions,
  resolveGenerationOptions,
};
