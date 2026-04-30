import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { CONFIG } = require('./config.js');
const { computeDeckCounts } = require('./deck-helpers.js');
const { normalizeRequiredSections, matchesRequiredSection } = require('./required-sections.js');
// generate-from-topic.mjs
// ---------------------------------------------
// Главный LLM-пайплайн генерации презентации.
// Здесь строятся outline и слайды, выполняется post-validation,
// а также подмешивается RAG-контекст из документов.

const { retrieveRelevantChunks, retrieveRelevantChunksForQueries } = require('./rag.js');
const { createLogger } = require('./logger.js');
const { ProgressTracker } = require('./progress-tracker.js');

function stripFences(text) {

  return String(text || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
}

function extractBalancedJson(text) {
  const source = String(text || '');
  const obj = source.indexOf('{');
  const arr = source.indexOf('[');
  let start = -1;

  if (obj >= 0 && arr >= 0) start = Math.min(obj, arr);
  else start = Math.max(obj, arr);

  if (start < 0) return source;

  let inString = false;
  let escaped = false;
  let objDepth = 0;
  let arrDepth = 0;

  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];

    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{') objDepth += 1;
    else if (ch === '}') objDepth -= 1;
    else if (ch === '[') arrDepth += 1;
    else if (ch === ']') arrDepth -= 1;

    if ((ch === '}' || ch === ']') && objDepth === 0 && arrDepth === 0) {
      return source.slice(start, i + 1);
    }
  }

  return source.slice(start);
}

function countChar(text, char) {
  return (String(text || '').match(new RegExp(`\\${char}`, 'g')) || []).length;
}

function repairJsonText(text) {
  let current = String(text || '')
    .replace(/^[^\[{]*/, '')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u0000-\u0019]+/g, ' ')
    .replace(/,\s*([}\]])/g, '$1')
    .replace(/([\[{])\s*,/g, '$1')
    .replace(/,\s*,+/g, ',')
    .trim();

  current = current.replace(/(\n\s*\])(\n\s*\])(\n\s*\})\s*$/m, '\n    }\n  ]\n}');
  current = current.replace(/(\n\s*\])(\n\s*\])\s*$/m, '\n    }\n  ]');

  const openObj = countChar(current, '{');
  const closeObj = countChar(current, '}');
  if (openObj === closeObj + 1 && /\]\s*\}\s*$/.test(current)) {
    current = current.replace(/\]\s*\}\s*$/, '\n  }\n]\n}');
  }

  return current;
}


function tryParseWithRepair(text) {
  let current = String(text || '');

  function prevNonWsChar(source, pos) {
    for (let i = pos - 1; i >= 0; i -= 1) {
      const ch = source[i];
      if (!/\s/.test(ch)) return ch;
    }
    return '';
  }

  for (let attempt = 0; attempt < 14; attempt += 1) {
    try {
      return JSON.parse(current);
    } catch (error) {
      const repaired = repairJsonText(current);
      if (repaired !== current) {
        current = repaired;
        continue;
      }

      const message = String(error?.message || '');
      const match = message.match(/Unexpected token ([^\s]+) in JSON at position (\d+)/i);
      if (!match) throw error;

      const badToken = match[1];
      const pos = Number(match[2]);
      if (!Number.isFinite(pos) || pos < 0 || pos >= current.length) throw error;

      const before = current.slice(0, pos);
      const after = current.slice(pos);
      const prev = prevNonWsChar(current, pos);

      // Fix bare keys like: id: "slide_1"
      const bareKeyMatch = after.match(/^([A-Za-zА-Яа-яЁё_][A-Za-zА-Яа-яЁё0-9_\- ]*)\s*:/);
      if (bareKeyMatch) {
        const rawKey = bareKeyMatch[1];
        const key = rawKey.trim();
        const needComma = prev && prev !== '{' && prev !== '[' && prev !== ',';
        current = `${before}${needComma ? ',' : ''}"${key}"${after.slice(rawKey.length)}`;
        continue;
      }

      const quotedKeyMatch = after.match(/^"([^"\\]|\\.)+"\s*:/);
      if (quotedKeyMatch && prev && prev !== '{' && prev !== '[' && prev !== ',') {
        current = `${before},${after}`;
        continue;
      }

      if (badToken === '"' && prev && prev !== '[' && prev !== '{' && prev !== ',') {
        current = `${before},${after}`;
        continue;
      }

      if (badToken === ']') {
        if (countChar(before, '{') > countChar(before, '}')) {
          current = current.slice(0, pos) + '\n    }' + current.slice(pos);
          continue;
        }
        current = current.slice(0, pos) + current.slice(pos + 1);
        continue;
      }

      if (badToken === '}') {
        if (countChar(before, '[') > countChar(before, ']')) {
          current = current.slice(0, pos) + '\n  ]' + current.slice(pos);
          continue;
        }
        current = current.slice(0, pos) + current.slice(pos + 1);
        continue;
      }

      throw error;
    }
  }

  return JSON.parse(current);
}

