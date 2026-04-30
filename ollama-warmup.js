const { CONFIG } = require('./config');

function ensureLogger(logger) {
  if (logger && typeof logger.info === 'function' && typeof logger.warn === 'function' && typeof logger.error === 'function') {
    return logger;
  }
  return {
    debug() {},
    info() {},
    warn() {},
    error() {},
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizePath(value, fallback) {
  const raw = String(value || fallback || '').trim();
  if (!raw) return '';
  return raw.startsWith('/') ? raw : `/${raw}`;
}

function normalizeBaseUrl(value) {
  return String(value || 'http://127.0.0.1:11434/v1').replace(/\/+$/, '');
}

function resolveModelName(value) {
  const candidate = String(value ?? '').trim();
  if (!candidate) return '';
  const normalized = candidate.toLowerCase();
  if (candidate === '.' || normalized === 'auto') return '';
  return candidate;
}

function buildLlmHeaders(llm = {}) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  if (llm.hostHeader) headers.Host = llm.hostHeader;

  if (llm.apiKey) {
    const authHeaderName = llm.authHeaderName || 'Authorization';
    const authScheme = llm.authScheme || 'Bearer';
    headers[authHeaderName] = authScheme ? `${authScheme} ${llm.apiKey}` : llm.apiKey;
  }

  if (llm.extraHeadersJson) {
    try {
      const parsed = JSON.parse(llm.extraHeadersJson);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) Object.assign(headers, parsed);
    } catch {
      // Optional diagnostic headers must not break startup warmup.
    }
  }

  return headers;
}

function buildOpenAiUrls(llm = {}) {
  const baseUrl = normalizeBaseUrl(llm.baseUrl);
  const chatPath = normalizePath(llm.chatPath, '/chat/completions');
  const chatUrl = String(llm.chatUrl || `${baseUrl}${chatPath}`).trim();

  if (llm.modelsUrl) {
    return { baseUrl, chatUrl, modelsUrl: String(llm.modelsUrl).trim() };
  }

  const modelsPath = normalizePath(llm.modelsPath, '/models');
  return { baseUrl, chatUrl, modelsUrl: `${baseUrl}${modelsPath}` };
}

function readTextSnippet(value, max = 500) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

async function fetchJsonWithTimeout(url, init = {}, timeoutMs = 30000, label = 'ollama_warmup') {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`timeout_${label}_${timeoutMs}ms`)), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let body = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = { raw: readTextSnippet(text) };
      }
    }
    return { response, text, body };
  } finally {
    clearTimeout(timer);
  }
}

async function checkOllamaHealth({ config = CONFIG, logger } = {}) {
  const activeLogger = ensureLogger(logger);
  const llm = config?.llm || {};
  const warmup = llm?.warmup || {};
  const timeoutMs = Number(warmup.timeoutMs || 30000) || 30000;
  const urls = buildOpenAiUrls(llm);
  const headers = buildLlmHeaders(llm);

  try {
    const { response, text, body } = await fetchJsonWithTimeout(urls.modelsUrl, {
      method: 'GET',
      headers: { Accept: 'application/json', ...(headers.Authorization ? { Authorization: headers.Authorization } : {}) },
    }, timeoutMs, 'ollama_models');

    const ok = response.ok;
    const models = Array.isArray(body?.data)
      ? body.data.map((item) => item?.id).filter(Boolean)
      : Array.isArray(body?.models)
        ? body.models.map((item) => item?.name || item?.model).filter(Boolean)
        : [];

    return {
      ok,
      ready: ok,
      status: response.status,
      modelsUrl: urls.modelsUrl,
      model: resolveModelName(warmup.model || llm.model),
      models,
      raw: ok ? undefined : readTextSnippet(text),
    };
  } catch (error) {
    const message = error?.message || String(error);
    activeLogger.warn('ollama_health_check_failed', { error: message, modelsUrl: urls.modelsUrl });
    return {
      ok: false,
      ready: false,
      modelsUrl: urls.modelsUrl,
      model: resolveModelName(warmup.model || llm.model),
      error: message,
    };
  }
}

async function warmupOllamaProvider({ config = CONFIG, logger, mode = 'manual', prompt, model } = {}) {
  const activeLogger = ensureLogger(logger);
  const llm = config?.llm || {};
  const warmup = llm?.warmup || {};
  const timeoutMs = Number(warmup.timeoutMs || 30000) || 30000;
  const urls = buildOpenAiUrls(llm);
  const started = Date.now();
  const resolvedModel = resolveModelName(model || warmup.model || llm.model);
  const warmupPrompt = String(prompt || warmup.prompt || 'Ответь одним словом: ok').trim();
  const maxTokens = Number(warmup.maxTokens || 8) || 8;

  const body = {
    ...(resolvedModel ? { model: resolvedModel } : {}),
    stream: false,
    temperature: 0,
    max_tokens: maxTokens,
    messages: [
      { role: 'system', content: 'You are a warmup request. Answer briefly.' },
      { role: 'user', content: warmupPrompt },
    ],
  };

  activeLogger.info('ollama_warmup_request_started', {
    mode,
    chatUrl: urls.chatUrl,
    model: resolvedModel || '(auto)',
    timeoutMs,
  });

  const { response, text, body: responseBody } = await fetchJsonWithTimeout(urls.chatUrl, {
    method: 'POST',
    headers: buildLlmHeaders(llm),
    body: JSON.stringify(body),
  }, timeoutMs, 'ollama_chat');

  if (!response.ok) {
    throw new Error(`Ollama warmup HTTP ${response.status}: ${readTextSnippet(text)}`);
  }

  const responseText =
    responseBody?.choices?.[0]?.message?.content ||
    responseBody?.choices?.[0]?.text ||
    responseBody?.message?.content ||
    responseBody?.response ||
    '';

  const durationMs = Date.now() - started;
  return {
    ok: true,
    warmed: true,
    mode,
    durationMs,
    chatUrl: urls.chatUrl,
    model: resolvedModel || '(auto)',
    responsePreview: readTextSnippet(responseText, 160),
  };
}

