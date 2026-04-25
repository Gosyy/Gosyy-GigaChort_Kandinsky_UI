// rag.js
// ---------------------------------------------
// Локальный RAG-слой проекта.
// Задачи модуля:
// 1) извлечь текст из загруженных документов;
// 2) разбить его на чанки;
// 3) отранжировать чанки semantic-поиском;
// 4) вернуть компактный контекст для outline и слайдов.
//
// Поддерживаются два semantic backend:
// - sentence-transformers (локальная модель через Python);
// - gigachat (HTTP endpoint эмбеддингов по IP/внутреннему URL).

const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { CONFIG } = require('./config');
const { createLogger } = require('./logger');
const { selectInputFiles, applyDocumentTextPolicy, limitDocumentChunks, summarizeSelection } = require('./rag-policy');

const baseLogger = createLogger({ component: 'rag' });

function normalizeWhitespace(text) {
  return String(text || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function normalizeTextPreserveParagraphs(text) {
  return String(text || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripXmlTags(text) {
  return String(text || '')
    .replace(/<w:tab\/?\s*>/g, ' ')
    .replace(/<w:br\/?\s*>/g, '\n')
    .replace(/<\/w:p>/g, '\n\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shouldRetryHttp(status) {
  return [408, 409, 425, 429, 500, 502, 503, 504].includes(Number(status));
}

function unique(arr) {
  return [...new Set(arr)];
}

function uniqueByNormalized(items) {
  const seen = new Set();
  const result = [];
  for (const item of items) {
    const normalized = normalizeWhitespace(String(item || '').toLowerCase());
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(item);
  }
  return result;
}

function tokenize(text) {
  return normalizeWhitespace(String(text || '').toLowerCase())
    .replace(/[^\p{L}\p{N}\s-]+/gu, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 2);
}

function splitLargeParagraph(paragraph, chunkSize, overlapChars = 160) {
  const sentences = paragraph
    .split(/(?<=[.!?;:])\s+/)
    .map((part) => normalizeWhitespace(part))
    .filter(Boolean);

  if (!sentences.length) return [normalizeWhitespace(paragraph)].filter(Boolean);

  const chunks = [];
  let current = '';

  for (const sentence of sentences) {
    const next = current ? `${current} ${sentence}` : sentence;
    if (next.length <= chunkSize) {
      current = next;
      continue;
    }

    if (current) chunks.push(current.trim());

    if (sentence.length <= chunkSize) {
      current = sentence;
      continue;
    }

    let cursor = 0;
    while (cursor < sentence.length) {
      const slice = sentence.slice(cursor, cursor + chunkSize).trim();
      if (slice) chunks.push(slice);
      if (cursor + chunkSize >= sentence.length) break;
      cursor += Math.max(1, chunkSize - overlapChars);
    }
    current = '';
  }

  if (current) chunks.push(current.trim());
  return chunks.filter(Boolean);
}

function splitIntoChunks(text, chunkSize = CONFIG.rag.chunkSize, overlapParagraphs = 1) {
  const clean = normalizeTextPreserveParagraphs(text);
  if (!clean) return [];

  const paragraphs = clean
    .split(/\n{2,}/)
    .map((part) => normalizeWhitespace(part))
    .filter(Boolean)
    .flatMap((paragraph) => paragraph.length > chunkSize ? splitLargeParagraph(paragraph, chunkSize) : [paragraph]);

  if (!paragraphs.length) return [];

  const chunks = [];
  let bucket = [];
  let bucketLength = 0;

  for (const paragraph of paragraphs) {
    const nextLength = bucketLength + paragraph.length + (bucket.length ? 2 : 0);
    if (bucket.length && nextLength > chunkSize) {
      chunks.push(bucket.join('\n\n'));
      bucket = overlapParagraphs > 0 ? bucket.slice(-overlapParagraphs) : [];
      bucketLength = bucket.join('\n\n').length;
    }

    bucket.push(paragraph);
    bucketLength = bucket.join('\n\n').length;
  }

  if (bucket.length) chunks.push(bucket.join('\n\n'));
  return dedupeChunks(chunks.map((chunk) => normalizeTextPreserveParagraphs(chunk)));
}

function dedupeChunks(chunks) {
  const seen = new Set();
  const result = [];

  for (const chunk of chunks) {
    const tokens = tokenize(chunk);
    const signature = `${tokens.slice(0, 22).join(' ')}|${Math.round(chunk.length / 80)}`;
    if (!signature.trim()) continue;
    if (seen.has(signature)) continue;
    seen.add(signature);
    result.push(chunk);
  }

  return result;
}

function summarizeChunkForPrompt(content, maxSentences = 3) {
  const sentences = normalizeTextPreserveParagraphs(content)
    .split(/(?<=[.!?;:])\s+/)
    .map((part) => normalizeWhitespace(part))
    .filter(Boolean)
    .slice(0, maxSentences);
  return sentences.join(' ');
}

function scoreChunkLexical(chunk, queryTokens, rawQuery) {
  if (!chunk) return 0;
  const chunkLower = chunk.toLowerCase();
  const chunkTokens = tokenize(chunkLower);
  const tokenSet = new Set(chunkTokens);

  let score = 0;
  for (const token of queryTokens) {
    if (!tokenSet.has(token)) continue;
    score += token.length > 7 ? 4 : token.length > 4 ? 2.5 : 1.5;
    const occurrences = (chunkLower.match(new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gu')) || []).length;
    score += Math.min(occurrences, 4) * 0.35;
  }

  const normalizedQuery = normalizeWhitespace(rawQuery.toLowerCase());
  if (normalizedQuery && chunkLower.includes(normalizedQuery)) score += 5;
  return score;
}

async function runCommand(command, args, options = {}) {
  const timeoutMs = Math.max(1000, Number(options.timeoutMs || CONFIG.rag.commandTimeoutMs || 120000));
  return new Promise((resolve, reject) => {
    execFile(command, args, {
      encoding: options.encoding || 'utf8',
      maxBuffer: options.maxBuffer || 64 * 1024 * 1024,
      env: options.env || process.env,
      cwd: options.cwd,
      timeout: timeoutMs,
    }, (error, stdout, stderr) => {
      if (error) {
        error.stdout = stdout;
        error.stderr = stderr;
        reject(error);
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

async function commandExists(command) {
  try {
    await runCommand('bash', ['-lc', `command -v ${command}`], { encoding: 'utf8', timeoutMs: 5000 });
    return true;
  } catch {
    return false;
  }
}

async function extractDocxText(filePath) {
  try {
    const { stdout } = await runCommand('unzip', ['-p', filePath, 'word/document.xml'], {
      encoding: 'utf8',
      timeoutMs: CONFIG.rag.commandTimeoutMs,
    });
    return normalizeTextPreserveParagraphs(stripXmlTags(stdout));
  } catch {
    return '';
  }
}

async function extractPdfText(filePath) {
  try {
    if (!await commandExists('pdftotext')) return '';
    const { stdout } = await runCommand('pdftotext', ['-layout', filePath, '-'], {
      encoding: 'utf8',
      timeoutMs: CONFIG.rag.commandTimeoutMs,
    });
    return normalizeTextPreserveParagraphs(stdout);
  } catch {
    return '';
  }
}

async function extractTextFromFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  try {
    await fsp.access(filePath, fs.constants.F_OK);
  } catch {
    return '';
  }

  if (['.txt', '.md', '.csv'].includes(ext)) {
    return normalizeTextPreserveParagraphs(await fsp.readFile(filePath, 'utf8'));
  }

  if (ext === '.json') {
    try {
      const raw = await fsp.readFile(filePath, 'utf8');
      const data = JSON.parse(raw);
      return normalizeTextPreserveParagraphs(JSON.stringify(data, null, 2));
    } catch {
      return normalizeTextPreserveParagraphs(await fsp.readFile(filePath, 'utf8'));
    }
  }

  if (ext === '.docx') return extractDocxText(filePath);
  if (ext === '.pdf') return extractPdfText(filePath);
  return '';
}

async function yieldToEventLoop() {
  await new Promise((resolve) => setImmediate(resolve));
}

async function collectDocuments(filePaths, logger = baseLogger, options = {}) {
  const selection = await selectInputFiles(filePaths, options);
  const docs = [];
  for (const item of selection.accepted) {
    const rawText = await extractTextFromFile(item.filePath);
    const textPolicy = applyDocumentTextPolicy(rawText, options);
    docs.push({
      path: item.filePath,
      fileName: item.fileName,
      text: textPolicy.text,
      size: item.size || 0,
      originalChars: textPolicy.originalChars,
      finalChars: textPolicy.finalChars,
      wasTrimmed: textPolicy.wasTrimmed,
      trimReasonCode: textPolicy.reasonCode,
    });
    await yieldToEventLoop();
  }
  const selectionSummary = summarizeSelection({
    acceptedDocuments: selection.accepted.length,
    skippedDocuments: selection.skipped.length,
    trimmedDocuments: docs.filter((doc) => doc.wasTrimmed).length,
    trimmedChunks: 0,
    reasonCodes: [...new Set(selection.skipped.map((item) => item.reasonCode).concat(docs.map((doc) => doc.trimReasonCode).filter(Boolean)))],
  });
  logger.debug('documents_collected', { documents: docs.length, acceptedPaths: selection.accepted.length, skippedDocuments: selection.skipped.length, selectionSummary });
  return { docs, skippedDocuments: selection.skipped, selectionSummary };
}

function buildChunksFromDocuments(docs, options = {}) {
  const chunkSize = Number(options.chunkSize || CONFIG.rag.chunkSize || 1200);
  const overlapParagraphs = Number(options.overlapParagraphs || 1);
  const chunks = [];
  let trimmedChunks = 0;

  for (const doc of docs) {
    const docChunks = splitIntoChunks(doc.text, chunkSize, overlapParagraphs);
    const limited = limitDocumentChunks(docChunks, options);
    trimmedChunks += limited.trimmed;
    limited.chunks.forEach((content, index) => {
      chunks.push({
        fileName: doc.fileName,
        filePath: doc.path,
        chunkIndex: index,
        content,
      });
    });
  }

  return { chunks, trimmedChunks };
}

function normalizeEmbeddingProvider(value) {
  const provider = normalizeWhitespace(String(value || '').toLowerCase());
  if (!provider) return 'sentence_transformers';
  if (['local', 'sentence-transformers', 'sentence_transformers', 'st'].includes(provider)) return 'sentence_transformers';
  if (['gigachat', 'giga', 'gigachat_http'].includes(provider)) return 'gigachat';
  if (['keyword', 'lexical', 'fallback'].includes(provider)) return 'keyword';
  return provider;
}

function resolveRagMode(options = {}) {
  const explicitMode = normalizeWhitespace(String(options.mode || CONFIG.rag.mode || '').toLowerCase());
  if (['keyword', 'lexical'].includes(explicitMode)) return 'keyword';
  if (['semantic', 'hybrid', 'auto'].includes(explicitMode)) return explicitMode;
  const provider = normalizeEmbeddingProvider(options.embeddingProvider || CONFIG.rag.backend || 'sentence_transformers');
  if (provider === 'keyword') return 'keyword';
  return 'auto';
}

function getEmbeddingConfig(options = {}) {
  const provider = normalizeEmbeddingProvider(options.embeddingProvider || CONFIG.rag.backend || 'sentence_transformers');
  const localModel = options.embeddingModel || CONFIG.rag.embedModel || process.env.RAG_EMBEDDING_MODEL || 'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2';
  const baseUrl = String(process.env.RAG_GIGACHAT_BASE_URL || CONFIG.rag.embedBaseUrl || CONFIG.llm.baseUrl || 'http://127.0.0.1:8080').replace(/\/+$/, '');
  const pathName = String(process.env.RAG_GIGACHAT_EMBEDDINGS_PATH || '/embeddings');
  const verifySsl = String(process.env.RAG_GIGACHAT_VERIFY_SSL || String(CONFIG.llm.verifySsl)).toLowerCase() === 'true';

  return {
    provider,
    mode: resolveRagMode(options),
    modelName: provider === 'gigachat'
      ? (options.embeddingModel || process.env.RAG_GIGACHAT_EMBEDDING_MODEL || CONFIG.llm.model || 'Embeddings')
      : localModel,
    pythonBin: options.pythonBin || CONFIG.rag.pythonBin || 'python3',
    httpUrl: process.env.RAG_GIGACHAT_EMBEDDINGS_URL || `${baseUrl}${pathName.startsWith('/') ? pathName : `/${pathName}`}`,
    apiKey: process.env.RAG_GIGACHAT_API_KEY || CONFIG.llm.apiKey || '',
    authHeaderName: process.env.RAG_GIGACHAT_AUTH_HEADER_NAME || CONFIG.llm.authHeaderName || 'Authorization',
    authScheme: process.env.RAG_GIGACHAT_AUTH_SCHEME || CONFIG.llm.authScheme || 'Bearer',
    hostHeader: process.env.RAG_GIGACHAT_HOST_HEADER || CONFIG.llm.hostHeader || '',
    extraHeadersJson: process.env.RAG_GIGACHAT_EXTRA_HEADERS_JSON || CONFIG.llm.extraHeadersJson || '',
    extraBodyJson: process.env.RAG_GIGACHAT_EXTRA_BODY_JSON || '',
    timeoutMs: Math.max(3000, Number(process.env.RAG_GIGACHAT_TIMEOUT_MS || CONFIG.llm.timeoutMs || 90000)),
    maxRetries: Math.max(1, Number(process.env.RAG_GIGACHAT_MAX_RETRIES || CONFIG.llm.maxRetries || 4)),
    baseDelayMs: Math.max(250, Number(process.env.RAG_GIGACHAT_RETRY_BASE_MS || CONFIG.llm.baseDelayMs || 1200)),
    verifySsl,
    commandTimeoutMs: CONFIG.rag.commandTimeoutMs,
  };
}

async function fetchWithTimeoutAndRetry(url, init, config, meta = {}) {
  let lastError = null;

  for (let attempt = 1; attempt <= config.maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`timeout_${meta.label || 'request'}_${config.timeoutMs}ms`)), config.timeoutMs);

    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);

      if (!response.ok && shouldRetryHttp(response.status) && attempt < config.maxRetries) {
        const body = await response.text();
        lastError = new Error(`${meta.label || 'request'}_retryable_http_${response.status}: ${body}`);
        await sleep(config.baseDelayMs * attempt);
        continue;
      }

      return response;
    } catch (error) {
      clearTimeout(timer);
      lastError = error;
      const message = String(error?.message || error || '');
      const retryable = /timeout_|AbortError|fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up/i.test(message);
      if (!retryable || attempt >= config.maxRetries) throw error;
      await sleep(config.baseDelayMs * attempt);
    }
  }

  throw lastError || new Error(`${meta.label || 'request'} failed`);
}

function buildEmbeddingHeaders(config) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  if (config.hostHeader) headers.Host = config.hostHeader;
  if (config.apiKey) {
    headers[config.authHeaderName] = config.authScheme
      ? `${config.authScheme} ${config.apiKey}`
      : config.apiKey;
  }

  if (config.extraHeadersJson) {
    try {
      const parsed = JSON.parse(config.extraHeadersJson);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) Object.assign(headers, parsed);
    } catch {
      // ignore malformed extra headers
    }
  }

  return headers;
}

function extractEmbeddingsFromResponse(json, expectedCount) {
  let vectors = null;

  if (Array.isArray(json?.data)) {
    const data = [...json.data].sort((a, b) => Number(a.index || 0) - Number(b.index || 0));
    vectors = data.map((item) => item.embedding || item.vector).filter(Array.isArray);
  } else if (Array.isArray(json?.embeddings)) {
    vectors = json.embeddings;
  } else if (Array.isArray(json?.result)) {
    vectors = json.result.map((item) => item.embedding || item.vector).filter(Array.isArray);
  } else if (Array.isArray(json?.result?.embeddings)) {
    vectors = json.result.embeddings;
  } else if (Array.isArray(json)) {
    vectors = json;
  }

  if (!Array.isArray(vectors) || vectors.length !== expectedCount) {
    throw new Error('Embeddings endpoint вернул неподдерживаемый формат или неверное количество векторов.');
  }

  return vectors;
}

function normalizeVector(vector) {
  const norm = Math.sqrt(vector.reduce((acc, value) => acc + value * value, 0)) || 1;
  return vector.map((value) => value / norm);
}

async function requestHttpEmbeddings(inputs, config) {
  if (!config.verifySsl) process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

  const body = { model: config.modelName, input: inputs };
  if (config.extraBodyJson) {
    try {
      const parsed = JSON.parse(config.extraBodyJson);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) Object.assign(body, parsed);
    } catch {
      // ignore malformed extra body
    }
  }

  const response = await fetchWithTimeoutAndRetry(config.httpUrl, {
    method: 'POST',
    headers: buildEmbeddingHeaders(config),
    body: JSON.stringify(body),
  }, config, { label: 'rag_embeddings' });

  const text = await response.text();
  if (!response.ok) throw new Error(`Embeddings HTTP error ${response.status}: ${text}`);
  const json = JSON.parse(text);
  return extractEmbeddingsFromResponse(json, inputs.length).map(normalizeVector);
}

function scoreVectors(queryVector, chunkVectors) {
  return chunkVectors.map((vector) => queryVector.reduce((acc, value, index) => acc + value * (vector[index] || 0), 0));
}

async function runSentenceTransformersRankingBatch(queries, chunks, options = {}, logger = baseLogger) {
  const config = getEmbeddingConfig(options);
  const scriptPath = path.join(__dirname, 'rag_embedder.py');
  const payload = {
    queries: queries.map((item) => ({
      id: item.id,
      query: normalizeWhitespace(item.query),
      maxChunks: Number(item.maxChunks || options.maxChunks || CONFIG.rag.maxContextChunks || 8),
    })),
    chunks,
    modelName: config.modelName,
  };

  const tempPath = path.join(
    os.tmpdir(),
    `gigaglavk-rag-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.json`,
  );
  await fsp.writeFile(tempPath, JSON.stringify(payload), 'utf8');

  try {
    const { stdout } = await runCommand(config.pythonBin, [scriptPath, tempPath], {
      encoding: 'utf8',
      timeoutMs: config.commandTimeoutMs,
      env: {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
      },
    });
    const data = JSON.parse(stdout);
    const resultMap = new Map();
    for (const item of Array.isArray(data.results) ? data.results : []) {
      resultMap.set(item.id, Array.isArray(item.matches) ? item.matches : []);
    }
    return {
      backend: data.backend || 'sentence-transformers',
      modelName: data.modelName || config.modelName,
      results: resultMap,
    };
  } catch (error) {
    const stderr = error?.stderr ? String(error.stderr) : '';
    const stdout = error?.stdout ? String(error.stdout) : '';
    const details = [stderr, stdout, error?.message].filter(Boolean).join('\n').trim();
    let reason = 'Semantic RAG через sentence-transformers недоступен.';
    if (/No module named ['"]sentence_transformers['"]/.test(details)) {
      reason = 'Не установлены Python-зависимости для semantic RAG. Выполните: pip install -r requirements-rag.txt';
    } else if (/command not found|ENOENT|not found/.test(details) && /python3|python/.test(details)) {
      reason = 'Не найден Python-интерпретатор для RAG. Проверьте RAG_PYTHON_BIN.';
    } else if (/timed? out|SIGTERM|killed/i.test(details)) {
      reason = `Локальный Python backend для RAG не ответил за ${config.commandTimeoutMs} мс.`;
    }
    logger.warn('sentence_transformers_unavailable', { reason, details });
    throw new Error(reason);
  } finally {
    try {
      await fsp.unlink(tempPath);
    } catch {
      // ignore temp cleanup error
    }
  }
}

async function runGigachatRankingBatch(queries, chunks, options = {}) {
  const config = getEmbeddingConfig({ ...options, embeddingProvider: 'gigachat' });
  const chunkTexts = chunks.map((item) => String(item.content || ''));
  const queryTexts = queries.map((item) => String(item.query || ''));

  const [chunkVectors, queryVectors] = await Promise.all([
    requestHttpEmbeddings(chunkTexts, config),
    requestHttpEmbeddings(queryTexts, config),
  ]);

  const resultMap = new Map();
  for (let rowIdx = 0; rowIdx < queries.length; rowIdx += 1) {
    const scores = scoreVectors(queryVectors[rowIdx], chunkVectors);
    const rankedIndices = scores
      .map((score, index) => ({ index, score }))
      .sort((a, b) => b.score - a.score)
      .slice(0, queries[rowIdx].maxChunks)
      .map((item) => item.index);

    const matches = rankedIndices.map((index) => ({
      ...chunks[index],
      similarity: Number(scores[index].toFixed(6)),
      score: Number((scores[index] * 100).toFixed(2)),
    }));
    resultMap.set(queries[rowIdx].id, matches);
  }

  return {
    backend: 'gigachat-embeddings',
    modelName: config.modelName,
    results: resultMap,
  };
}

async function runSemanticRankingBatch(queries, chunks, options = {}, logger = baseLogger) {
  const config = getEmbeddingConfig(options);
  if (config.provider === 'gigachat') {
    return runGigachatRankingBatch(queries, chunks, options);
  }
  return runSentenceTransformersRankingBatch(queries, chunks, options, logger);
}

function rerankMatches(matches, query) {
  const queryTokens = unique(tokenize(query));
  return matches
    .map((item) => {
      const lexical = scoreChunkLexical(item.content, queryTokens, query);
      const semantic = typeof item.similarity === 'number' ? item.similarity * 100 : 0;
      const combined = semantic + lexical * 0.35;
      return {
        ...item,
        score: typeof item.score === 'number' ? item.score : combined,
        combinedScore: combined,
      };
    })
    .sort((a, b) => b.combinedScore - a.combinedScore || a.fileName.localeCompare(b.fileName));
}

function runLexicalFallbackBatch(queries, chunks, options = {}) {
  const results = new Map();
  for (const queryItem of queries) {
    const maxChunks = Number(queryItem.maxChunks || options.maxChunks || CONFIG.rag.maxContextChunks || 8);
    const query = normalizeWhitespace(queryItem.query);
    const queryTokens = unique(tokenize(query));
    const ranked = chunks
      .map((item) => ({
        ...item,
        score: scoreChunkLexical(item.content, queryTokens, query),
        similarity: null,
      }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || a.fileName.localeCompare(b.fileName))
      .slice(0, maxChunks);
    results.set(queryItem.id, ranked);
  }

  return {
    backend: 'keyword-fallback',
    modelName: null,
    results,
    warning: 'Использован резервный лексический поиск, потому что semantic embeddings backend недоступен.',
  };
}

function trimMatchesForContext(matches, limits = {}) {
  const maxContextChars = Number(limits.maxContextChars || CONFIG.rag.maxContextChars || 6000);
  const maxContextChunks = Number(limits.maxContextChunks || CONFIG.rag.maxContextChunks || 8);
  const selected = [];
  let currentChars = 0;
  for (const item of matches) {
    if (selected.length >= maxContextChunks) break;
    const compact = summarizeChunkForPrompt(item.content, 3);
    if (!compact) continue;
    const nextChars = currentChars + compact.length;
    if (selected.length > 0 && nextChars > maxContextChars) break;
    selected.push({ ...item, promptContent: compact });
    currentChars = nextChars;
  }
  return selected;
}

function createRagContext(matches) {
  return matches.map((item, idx) => {
    const evidence = item.promptContent || summarizeChunkForPrompt(item.content, 3);
    const metric = item.similarity != null
      ? `similarity ${Number(item.similarity).toFixed(4)}`
      : `score ${item.score}`;
    return `[Источник ${idx + 1}: ${item.fileName}, фрагмент ${item.chunkIndex + 1}, ${metric}]\n${evidence}`;
  }).join('\n\n');
}

function buildResultMeta({ docs, chunks, queryResults, ranking, startedAt, fallbackReason, mode, embeddingConfig, skippedDocuments = [], selectionSummary = {}, trimmedChunks = 0 }) {
  const allMatches = queryResults.flatMap((item) => item.matches);
  return {
    documents: docs.map((doc) => ({
      fileName: doc.fileName,
      textLength: doc.text.length,
      extracted: !!doc.text,
      size: doc.size,
      originalChars: doc.originalChars,
      finalChars: doc.finalChars,
      wasTrimmed: doc.wasTrimmed,
      trimReasonCode: doc.trimReasonCode || null,
    })),
    skippedDocuments,
    totalDocuments: docs.length,
    matchedDocuments: uniqueByNormalized(allMatches.map((item) => item.fileName)).length,
    totalChunks: chunks.length,
    selectedChunks: allMatches.length,
    backend: ranking.backend,
    modelName: ranking.modelName,
    warning: ranking.warning,
    ragMode: mode,
    fallbackReason: fallbackReason || null,
    embeddingProvider: embeddingConfig.provider,
    durationMs: Date.now() - startedAt,
    limits: {
      maxContextChars: CONFIG.rag.maxContextChars,
      maxContextChunks: CONFIG.rag.maxContextChunks,
      maxDocuments: CONFIG.rag.maxDocuments,
      maxFileBytes: CONFIG.rag.maxFileBytes,
      maxDocumentChars: CONFIG.rag.maxDocumentChars,
      maxChunksPerDocument: CONFIG.rag.maxChunksPerDocument,
    },
    selectionSummary: summarizeSelection({ ...selectionSummary, trimmedChunks, reasonCodes: [...new Set([...(selectionSummary.reasonCodes || []), ...(trimmedChunks > 0 ? ['document_trimmed_max_chunks'] : [])])] }),
  };
}

async function retrieveRelevantChunksForQueries(queryItems, filePaths, options = {}) {
  const logger = (options.logger || baseLogger).child({ component: 'rag', requestId: options.requestId || undefined });
  const startedAt = Date.now();
  const { docs, skippedDocuments, selectionSummary } = await collectDocuments(filePaths, logger, options);
  const chunkBuild = buildChunksFromDocuments(docs, options);
  const chunks = chunkBuild.chunks;
  const queries = (Array.isArray(queryItems) ? queryItems : [])
    .map((item, index) => ({
      id: item.id || `q${index + 1}`,
      label: item.label || item.id || `q${index + 1}`,
      query: normalizeWhitespace(item.query),
      maxChunks: Number(item.maxChunks || options.maxChunks || CONFIG.rag.maxContextChunks || 8),
    }))
    .filter((item) => item.query);

  const embeddingConfig = getEmbeddingConfig(options);
  const ragMode = resolveRagMode(options);
  logger.info('rag_start', {
    ragMode,
    provider: embeddingConfig.provider,
    documents: docs.length,
    chunks: chunks.length,
    queries: queries.length,
  });

  if (!queries.length || !chunks.length) {
    const queryResults = queries.map((item) => ({ ...item, matches: [], context: '' }));
    const meta = buildResultMeta({
      docs,
      chunks,
      queryResults,
      ranking: {
        backend: ragMode === 'keyword' ? 'keyword-fallback' : (embeddingConfig.provider === 'gigachat' ? 'gigachat-embeddings' : 'sentence-transformers'),
        modelName: embeddingConfig.modelName,
      },
      startedAt,
      fallbackReason: null,
      mode: ragMode,
      embeddingConfig,
      skippedDocuments,
      selectionSummary,
      trimmedChunks: chunkBuild.trimmedChunks,
    });
    return {
      ...meta,
      queries: queryResults,
      matches: queryResults[0]?.matches || [],
      context: queryResults[0]?.context || '',
    };
  }

  let ranking = null;
  let fallbackReason = null;
  if (ragMode === 'keyword') {
    ranking = runLexicalFallbackBatch(queries, chunks, options);
    fallbackReason = 'Принудительный keyword mode';
  } else {
    try {
      ranking = await runSemanticRankingBatch(queries, chunks, options, logger);
    } catch (error) {
      if (!CONFIG.rag.fallbackKeyword) throw error;
      fallbackReason = error.message || String(error);
      ranking = runLexicalFallbackBatch(queries, chunks, options);
      ranking.warning = `${ranking.warning} ${fallbackReason}`.trim();
    }
  }

  const queryResults = queries.map((queryItem) => {
    const rawMatches = Array.from(ranking.results.get(queryItem.id) || []);
    const reranked = rerankMatches(rawMatches, queryItem.query).slice(0, queryItem.maxChunks);
    const trimmed = trimMatchesForContext(reranked, options);
    const matches = trimmed.map((item) => ({
      fileName: item.fileName,
      filePath: item.filePath,
      chunkIndex: Number(item.chunkIndex || 0),
      score: typeof item.score === 'number' ? item.score : null,
      similarity: typeof item.similarity === 'number' ? item.similarity : null,
      content: item.content,
      combinedScore: typeof item.combinedScore === 'number' ? item.combinedScore : null,
      promptContent: item.promptContent,
    }));
    return {
      id: queryItem.id,
      label: queryItem.label,
      query: queryItem.query,
      matches,
      context: createRagContext(matches),
    };
  });

  const meta = buildResultMeta({ docs, chunks, queryResults, ranking, startedAt, fallbackReason, mode: ragMode, embeddingConfig, skippedDocuments, selectionSummary, trimmedChunks: chunkBuild.trimmedChunks });
  logger.info('rag_done', {
    backend: meta.backend,
    ragMode: meta.ragMode,
    fallbackReason: meta.fallbackReason,
    totalDocuments: meta.totalDocuments,
    totalChunks: meta.totalChunks,
    matchedDocuments: meta.matchedDocuments,
    durationMs: meta.durationMs,
  });

  return {
    ...meta,
    queries: queryResults,
    matches: queryResults[0]?.matches || [],
    context: queryResults[0]?.context || '',
  };
}

async function retrieveRelevantChunks(topic, filePaths, options = {}) {
  const result = await retrieveRelevantChunksForQueries([
    { id: 'topic', label: 'topic', query: topic, maxChunks: Number(options.maxChunks || CONFIG.rag.maxContextChunks || 8) },
  ], filePaths, options);
  return {
    documents: result.documents,
    matches: result.matches,
    context: result.context,
    totalDocuments: result.totalDocuments,
    matchedDocuments: result.matchedDocuments,
    totalChunks: result.totalChunks,
    selectedChunks: result.selectedChunks,
    backend: result.backend,
    modelName: result.modelName,
    warning: result.warning,
    ragMode: result.ragMode,
    fallbackReason: result.fallbackReason,
    durationMs: result.durationMs,
    limits: result.limits,
  };
}

module.exports = {
  extractTextFromFile,
  splitIntoChunks,
  retrieveRelevantChunks,
  retrieveRelevantChunksForQueries,
  __test: {
    resolveRagMode,
    trimMatchesForContext,
    normalizeEmbeddingProvider,
  },
};