function extractJson(text) {
  const cleaned = stripFences(text);
  const balanced = extractBalancedJson(cleaned);

  let lastError = null;
  for (const candidate of [cleaned, balanced, repairJsonText(cleaned), repairJsonText(balanced)]) {
    if (!candidate) continue;
    try {
      return tryParseWithRepair(candidate);
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error('GigaChat не вернул корректный JSON.');
}
function cleanText(v, fallback = '') {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : fallback;
}

function normalizeMultilineText(v, fallback = '') {
  return typeof v === 'string'
    ? v.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').map((line) => line.trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim()
    : fallback;
}

function slug(value) {
  return String(value || '').toLowerCase().replace(/[^a-zа-яё0-9]+/gi, '-').replace(/^-+|-+$/g, '');
}

const PLACEHOLDER_RE = /^(слайд\s*\d+|раздел\s*\d+|slide\s*\d+|section\s*\d+|заголовок|текст|пример|левая колонка|правая колонка|общая информация)$/i;
const META_TEXT_RE = /(слайд дополнен автоматически|материал структурирован|кратк(ом|ий) делов(ом|ой) формат|информация представлена|автоматически|для соблюдения заданного объ[её]ма|презентация подготовлена)/i;
const MARKET_TEXT_RE = /(рынк|рыночн|конкурент|конкуренц|лидер(?:ы|ов)?\s+рынка|дол[яи]\s+рынка|продаж|маркетинг|тренд|тенденц|динамик[аи]\s+рынка|сегмент|ценообразован|спрос|предложени|market|competitor|competition|sales|trend)/i;

function isMarketAnalysisRequested(options = {}) {
  const required = Array.isArray(options.requiredSections) ? options.requiredSections.join(' ') : String(options.requiredSections || '');
  const source = [
    options.request,
    options.topic,
    options.goal,
    options.contentMode,
    required,
  ].map((item) => cleanText(item)).join(' ');
  return MARKET_TEXT_RE.test(source);
}

function buildScopeGuardText(options = {}) {
  const topic = cleanText(options.topic, 'тема презентации');
  if (isMarketAnalysisRequested(options)) {
    return 'Пользователь запросил рыночный/аналитический ракурс, поэтому раскрывай рынок только в пределах темы «' + topic + '» и не подменяй тему другой отраслью.';
  }
  return 'Не подменяй тему «' + topic + '» рыночным, конкурентным, продажным или трендовым анализом. Если пользователь прямо не просил рынок/конкурентов/продажи/тенденции, раскрывай сам объект темы: что это такое, происхождение/контекст, особенности, состав или устройство, применение, преимущества и ограничения, практические выводы.';
}

function hasUnrequestedMarketText(value, options = {}) {
  return !isMarketAnalysisRequested(options) && MARKET_TEXT_RE.test(cleanText(value));
}

function isPlaceholder(v) {
  const s = cleanText(v).toLowerCase();
  return !s || PLACEHOLDER_RE.test(s);
}

function hasMetaText(v) {
  return META_TEXT_RE.test(cleanText(v));
}

function cleanBulletArray(arr, max = 5) {
  return (Array.isArray(arr) ? arr : [])
    .map((x) => cleanText(x))
    .filter((x) => x && !isPlaceholder(x) && !hasMetaText(x))
    .slice(0, max);
}

function uniqueByNormalized(arr) {
  const seen = new Set();
  const result = [];
  for (const item of arr) {
    const key = cleanText(item).toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(cleanText(item));
  }
  return result;
}

function monthUpperRu() {
  return new Intl.DateTimeFormat('ru-RU', { month: 'long' }).format(new Date()).toUpperCase();
}

function createDebugLogger(outputPath) {
  const debugDir = outputPath.replace(/\.pptx$/i, '.debug');
  const initPromise = CONFIG.debugSaveArtifacts ? fsp.mkdir(debugDir, { recursive: true }) : Promise.resolve();
  let counter = 0;
  return {
    dir: debugDir,
    async ready() {
      await initPromise;
      return debugDir;
    },
    async write(name, data) {
      if (!CONFIG.debugSaveArtifacts) return null;
      await initPromise;
      counter += 1;
      const safeName = `${String(counter).padStart(2, '0')}_${slug(name) || 'step'}`;
      const ext = typeof data === 'string' ? 'txt' : 'json';
      const filePath = path.join(debugDir, `${safeName}.${ext}`);
      const content = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
      await fsp.writeFile(filePath, content, 'utf8');
      return filePath;
    },
  };
}

function buildUserProfile(options) {
  const requiredSections = Array.isArray(options.requiredSections)
    ? options.requiredSections.map((item) => cleanText(item)).filter(Boolean)
    : String(options.requiredSections || '')
        .split(/\n|,/)
        .map((item) => cleanText(item))
        .filter(Boolean);

  return {
    goal: cleanText(options.goal, 'деловой доклад'),
    audience: cleanText(options.audience, 'руководство'),
    contentMode: cleanText(options.contentMode, 'аналитический'),
    formality: cleanText(options.formality, 'высокая'),
    requiredSections: normalizeRequiredSections(uniqueByNormalized(requiredSections)),
  };
}

function buildBriefText(options) {
  const profile = buildUserProfile(options);
  const requiredLine = profile.requiredSections.length
    ? `\nОбязательные разделы: ${profile.requiredSections.join('; ')}.`
    : '';
  return `
Цель презентации: ${profile.goal}.
Аудитория: ${profile.audience}.
Режим содержания: ${profile.contentMode}.
Степень формальности: ${profile.formality}.${requiredLine}`.trim();
}

function createProgressTracker(options, contentSlides) {
  const useOutlineRag = !!(options.useRag && Array.isArray(options.documentPaths) && options.documentPaths.length);
  const useSlideRag = useOutlineRag;
  const baseUnits = 1 + 1 + contentSlides + 1 + 1 + 1 + 1; // prepare + outline + slides + validation + editorial + serialize + pptx
  const ragUnits = (useOutlineRag ? 1 : 0) + (useSlideRag ? 1 : 0);
  const tracker = new ProgressTracker({
    onProgress: options.onProgress,
    totalUnits: baseUnits + ragUnits,
  });
  return tracker;
}

function progressPayload(tracker, extra = {}) {
  return {
    ...tracker.getSnapshot(),
    progressMode: 'exact_units',
    ...extra,
  };
}

function reportProgress(onProgress, percent, stage, message, extra = {}) {
  if (typeof onProgress !== 'function') return;
  const normalizedPercent = Math.max(0, Math.min(100, Number(percent) || 0));
  onProgress({ percent: normalizedPercent, stage, message, ...extra });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Собирает HTTP-конфиг для локального LLM gateway по IP/внутреннему URL. */
function getNetConfig() {
  const llm = CONFIG.llm || {};
  const baseUrl = String(llm.baseUrl || 'http://127.0.0.1:8080').replace(/\/+$/, '');
  const chatPathRaw = String(llm.chatPath || '/chat/completions').trim() || '/chat/completions';
  const chatPath = chatPathRaw.startsWith('/') ? chatPathRaw : `/${chatPathRaw}`;
  return {
    baseUrl,
    chatPath,
    chatUrl: llm.chatUrl || `${baseUrl}${chatPath}`,
    model: llm.model || '',
    apiKey: llm.apiKey || '',
    authHeaderName: llm.authHeaderName || 'Authorization',
    authScheme: llm.authScheme || 'Bearer',
    hostHeader: llm.hostHeader || '',
    extraHeaders: llm.extraHeadersJson || '',
    timeoutMs: Math.max(5000, Number(llm.timeoutMs || 90000) || 90000),
    maxRetries: Math.max(1, Number(llm.maxRetries || 4) || 4),
    baseDelayMs: Math.max(250, Number(llm.baseDelayMs || 1200) || 1200),
    maxTokens: Math.max(256, Math.min(8192, Number(process.env.LLM_MAX_TOKENS || llm.maxTokens || 2048) || 2048)),
    jsonMode: String(process.env.LLM_JSON_MODE ?? 'true').trim().toLowerCase() !== 'false',
    verifySsl: llm.verifySsl !== false,
    forceNoTools: llm.forceNoTools !== false,
    protocol: String(llm.protocol || 'openai').toLowerCase(),
  };
}

function resolveModelName(value) {
  const candidate = String(value ?? '').trim();
  if (!candidate) return '';
  const normalized = candidate.toLowerCase();
  if (candidate === '.' || normalized === 'auto') return '';
  return candidate;
}

function shouldRetryHttp(status) {
  return [408, 409, 425, 429, 500, 502, 503, 504].includes(Number(status));
}

/** Выполняет HTTP-запрос к LLM с таймаутом и retry на сетевые/5xx ошибки. */
async function fetchWithTimeoutAndRetry(url, init, meta = {}) {
  const { timeoutMs, maxRetries, baseDelayMs } = getNetConfig();
  let lastError = null;

  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`timeout_${meta.label || 'request'}_${timeoutMs}ms`)), timeoutMs);

    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);

      if (!response.ok && shouldRetryHttp(response.status) && attempt < maxRetries) {
        const body = await response.text();
        lastError = new Error(`${meta.label || 'request'}_retryable_http_${response.status}: ${body}`);
        await sleep(baseDelayMs * attempt);
        continue;
      }

      return response;
    } catch (error) {
      clearTimeout(timer);
      lastError = error;
      const message = String(error?.message || error || '');
      const retryable = /timeout_|AbortError|fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up/i.test(message);
      if (!retryable || attempt >= maxRetries) throw error;
      await sleep(baseDelayMs * attempt);
    }
  }

  throw lastError || new Error(`${meta.label || 'request'} failed`);
}

/** Формирует итоговые заголовки авторизации и совместимости для LLM-запроса. */
function buildLlmHeaders(net) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  if (net.hostHeader) headers.Host = net.hostHeader;

  if (net.apiKey) {
    headers[net.authHeaderName || 'Authorization'] = net.authScheme
      ? `${net.authScheme} ${net.apiKey}`
      : net.apiKey;
  }

  if (net.extraHeaders) {
    try {
      const parsed = JSON.parse(net.extraHeaders);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        Object.assign(headers, parsed);
      }
    } catch {
      // ignore malformed optional headers json
    }
  }

  return headers;
}