function createOllamaWarmupManager({
  config = CONFIG,
  logger,
  providerWarmup = warmupOllamaProvider,
  providerHealth = checkOllamaHealth,
} = {}) {
  const activeLogger = ensureLogger(logger);
  const state = {
    configured: Boolean(config?.llm?.warmup?.onStart),
    startupAttempted: false,
    inProgress: false,
    warmupDone: false,
    lastMode: null,
    lastStartedAt: null,
    lastCompletedAt: null,
    lastDurationMs: null,
    lastError: null,
    providerHealth: null,
    providerReady: null,
  };

  let activePromise = null;

  async function checkProviderHealth() {
    if (typeof providerHealth !== 'function') return null;
    try {
      const health = await providerHealth({ config, logger: activeLogger });
      state.providerHealth = health && typeof health === 'object' ? { ...health } : null;
      state.providerReady = Boolean(health?.ready ?? health?.ok);
      return state.providerHealth;
    } catch (error) {
      state.providerHealth = {
        ok: false,
        ready: false,
        error: error?.message || String(error),
      };
      state.providerReady = false;
      activeLogger.warn('ollama_warmup_health_check_failed', { error: error?.message || String(error) });
      return state.providerHealth;
    }
  }

  async function runWarmup({ mode = 'manual', prompt, model, force = false } = {}) {
    if (activePromise && !force) return activePromise;
    if (typeof providerWarmup !== 'function') throw new Error('providerWarmup is not available');

    activePromise = (async () => {
      state.inProgress = true;
      state.lastMode = String(mode || 'manual');
      state.lastStartedAt = new Date().toISOString();
      state.lastCompletedAt = null;
      state.lastDurationMs = null;
      state.lastError = null;

      await checkProviderHealth();

      try {
        const result = await providerWarmup({
          config,
          logger: activeLogger,
          mode: state.lastMode,
          prompt,
          model,
        });
        state.warmupDone = Boolean(result?.warmed ?? result?.ok);
        state.lastCompletedAt = new Date().toISOString();
        state.lastDurationMs = Number(result?.durationMs || 0) || null;
        state.lastError = null;
        activeLogger.info('ollama_warmup_completed', {
          mode: state.lastMode,
          durationMs: state.lastDurationMs,
          providerReady: state.providerReady,
          model: result?.model || config?.llm?.model || '(auto)',
        });
        return {
          ok: true,
          ...getState(),
          response: result,
        };
      } catch (error) {
        state.warmupDone = false;
        state.lastCompletedAt = new Date().toISOString();
        state.lastDurationMs = null;
        state.lastError = error?.message || String(error);
        activeLogger.warn('ollama_warmup_failed', {
          mode: state.lastMode,
          error: state.lastError,
        });
        return {
          ok: false,
          ...getState(),
          error: state.lastError,
        };
      } finally {
        state.inProgress = false;
        activePromise = null;
      }
    })();

    return activePromise;
  }

  async function startStartupWarmup() {
    state.startupAttempted = true;
    if (!config?.llm?.warmup?.onStart) {
      activeLogger.info('ollama_warmup_skipped', { reason: 'disabled_by_config' });
      return {
        ok: true,
        skipped: true,
        reason: 'disabled_by_config',
        ...getState(),
      };
    }
    return runWarmup({ mode: 'startup' });
  }

  function getState() {
    return {
      configured: state.configured,
      startupAttempted: state.startupAttempted,
      inProgress: state.inProgress,
      warmupDone: state.warmupDone,
      lastMode: state.lastMode,
      lastStartedAt: state.lastStartedAt,
      lastCompletedAt: state.lastCompletedAt,
      lastDurationMs: state.lastDurationMs,
      lastError: state.lastError,
      providerReady: state.providerReady,
      providerHealth: state.providerHealth,
    };
  }

  return {
    checkProviderHealth,
    runWarmup,
    startStartupWarmup,
    getState,
  };
}

module.exports = {
  createOllamaWarmupManager,
  checkOllamaHealth,
  warmupOllamaProvider,
  buildOpenAiUrls,
  buildLlmHeaders,
  resolveModelName,
};