function extractLlmText(responseBody) {
  const message = responseBody?.choices?.[0]?.message || null;
  const content = message?.content;
  if (typeof content === 'string' && content.trim()) return content.trim();
  if (Array.isArray(content)) {
    const joined = content.map((item) => (typeof item === 'string' ? item : item?.text || '')).join(' ').trim();
    if (joined) return joined;
  }
  if (typeof responseBody?.choices?.[0]?.text === 'string' && responseBody.choices[0].text.trim()) return responseBody.choices[0].text.trim();
  if (typeof responseBody?.result === 'string' && responseBody.result.trim()) return responseBody.result.trim();
  if (typeof responseBody?.response === 'string' && responseBody.response.trim()) return responseBody.response.trim();
  const keys = responseBody && typeof responseBody === 'object' ? Object.keys(responseBody).join(', ') : '';
  throw new Error(`LLM response has no supported text field. Found keys: ${keys || 'none'}`);
}

function buildLlmRequestPayload(model, payload, net = getNetConfig()) {
  const resolvedModel = resolveModelName(model || net.model);
  const body = {
    ...(resolvedModel ? { model: resolvedModel } : {}),
    stream: false,
    ...payload,
  };
  if (net.maxTokens && body.max_tokens == null) {
    body.max_tokens = net.maxTokens;
  }
  if (net.jsonMode && body.response_format == null) {
    body.response_format = { type: 'json_object' };
  }
  if (net.forceNoTools) {
    if (net.protocol === 'legacy-openai') body.function_call = 'none';
    else body.tool_choice = 'none';
  }
  return body;
}

/** Единая точка вызова LLM. Проект ожидает только обычный text content без tools/functions. */
async function callLlm(model, payload) {
    const net = getNetConfig();
    if (!net.verifySsl) {
        process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
    }

    const body = buildLlmRequestPayload(model, payload, net);
    const response = await fetchWithTimeoutAndRetry(net.chatUrl, {
        method: 'POST',
        headers: buildLlmHeaders(net),
        body: JSON.stringify(body),
    }, {label: 'llm_http'});

    const text = await response.text();

    let responseBody = null;
    try {
        responseBody = JSON.parse(text);
    } catch (err) {
        throw new Error(`LLM вернул невалидный JSON: ${text}`);
    }

    if (!response.ok) {
        throw new Error(`LLM HTTP error ${response.status}: ${text}`);
    }

    const message = responseBody?.choices?.[0]?.message || null;
    const hasToolMode =
        !!message?.function_call ||
        (Array.isArray(message?.tool_calls) && message.tool_calls.length > 0) ||
        !!responseBody?.function_call ||
        (Array.isArray(responseBody?.tool_calls) && responseBody.tool_calls.length > 0);

    if (hasToolMode) {
        throw new Error('В ответе LLM обнаружен function/tool режим. Проект gigaglavk_offline ожидает только текстовый контент.');
    }

    responseBody._gigaglavk_text = extractLlmText(responseBody);
    return responseBody;
}

/** Просит LLM вернуть JSON и при необходимости повторяет попытку с repair-парсингом. */
async function llmJson({ model, system, user, temperature = 0.2, logger, tag }) {
  let lastError = null;

  const maxJsonAttempts = Math.max(1, Math.min(3, Number(process.env.LLM_JSON_ATTEMPTS || 1) || 1));

  for (let attempt = 1; attempt <= maxJsonAttempts; attempt += 1) {
    const response = await callLlm(model, {
      temperature,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    });
    const content = extractLlmText(response);
    if (!content) throw new Error('GigaChat вернул пустой ответ.');
    if (logger && tag) await logger.write(`${tag}_raw_${attempt}`, content);

    try {
      const json = extractJson(content);
      if (logger && tag) await logger.write(`${tag}_json_${attempt}`, json);
      return json;
    } catch (error) {
      lastError = error;
      if (logger && tag) await logger.write(`${tag}_parse_error_${attempt}`, { error: error.message || String(error) });
    }
  }

  throw lastError || new Error('GigaChat не вернул корректный JSON после повторов.');
}

function resolveCoverTitle(rawCover, options = {}) {
    const explicitTitle = cleanText(options.coverTitle || options.title || '');
    if (explicitTitle) return explicitTitle;
    const topic = cleanText(options.topic || '');
    if (topic) return topic;
    const modelTitle = cleanText(rawCover?.title || '');
    return modelTitle || 'Тема презентации';
}

function normalizeCover(rawCover, options = {}) {
    return {
        title: resolveCoverTitle(rawCover, options),
        year: cleanText(rawCover?.year, String(new Date().getFullYear())),
        month: cleanText(rawCover?.month, monthUpperRu()),
        additionalInfo: normalizeMultilineText(
            options.additionalInfo || rawCover?.additionalInfo,
            'Поле для доп. информации\nЭкз. № 1'
        ).replace(' Экз.', '\nЭкз.'),
        position: cleanText(
            options.position || rawCover?.position,
            'Руководитель проекта'
        ),
        author: cleanText(
            options.author || rawCover?.author,
            'Иванов И.И.'
        ),
    };
}

function normalizeOutlineItem(item, idx) {
  const allowedType = ['content', 'two-column', 'checklist', 'divider'].includes(cleanText(item?.type).toLowerCase())
    ? cleanText(item.type).toLowerCase()
    : 'content';

  const keyPoints = uniqueByNormalized((Array.isArray(item?.keyPoints) ? item.keyPoints : []).map((x) => cleanText(x))).slice(0, 5);
  return {
    id: cleanText(item?.id, `slide_${idx + 1}`),
    type: allowedType,
    header: cleanText(item?.header || item?.section || ''),
    title: cleanText(item?.title || ''),
    purpose: cleanText(item?.purpose || ''),
    ragQuery: cleanText(item?.ragQuery || item?.query || item?.title || ''),
    keyPoints,
  };
}


function cleanupOutlineItems(rawOutline, options) {
  const expected = computeDeckCounts(options.totalSlides).contentSlides;
  let outline = (Array.isArray(rawOutline) ? rawOutline : []).map(normalizeOutlineItem);

  outline = outline.filter((item) => {
    const text = `${item.title} ${item.header} ${item.purpose}`.toLowerCase();
    if (!item.title) return false;
    if (/\b(?:cover|closing)\b/.test(text)) return false;
    if (/титул|титульный слайд|обложка/i.test(text)) return false;
    if (/спасибо за внимание|доклад закончил/i.test(text)) return false;
    return true;
  });

  if (outline.length > expected) outline = outline.slice(0, expected);
  return outline;
}

function buildAutoOutlineItem(options, index, preferredTitle = '') {
  const topic = cleanText(options.topic, 'Тема презентации');
  const title = cleanText(preferredTitle, `${topic}: аспект ${index + 1}`);
  return normalizeOutlineItem({
    id: `slide_${index + 1}`,
    type: 'content',
    header: 'Основная часть',
    title,
    purpose: `Раскрыть аспект темы: ${title}`,
    ragQuery: title,
    keyPoints: [
      `Текущее состояние по теме: ${title}`,
      'Ключевые факты и практические выводы',
      `Значение для темы «${topic}»`,
    ],
  }, index);
}

function ensureOutlineCount(rawOutline, options) {
  const expected = computeDeckCounts(options.totalSlides).contentSlides;
  const outline = cleanupOutlineItems(rawOutline, options);
  if (outline.length >= expected) return outline.slice(0, expected);

  const existingTitles = new Set(outline.map((item) => item.title.toLowerCase()));
  const profile = buildUserProfile(options);
  const missingRequired = profile.requiredSections.filter((section) =>
    !outline.some((item) => matchesRequiredSection(`${item.title} ${item.header} ${item.purpose}`, section))
  );
  const neutralFallbackTitles = [
    'Что это такое',
    'Происхождение и контекст',
    'Ключевые особенности',
    'Состав и устройство',
    'Практическое применение',
    'Преимущества и ограничения',
    'Выводы и рекомендации',
  ];
  const marketFallbackTitles = [
    'Понятие и назначение',
    'Ключевые возможности',
    'Практическое применение',
    'Ограничения и риски',
    'Рекомендации по использованию',
    'Ожидаемый эффект',
  ];
  const fallbackTitles = [
    ...missingRequired,
    ...(isMarketAnalysisRequested(options) ? marketFallbackTitles : neutralFallbackTitles),
  ];

  let guard = 0;
  while (outline.length < expected && guard < 20) {
    let title = cleanText(fallbackTitles[guard], '');
    if (!title) title = `${cleanText(options.topic, 'Тема презентации')}: аспект ${outline.length + 1}`;
    if (existingTitles.has(title.toLowerCase())) {
      title = `${title} — аспект ${outline.length + 1}`;
    }
    const item = buildAutoOutlineItem(options, outline.length, title);
    outline.push(item);
    existingTitles.add(item.title.toLowerCase());
    guard += 1;
  }

  return outline.slice(0, expected);
}

function validateOutline(outline, options) {
  const issues = [];
  const contentSlides = computeDeckCounts(options.totalSlides).contentSlides;
  if (!Array.isArray(outline) || outline.length !== contentSlides) {
    issues.push(`outline_count_expected_${contentSlides}`);
  }

  const titles = new Set();
  let contentCount = 0;
  outline.forEach((item, idx) => {
    if (item.type === 'content') contentCount += 1;
    if (isPlaceholder(item.title)) issues.push(`outline_${idx + 1}_bad_title`);
    if (titles.has(item.title.toLowerCase())) issues.push(`outline_${idx + 1}_duplicate_title`);
    titles.add(item.title.toLowerCase());
    if (!item.ragQuery) issues.push(`outline_${idx + 1}_missing_query`);
    if (hasUnrequestedMarketText(`${item.header} ${item.title} ${item.purpose} ${item.ragQuery} ${(item.keyPoints || []).join(' ')}`, options)) {
      issues.push(`outline_${idx + 1}_unrequested_market_analysis`);
    }
  });

  if (contentCount < Math.ceil(contentSlides * 0.7)) {
    issues.push('outline_content_ratio_below_70_percent');
  }

  const required = buildUserProfile(options).requiredSections;
  for (const section of required) {
    const found = outline.some((item) => matchesRequiredSection(`${item.title} ${item.header} ${item.purpose}`, section));
    if (!found) issues.push(`outline_missing_required_section:${section}`);
  }

  return issues;
}


function isDevFastMockLlmEnabled() {
  return String(process.env.DEV_FAST_MOCK_LLM || '').trim().toLowerCase() === 'true';
}

function buildDeterministicOutline(options) {
  const { contentSlides } = computeDeckCounts(options.totalSlides);
  const profile = buildUserProfile(options);
  const required = profile.requiredSections.length ? profile.requiredSections : [
    'Цель и контекст',
    'Текущее состояние',
    'Архитектура решения',
    'Риски и ограничения',
    'Ожидаемый эффект',
    'Следующие шаги',
  ];

  const fallbackTitles = [
    'Цель и управленческий контекст',
    'Текущее состояние и исходные ограничения',
    'Предлагаемый подход',
    'Архитектура и ключевые компоненты',
    'Риски, ограничения и контрольные меры',
    'Ожидаемый эффект',
    'План внедрения',
    'Следующие шаги',
    'Метрики контроля результата',
    'Организационная модель',
    'Ресурсы и ответственность',
    'Итоговые выводы',
  ];

  const titlePool = [
    ...required,
    ...fallbackTitles,
    'Практическая применимость',
    'Экономика и ресурсы',
    'Организационные изменения',
    'Контроль качества',
    'Дорожная карта',
    'Решения для руководства',
  ]
    .map((item) => cleanText(item))
    .filter(Boolean);

  const usedTitles = new Set();

  const makeUniqueTitle = (index) => {
    const base = titlePool[index] || `${options.topic}: раздел ${index + 1}`;
    let title = base;
    let suffix = 2;

    // В mock-режиме валидатор должен проверять layout, а не спотыкаться о повторы заголовков.
    while (usedTitles.has(title.toLowerCase())) {
      title = `${base}: часть ${suffix}`;
      suffix += 1;
    }

    usedTitles.add(title.toLowerCase());
    return title;
  };

  const outline = Array.from({ length: contentSlides }, (_, index) => {
    const title = makeUniqueTitle(index);

    return {
      id: `slide_${index + 1}`,
      type: 'content',
      header: index === 0 ? 'Вводная часть' : index === contentSlides - 1 ? 'Выводы' : 'Основная часть',
      title,
      purpose: `Кратко раскрыть аспект: ${title}`,
      ragQuery: `${options.topic} ${title}`,
      keyPoints: [
        `Связь с темой: ${options.topic}`,
        `Ключевые решения и ограничения по разделу «${title}»`,
        'Практический вывод для руководства',
      ],
    };
  });

  return {
    cover: normalizeCover({
      title: options.topic,
      year: '2026',
      month: 'АПРЕЛЬ',
      additionalInfo: options.additionalInfo,
      position: options.position,
      author: options.author,
    }, options),
    outline,
  };
}

function buildDeterministicSlide(options, outlineItem) {
  const title = cleanText(outlineItem.title) || 'Содержательный слайд';
  const keyPoints = Array.isArray(outlineItem.keyPoints) && outlineItem.keyPoints.length
    ? outlineItem.keyPoints
    : [
      `Связь с темой: ${options.topic}`,
      'Ключевое управленческое решение',
      'Практический вывод и следующий шаг',
    ];

  return {
    type: 'content',
    header: cleanText(outlineItem.header) || 'Основная часть',
    title,
    lead: `Слайд фиксирует главное по направлению «${title}» в рамках темы «${options.topic}».`,
    bullets: keyPoints.slice(0, 5).map((item) => cleanText(item)).filter(Boolean),
    note: `Вывод: раздел «${title}» должен быть связан с практическими действиями, ответственностью и измеримым результатом.`,
  };
}

function buildOutlinePrompt(options) {
    const { totalSlides, contentSlides } = computeDeckCounts(options.totalSlides);
    const profileText = buildBriefText(options);
    const outlineContext = cleanText(options.outlineContext || '');
    const outlineContextBlock = outlineContext
        ? `
Краткий фактический контекст по источникам:
${outlineContext}
`
        : '';

    const coverAdditionalInfo = JSON.stringify(options.additionalInfo || 'Поле для доп. информации\nЭкз. № 1');
    const coverPosition = JSON.stringify(options.position || 'Руководитель проекта');
    const coverAuthor = JSON.stringify(options.author || 'Иванов И.И.');

    return `Ты проектируешь структуру официальной презентации на русском языке.
Верни только корректный JSON без markdown и комментариев.

${profileText}
Тема: ${options.topic}.
Смысловая рамка: ${buildScopeGuardText(options)}
Нужно ровно ${contentSlides} содержательных слайдов между титулом и финалом.
Минимум 70% содержательных слайдов должны быть типа content.
Не добавляй closing или титульный слайд в outline.
Запрещены заголовки и секции-плейсхолдеры вроде "Слайд 2", "Раздел 3", "Общая информация".
Каждый слайд должен иметь уникальный смысл, без дублей.
Для каждого слайда укажи короткий ragQuery, по которому потом будет найден релевантный контекст в документах.
Для каждого слайда укажи 3-5 keyPoints — что обязательно раскрыть на этом слайде.
${outlineContextBlock}
Верни JSON вида:
{
  "cover": {
    "title": "...",
    "year": "2026",
    "month": "АПРЕЛЬ",
    "additionalInfo": ${coverAdditionalInfo},
    "position": ${coverPosition},
    "author": ${coverAuthor}
  },
  "outline": [
    {
      "id": "slide_1",
      "type": "content",
      "header": "Раздел доклада",
      "title": "Осмысленный заголовок",
      "purpose": "Зачем нужен этот слайд",
      "ragQuery": "короткий поисковый запрос по теме слайда",
      "keyPoints": ["...", "...", "..."]
    }
  ]
}`;
}

function buildOutlineRepairPrompt(options, currentOutline, issues) {
    const { totalSlides, contentSlides } = computeDeckCounts(options.totalSlides);
    const coverAdditionalInfo = JSON.stringify(options.additionalInfo || 'Поле для доп. информации\nЭкз. № 1');
    const coverPosition = JSON.stringify(options.position || 'Руководитель проекта');
    const coverAuthor = JSON.stringify(options.author || 'Иванов И.И.');

    return `Исправь outline официальной презентации. Верни только JSON без markdown.

Тема: ${options.topic}
${buildBriefText(options)}
Смысловая рамка: ${buildScopeGuardText(options)}
Нужно ровно ${contentSlides} содержательных слайдов между титулом и финалом.
Не включай титульный слайд.
Не включай closing, "Спасибо за внимание" или "Доклад закончил".
Если элементов больше — сократи до ${contentSlides}.
Если элементов меньше — дострой до ${contentSlides}.
Текущий outline содержит ошибки:
${issues.map((item) => `- ${item}`).join('\n')}

Исправь структуру так, чтобы:
- не было плейсхолдеров;
- не было дубликатов;
- минимум 70% слайдов были типа content;
- каждый слайд имел осмысленные keyPoints и ragQuery;
- обязательные разделы присутствовали явно или в близкой по смыслу формулировке;
- для обязательных разделов допустимы синонимы, но смысл должен быть однозначно распознаваем.

Например:
- "вводная информация" можно раскрыть как "введение", "общее описание", "контекст";
- "характеристики" можно раскрыть как "свойства", "особенности", "ключевые параметры";
- "применение" можно раскрыть как "использование", "сценарии использования", "практическое применение".

Верни JSON вида:
{
  "cover": {
    "title": "...",
    "year": "2026",
    "month": "АПРЕЛЬ",
    "additionalInfo": ${coverAdditionalInfo},
    "position": ${coverPosition},
    "author": ${coverAuthor}
  },
  "outline": [ ... ровно ${contentSlides} элементов ... ]
}

Текущий JSON:
${JSON.stringify({outline: currentOutline}, null, 2)}`;
}

async function generateOutline(model, options, logger) {
  if (isDevFastMockLlmEnabled()) {
    const deterministic = buildDeterministicOutline(options);
    await logger.write('outline_dev_fast_mock', deterministic);
    return deterministic;
  }

  const system = 'Ты формируешь только структурированный JSON по схеме. Никаких комментариев.';
  let payload = await llmJson({
    model,
    system,
    user: buildOutlinePrompt(options),
    temperature: 0.1,
    logger,
    tag: 'outline_attempt_1',
  });

  let cover = normalizeCover(payload.cover, options);
  let outline = ensureOutlineCount(Array.isArray(payload.outline) ? payload.outline : [], options);
  let issues = validateOutline(outline, options);

  for (let attempt = 2; issues.length && attempt <= 3; attempt += 1) {
    payload = await llmJson({
      model,
      system,
      user: buildOutlineRepairPrompt(options, outline, issues),
      temperature: 0,
      logger,
      tag: `outline_attempt_${attempt}`,
    });
    cover = normalizeCover(payload.cover || cover, options);
    outline = ensureOutlineCount(Array.isArray(payload.outline) ? payload.outline : [], options);
    issues = validateOutline(outline, options);
  }

  if (issues.length) {
    await logger.write('outline_validation_issues', issues);
    throw new Error(`Не удалось получить качественный outline презентации: ${issues.join(', ')}`);
  }

  await logger.write('outline_final', { cover, outline });
  return { cover, outline };
}

function normalizeSlide(rawSlide, outlineItem) {
  const type = ['content', 'two-column', 'checklist', 'divider'].includes(cleanText(rawSlide?.type).toLowerCase())
    ? cleanText(rawSlide?.type).toLowerCase()
    : outlineItem.type || 'content';

  if (type === 'two-column') {
    return {
      type,
      header: cleanText(rawSlide?.header, outlineItem.header || outlineItem.title),
      title: cleanText(rawSlide?.title, outlineItem.title),
      columns: (Array.isArray(rawSlide?.columns) ? rawSlide.columns : []).slice(0, 2).map((col) => ({
        title: cleanText(col?.title),
        items: cleanBulletArray(col?.items || [], 4),
      })),
      bottomLine: cleanText(rawSlide?.bottomLine || rawSlide?.note || ''),
    };
  }

  if (type === 'checklist') {
    return {
      type,
      header: cleanText(rawSlide?.header, outlineItem.header || outlineItem.title),
      title: cleanText(rawSlide?.title, outlineItem.title),
      rows: (Array.isArray(rawSlide?.rows) ? rawSlide.rows : []).slice(0, 5).map((row) => ({
        done: !!row?.done,
        text: cleanText(row?.text),
        owner: cleanText(row?.owner),
      })),
      note: cleanText(rawSlide?.note || ''),
    };
  }

  if (type === 'divider') {
    return {
      type,
      header: cleanText(rawSlide?.header, outlineItem.header || 'Переход к следующему разделу'),
      title: cleanText(rawSlide?.title, outlineItem.title),
    };
  }

  return {
    type: 'content',
    header: cleanText(rawSlide?.header, outlineItem.header || outlineItem.title),
    title: cleanText(rawSlide?.title, outlineItem.title),
    lead: cleanText(rawSlide?.lead || rawSlide?.text || ''),
    bullets: cleanBulletArray(rawSlide?.bullets || outlineItem.keyPoints || [], 5),
    note: cleanText(rawSlide?.note || rawSlide?.bottomLine || ''),
  };
}

function validateSlide(slide, outlineItem, options = {}, deckContext = []) {
  const issues = [];
  const topic = cleanText(options.topic || options);
  const combined = `${slide.header} ${slide.title} ${slide.lead || ''} ${(slide.bullets || []).join(' ')} ${slide.note || ''}`;

  if (isPlaceholder(slide.title)) issues.push('bad_title');
  if (isPlaceholder(slide.header)) issues.push('bad_header');
  if (hasMetaText(combined)) issues.push('meta_text_detected');
  if (hasUnrequestedMarketText(combined, options)) issues.push('unrequested_market_analysis');

  if (slide.type === 'content') {
    if (cleanText(slide.lead).length < 45) issues.push('lead_too_short');
    if ((slide.bullets || []).length < 3) issues.push('too_few_bullets');
    if ((slide.bullets || []).length > 5) issues.push('too_many_bullets');
    if (cleanText(slide.note).length < 18) issues.push('note_too_short');
  }

  if (slide.type === 'two-column') {
    if (!Array.isArray(slide.columns) || slide.columns.length < 2) issues.push('two_column_incomplete');
    for (const col of slide.columns || []) {
      if (isPlaceholder(col.title) || (col.items || []).length < 2) issues.push('two_column_weak');
    }
    if (cleanText(slide.bottomLine).length < 18) issues.push('bottom_line_too_short');
  }

  if (slide.type === 'checklist') {
    if (!Array.isArray(slide.rows) || slide.rows.length < 4) issues.push('checklist_too_short');
    if ((slide.rows || []).some((row) => isPlaceholder(row.text))) issues.push('checklist_placeholder');
    if (cleanText(slide.note).length < 18) issues.push('checklist_note_too_short');
  }

  const titleNorm = slide.title.toLowerCase();
  const duplicates = deckContext.filter((item) => item.title.toLowerCase() === titleNorm);
  if (duplicates.length) issues.push('duplicate_title_in_deck');

  const queryTokens = uniqueByNormalized([outlineItem.title, outlineItem.ragQuery, topic]
    .join(' ')
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 3));
  const overlap = queryTokens.filter((token) => combined.toLowerCase().includes(token)).length;
  if (queryTokens.length && overlap === 0) issues.push('weak_topic_alignment');

  return uniqueByNormalized(issues);
}

function buildSlidePrompt(options, outlineItem, ragContext) {
  const ragBlock = ragContext
    ? `\nИспользуй только релевантные факты из источников ниже. Не выдумывай конкретику, которой нет в контексте.\n${ragContext}\n`
    : '\nКонтекст по документам отсутствует. Пиши аккуратно, без выдуманных цифр и событий.\n';

  return `Сформируй один слайд официальной презентации на русском языке.
Верни только JSON без markdown и пояснений.

Тема презентации: ${options.topic}
${buildBriefText(options)}
Смысловая рамка: ${buildScopeGuardText(options)}
Тип слайда: ${outlineItem.type}
Секция: ${outlineItem.header}
Заголовок: ${outlineItem.title}
Назначение: ${outlineItem.purpose}
Обязательные акценты: ${outlineItem.keyPoints.join('; ')}
Поисковый запрос для контекста: ${outlineItem.ragQuery}
${ragBlock}
Требования к качеству:
- никаких плейсхолдеров;
- никаких фраз о том, что материал структурирован, оформлен автоматически или пригоден для доклада;
- формулировки короткие, деловые, конкретные;
- не повторяй одно и то же разными словами;
- note или bottomLine должен содержать реальный вывод по сути, а не техническую фразу.

Если тип content, верни поля: type, header, title, lead, bullets (3-5), note.
Если тип two-column, верни поля: type, header, title, columns (2 колонки по 3-4 пункта), bottomLine.
Если тип checklist, верни поля: type, header, title, rows (4-5), note.
Если тип divider, верни поля: type, header, title.`;
}

function buildSlideRepairPrompt(options, outlineItem, ragContext, brokenSlide, issues) {
  return `Исправь проблемный слайд официальной презентации. Верни только JSON без markdown.

Тема презентации: ${options.topic}
${buildBriefText(options)}
Смысловая рамка: ${buildScopeGuardText(options)}
Контур слайда: ${JSON.stringify(outlineItem, null, 2)}
Текущий слайд: ${JSON.stringify(brokenSlide, null, 2)}
Проблемы, которые нужно устранить:
${issues.map((item) => `- ${item}`).join('\n')}

${ragContext ? `Релевантный контекст источников:\n${ragContext}\n` : 'Контекст источников отсутствует. Не выдумывай факты.\n'}
Сохрани смысл слайда, но перепиши его качественно и конкретно.`;
}

async function generateSlideWithRetries(model, options, outlineItem, ragContext, deckContext, logger) {
  if (isDevFastMockLlmEnabled()) {
    const slide = normalizeSlide(buildDeterministicSlide(options, outlineItem), outlineItem);
    await logger.write(`${outlineItem.id}_dev_fast_mock`, slide);
    return { slide, issues: [] };
  }

  const system = 'Ты формируешь только корректный JSON одного слайда. Никаких комментариев.';
  let slide = null;
  let issues = [];

  const maxSlideAttempts = Math.max(1, Math.min(3, Number(process.env.SLIDE_LLM_ATTEMPTS || 1) || 1));

  for (let attempt = 1; attempt <= maxSlideAttempts; attempt += 1) {
    const user = attempt === 1
      ? buildSlidePrompt(options, outlineItem, ragContext)
      : buildSlideRepairPrompt(options, outlineItem, ragContext, slide, issues);
    const raw = await llmJson({
      model,
      system,
      user,
      temperature: 0.25,
      logger,
      tag: `${outlineItem.id}_attempt_${attempt}`,
    });
    slide = normalizeSlide(raw, outlineItem);
    issues = validateSlide(slide, outlineItem, options, deckContext);
    if (!issues.length) return { slide, issues: [] };
  }

  return { slide, issues };
}

function validateDeck(slides, options) {
  const issues = [];
  const { totalSlides, contentSlides: contentCount } = computeDeckCounts(options.totalSlides);

  if (!Array.isArray(slides) || slides.length !== contentCount + 1) {
    issues.push('deck_slide_count_mismatch');
  }

  const closingIndices = [];
  const contentSlides = [];
  const titleMap = new Map();

  slides.forEach((slide, idx) => {
    if (slide.type === 'closing') closingIndices.push(idx);
    else {
      contentSlides.push(slide);
      const combined = `${slide.header || ''} ${slide.title || ''} ${slide.lead || ''} ${(slide.bullets || []).join(' ')} ${slide.note || ''}`;
      if (hasUnrequestedMarketText(combined, options)) issues.push(`unrequested_market_analysis:${idx + 1}`);
    }

    const title = cleanText(slide.title).toLowerCase();
    if (title) titleMap.set(title, (titleMap.get(title) || 0) + 1);
  });

  if (closingIndices.length !== 1) issues.push('closing_count_not_one');
  if (closingIndices[0] !== slides.length - 1) issues.push('closing_not_last');
  if (contentSlides.filter((item) => item.type === 'content').length < Math.ceil(contentCount * 0.7)) {
    issues.push('content_ratio_below_70_percent');
  }

  for (const [title, count] of titleMap.entries()) {
    if (title !== 'доклад закончил' && count > 1) issues.push(`duplicate_title:${title}`);
  }

  const required = buildUserProfile(options).requiredSections;
  for (const section of required) {
    const found = contentSlides.some((slide) => matchesRequiredSection(`${slide.title} ${slide.header} ${slide.lead || ''} ${(slide.bullets || []).join(' ')}`, section));
    if (!found) issues.push(`missing_required_section:${section}`);
  }

  return uniqueByNormalized(issues);
}

function buildEditorialPrompt(options, deck) {
  return `Ты редактор деловых презентаций. Улучши формулировки уже готовой структуры, не меняя дизайн, порядок слайдов, количество слайдов и типы.
Верни только JSON без markdown.

Тема: ${options.topic}
${buildBriefText(options)}

Что нужно улучшить:
- убрать повторы между слайдами;
- сделать заголовки точнее и деловее;
- переписать слабые lead и note так, чтобы они содержали смысловой вывод;
- оставить closing без изменений;
- не добавлять новые слайды и не удалять существующие.

JSON для редактуры:
${JSON.stringify(deck, null, 2)}`;
}

async function runEditorialPass(model, deck, options, logger) {
  const system = 'Ты возвращаешь только JSON той же структуры, но с улучшенными формулировками.';
  try {
    const edited = await llmJson({
      model,
      system,
      user: buildEditorialPrompt(options, deck),
      temperature: 0.15,
      logger,
      tag: 'editorial_pass',
    });

    const slides = (Array.isArray(edited?.slides) ? edited.slides : deck.slides).map((slide, idx) => {
      if (idx === deck.slides.length - 1) return deck.slides[idx];
      return normalizeSlide(slide, { type: deck.slides[idx].type, header: deck.slides[idx].header, title: deck.slides[idx].title, keyPoints: deck.slides[idx].bullets || [] });
    });

    const nextDeck = {
      cover: normalizeCover(edited?.cover || deck.cover, options),
      slides: [...slides.slice(0, deck.slides.length - 1), deck.slides[deck.slides.length - 1]],
    };

    const issues = validateDeck(nextDeck.slides, options);
    if (issues.length) {
      await logger.write('editorial_pass_issues', issues);
      return deck;
    }
    return nextDeck;
  } catch (error) {
    await logger.write('editorial_pass_error', { error: error.message || String(error) });
    return deck;
  }
}

async function generateSlides(model, outline, options, logger) {
  const slideQueries = outline.map((item, index) => ({
    id: item.id || `slide_${index + 1}`,
    label: item.title,
    query: item.ragQuery || item.title,
    maxChunks: 4,
  }));

  const tracker = options.progressTracker;
  let ragBySlide = new Map();
  let ragSummary = null;
  if (options.useRag && Array.isArray(options.documentPaths) && options.documentPaths.length) {
    tracker?.current('rag_slides', 'Подбираем контекст для каждого слайда', progressPayload(tracker, { outlineSlides: outline.length }));
    const batch = await retrieveRelevantChunksForQueries(slideQueries, options.documentPaths, {
      maxChunks: 4,
      embeddingProvider: options.ragEmbeddingProvider,
      embeddingModel: options.ragEmbeddingModel,
      requestId: options.requestId,
      logger: options.logger,
    });
    ragSummary = batch;
    await logger.write('rag_per_slide', batch);
    options.logger?.info?.('rag_per_slide_ready', { backend: batch.backend, totalChunks: batch.totalChunks, selectedChunks: batch.selectedChunks, fallbackReason: batch.fallbackReason || null });
    ragBySlide = new Map(batch.queries.map((item) => [item.id, item]));
    tracker?.step(1, 'rag_slides_done', 'Контекст по документам для слайдов подготовлен', progressPayload(tracker, { outlineSlides: outline.length }));
  }

  const slides = [];
  const validation = [];

  for (const [index, outlineItem] of outline.entries()) {
    tracker?.current('slide_generation', `Генерируется слайд ${index + 1} из ${outline.length}`, progressPayload(tracker, {
      currentSlide: index + 1,
      totalSlidesToGenerate: outline.length,
      currentSlideTitle: outlineItem.title,
      generatedSlides: slides.length,
      outlineSlides: outline.length,
    }));
    const ragContext = ragBySlide.get(outlineItem.id)?.context || '';
    const result = await generateSlideWithRetries(model, options, outlineItem, ragContext, slides, logger);
    slides.push(result.slide);
    validation.push({ slideId: outlineItem.id, title: result.slide?.title, issues: result.issues });
    tracker?.step(1, 'slide_generation', `Слайд ${index + 1} из ${outline.length} готов`, progressPayload(tracker, {
      currentSlide: index + 1,
      totalSlidesToGenerate: outline.length,
      currentSlideTitle: outlineItem.title,
      generatedSlides: slides.length,
      outlineSlides: outline.length,
    }));
  }

  return { slides, validation, ragSummary };
}

function parseCliArgs(argv) {
  const positional = [];
  const options = {};
  for (const arg of argv) {
    if (arg.startsWith('--slides=')) options.totalSlides = Number(arg.split('=')[1]);
    else if (arg.startsWith('--context-file=')) options.contextFile = arg.split('=')[1];
    else if (arg.startsWith('--position=')) options.position = arg.split('=')[1];
    else if (arg.startsWith('--author=')) options.author = arg.split('=')[1];
    else if (arg.startsWith('--additional-info=')) options.additionalInfo = arg.split('=')[1];
    else if (arg.startsWith('--goal=')) options.goal = arg.split('=')[1];
    else if (arg.startsWith('--audience=')) options.audience = arg.split('=')[1];
    else if (arg.startsWith('--content-mode=')) options.contentMode = arg.split('=')[1];
    else if (arg.startsWith('--formality=')) options.formality = arg.split('=')[1];
    else if (arg.startsWith('--required-sections=')) options.requiredSections = arg.split('=')[1];
    else positional.push(arg);
  }
  options.topic = cleanText(positional[0]);
  options.outputPath = positional[1];
  return options;
}

/** Главная функция генерации: outline -> слайды -> редакторский проход -> PPTX. */
export async function generatePresentationFromTopic(options) {
  const topic = cleanText(options.topic);
  if (!topic) throw new Error('Не задана тема презентации.');

  const requestId = options.requestId || crypto.randomUUID();
  const runLogger = createLogger({ component: 'generate', requestId, topic });
  const { totalSlides, contentSlides } = computeDeckCounts(options.totalSlides);
  const outputPath = path.resolve(process.cwd(), options.outputPath || 'generated_from_topic.pptx');
  const jsonPath = outputPath.replace(/\.pptx$/i, '.json');
  const logger = createDebugLogger(outputPath);
  await logger.ready();
  await logger.write('request', { requestId, topic, totalSlides, options: { ...options, documentPaths: (options.documentPaths || []).length } });

  const verifySsl = CONFIG.llm.verifySsl !== false;
  if (!verifySsl) {
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
    console.warn('ВНИМАНИЕ: проверка TLS-сертификатов отключена для тестового запуска.');
  }

  const documentPaths = Array.isArray(options.documentPaths) ? options.documentPaths.filter(Boolean) : [];
  const useRag = options.useRag !== false;

  const generationOptions = {
    ...options,
    topic,
    totalSlides,
    documentPaths,
    useRag,
    requestId,
    logger: runLogger,
  };

  const progressTracker = createProgressTracker(generationOptions, contentSlides);
  generationOptions.progressTracker = progressTracker;

  runLogger.info('generation_start', { totalSlides, contentSlides, useRag, documents: documentPaths.length, progressUnits: progressTracker.totalUnits });
  progressTracker.step(1, 'prepare', 'Параметры запроса разобраны', progressPayload(progressTracker));

  const model = resolveModelName(options.model || getNetConfig().model);

  let outlineRagSummary = null;
  if (useRag && documentPaths.length) {
    progressTracker.current('rag_outline', 'Анализируем загруженные документы', progressPayload(progressTracker));
    outlineRagSummary = await retrieveRelevantChunks(topic, documentPaths, {
      maxChunks: 6,
      embeddingProvider: options.ragEmbeddingProvider,
      embeddingModel: options.ragEmbeddingModel,
      requestId,
      logger: runLogger.child({ rag: 'outline' }),
    });
    generationOptions.directContext = outlineRagSummary.context;
    await logger.write('rag_outline', outlineRagSummary);
    progressTracker.step(1, 'rag_outline_done', 'Контекст по документам для outline подготовлен', progressPayload(progressTracker));
  } else if (options.directContext) {
    generationOptions.directContext = normalizeMultilineText(options.directContext);
  } else if (options.contextFile) {
    try {
      await fsp.access(options.contextFile, fs.constants.F_OK);
      generationOptions.directContext = normalizeMultilineText(await fsp.readFile(options.contextFile, 'utf8'));
    } catch {
      // ignore missing context file
    }
  }

  await logger.write('resolved-options', { ...generationOptions, documentPaths: generationOptions.documentPaths.length, onProgress: undefined, logger: undefined, progressTracker: undefined });

  progressTracker.current('outline_generation', 'Формируем outline презентации', progressPayload(progressTracker));
  const { cover, outline } = await generateOutline(model, generationOptions, logger);
  progressTracker.step(1, 'outline_done', 'Outline сформирован', progressPayload(progressTracker, { outlineSlides: outline.length }));

  const { slides: generatedContentSlides, validation: slideValidation, ragSummary } = await generateSlides(model, outline, generationOptions, logger);
  await logger.write('slide_validation_initial', slideValidation);

  const closing = { type: 'closing', title: 'ДОКЛАД ЗАКОНЧИЛ' };
  let deck = {
    cover,
    slides: [...generatedContentSlides, closing],
  };

  let deckIssues = validateDeck(deck.slides, generationOptions);
  await logger.write('deck_validation_before_editor', deckIssues);

  const badIndexes = new Set();
  if (deckIssues.length) {
    slideValidation.forEach((item, idx) => {
      if (item.issues.length) badIndexes.add(idx);
    });
    deckIssues.forEach((issue) => {
      const match = /^duplicate_title:(.+)$/.exec(issue);
      if (match) {
        deck.slides.forEach((slide, idx) => {
          if (idx < deck.slides.length - 1 && cleanText(slide.title).toLowerCase() === match[1]) badIndexes.add(idx);
        });
      }
    });
  }

  if (badIndexes.size) progressTracker.addTotalUnits(badIndexes.size);
  progressTracker.step(1, 'deck_validation', 'Проверяем и дорабатываем структуру слайдов', progressPayload(progressTracker, { validationIssues: deckIssues.length }));

  if (badIndexes.size) {
    for (const idx of badIndexes) {
      progressTracker.current('targeted_regen', `Перегенерируем проблемный слайд ${idx + 1} из ${contentSlides}`, progressPayload(progressTracker, {
        currentSlide: idx + 1,
        totalSlidesToGenerate: contentSlides,
      }));
      const outlineItem = outline[idx];
      const ragContext = ragSummary?.queries?.find((item) => item.id === outlineItem.id)?.context || '';
      const result = await generateSlideWithRetries(model, generationOptions, outlineItem, ragContext, deck.slides.slice(0, idx), logger);
      deck.slides[idx] = result.slide;
      progressTracker.step(1, 'targeted_regen', `Проблемный слайд ${idx + 1} исправлен`, progressPayload(progressTracker, {
        currentSlide: idx + 1,
        totalSlidesToGenerate: contentSlides,
      }));
    }

    deckIssues = validateDeck(deck.slides, generationOptions);
    await logger.write('deck_validation_after_targeted_regen', deckIssues);
  }

  const skipEditorialPass = isDevFastMockLlmEnabled() || String(process.env.SKIP_EDITORIAL_PASS || '').trim().toLowerCase() === 'true';
  if (skipEditorialPass) {
    await logger.write('editorial_pass_skipped', { reason: isDevFastMockLlmEnabled() ? 'DEV_FAST_MOCK_LLM' : 'SKIP_EDITORIAL_PASS' });
    deckIssues = validateDeck(deck.slides, generationOptions);
    await logger.write('deck_validation_final', deckIssues);
    progressTracker.step(1, 'editorial_pass_skipped', 'Редакторский проход пропущен в dev-fast режиме', progressPayload(progressTracker));
  } else {
    progressTracker.current('editorial_pass', 'Финальная редактура формулировок', progressPayload(progressTracker));
    deck = await runEditorialPass(model, deck, generationOptions, logger);
    deckIssues = validateDeck(deck.slides, generationOptions);
    await logger.write('deck_validation_final', deckIssues);
    progressTracker.step(1, 'editorial_pass_done', 'Редакторский проход завершён', progressPayload(progressTracker));
  }

  if (deckIssues.some((item) => /count|closing|content_ratio/.test(item))) {
    throw new Error(`Итоговая структура презентации невалидна: ${deckIssues.join(', ')}`);
  }

  let imageSummary = null;
  if (generationOptions.imageOptions?.enabled) {
    const { enrichDeckWithImages } = require('./image-orchestrator.js');
    progressTracker.current('building_image_prompts', 'Подготавливаем и генерируем изображения для слайдов', progressPayload(progressTracker));
    const imageResult = await enrichDeckWithImages({
      requestId,
      jobId: requestId,
      userId: options.userId || 'anonymous',
      deckPlan: deck,
      generationOptions,
      config: CONFIG,
      logger: runLogger.child({ component: 'image-orchestrator' }),
      progress: progressTracker,
      paths: { outputDir: path.dirname(outputPath) },
    });
    deck = imageResult.deckPlan;
    imageSummary = imageResult.summary;
    await logger.write('images_summary', imageSummary);
  }

  const report = {
    topic,
    totalSlides,
    profile: buildUserProfile(generationOptions),
    outlineSlides: outline.length,
    debugDir: logger.dir,
    issues: deckIssues,
    slideValidation,
    rag: {
      outline: outlineRagSummary,
      perSlide: ragSummary,
    },
    images: imageSummary,
    progress: progressTracker.getSnapshot(),
  };

  await logger.write('generation_report', report);
  runLogger.info('generation_report', { issues: deckIssues.length, debugDir: logger.dir, ragOutlineBackend: outlineRagSummary?.backend || null, ragSlidesBackend: ragSummary?.backend || null, progress: progressTracker.getSnapshot() });

  progressTracker.current('serialize', 'Сохраняем JSON-описание презентации', progressPayload(progressTracker));
  await fsp.writeFile(jsonPath, JSON.stringify(deck, null, 2), 'utf8');
  progressTracker.step(1, 'serialize_done', 'JSON-описание презентации сохранено', progressPayload(progressTracker));

  progressTracker.current('pptx_build', 'Собираем PowerPoint файл', progressPayload(progressTracker));
  const { build } = require('./generator.js');
  await build(jsonPath, outputPath);
  progressTracker.step(1, 'done', 'Презентация успешно сформирована', progressPayload(progressTracker));
  report.progress = progressTracker.getSnapshot();
  runLogger.info('generation_done', { outputPath, jsonPath, debugDir: logger.dir, progress: progressTracker.getSnapshot() });

  return { outputPath, jsonPath, deck, report, finalProgress: progressTracker.getSnapshot(), debugDir: logger.dir, requestId };
}

export const __test = {
  extractLlmText,
  buildLlmRequestPayload,
  buildUserProfile,
  validateOutline,
  validateDeck,
  normalizeCover,
  resolveCoverTitle,
  isMarketAnalysisRequested,
  buildScopeGuardText,
  hasUnrequestedMarketText,
};

async function main() {
  const parsed = parseCliArgs(process.argv.slice(2));
  if (!parsed.topic) {
    console.error('Использование: node generate-from-topic.mjs "Тема презентации" [output.pptx] --slides=12');
    process.exit(1);
  }

  const result = await generatePresentationFromTopic({
    topic: parsed.topic,
    outputPath: parsed.outputPath || 'generated_from_topic.pptx',
    totalSlides: parsed.totalSlides || 10,
    position: parsed.position,
    author: parsed.author,
    additionalInfo: parsed.additionalInfo,
    contextFile: parsed.contextFile,
    goal: parsed.goal,
    audience: parsed.audience,
    contentMode: parsed.contentMode,
    formality: parsed.formality,
    requiredSections: parsed.requiredSections,
  });

  console.log(`JSON сохранен: ${result.jsonPath}`);
  console.log(`PPTX сохранен: ${result.outputPath}`);
  console.log(`Отладочные материалы: ${result.debugDir}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
