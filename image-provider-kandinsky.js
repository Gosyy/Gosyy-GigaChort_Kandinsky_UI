const fs = require('node:fs');
const path = require('node:path');
const { CONFIG } = require('./config');

const ALLOWED_STYLE_MODES = new Set(['editorial_realistic', 'corporate_clean_illustration']);
const ALLOWED_OUTPUT_FORMATS = new Set(['png', 'jpeg']);

function normalizeStyleMode(value, fallback = CONFIG.image.styleDefault || 'editorial_realistic') {
  const candidate = String(value || '').trim().toLowerCase();
  if (ALLOWED_STYLE_MODES.has(candidate)) return candidate;
  return ALLOWED_STYLE_MODES.has(String(fallback || '').trim().toLowerCase())
    ? String(fallback).trim().toLowerCase()
    : 'editorial_realistic';
}

function normalizeOutputFormat(value, fallback = CONFIG.image.outputFormat || 'png') {
  const candidate = String(value || '').trim().toLowerCase();
  if (ALLOWED_OUTPUT_FORMATS.has(candidate)) return candidate;
  return ALLOWED_OUTPUT_FORMATS.has(String(fallback || '').trim().toLowerCase())
    ? String(fallback).trim().toLowerCase()
    : 'png';
}

function normalizeImageDimension(value, fallback, config = CONFIG) {
  const minSide = Number(config?.image?.minSidePx || 256);
  const maxLongSide = Number(config?.image?.maxLongSidePx || 4096);
  const raw = Number(value || fallback);
  let normalized = Number.isFinite(raw) && raw > 0 ? raw : Number(fallback || 1024);
  normalized = Math.max(minSide, Math.min(maxLongSide, normalized));
  normalized = Math.round(normalized);
  return normalized % 2 === 0 ? normalized : normalized + 1;
}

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

function buildKandinskyGeneratePayload({
  requestId,
  jobId,
  userId,
  slideIndex,
  imageSpec,
  config = CONFIG,
}) {
  if (!requestId) throw new Error('requestId is required');
  if (!jobId) throw new Error('jobId is required');
  if (!userId) throw new Error('userId is required');
  if (!Number.isInteger(slideIndex) || slideIndex < 0) throw new Error('slideIndex must be a non-negative integer');
  if (!imageSpec || typeof imageSpec !== 'object') throw new Error('imageSpec is required');
  if (!imageSpec.prompt || !String(imageSpec.prompt).trim()) throw new Error('imageSpec.prompt is required');

  return {
    requestId: String(requestId),
    jobId: String(jobId),
    userId: String(userId),
    slideIndex,
    prompt: String(imageSpec.prompt).trim(),
    negativePrompt: String(imageSpec.negativePrompt || '').trim() || null,
    styleMode: normalizeStyleMode(imageSpec.styleMode, config?.image?.styleDefault),
    width: normalizeImageDimension(imageSpec.widthPx, config?.image?.width || 1280, config),
    height: normalizeImageDimension(imageSpec.heightPx, config?.image?.height || 768, config),
    seed: Number.isInteger(imageSpec.seed) ? imageSpec.seed : null,
    numSteps: 100,
    outputFormat: normalizeOutputFormat(config?.image?.outputFormat),
    returnMode: 'file',
  };
}

async function safeParseJsonResponse(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch (error) {
    const excerpt = text.slice(0, 300);
    throw new Error(`Image service returned non-JSON response (status ${response.status}): ${excerpt}`);
  }
}

function normalizeGenerateResponse(data) {
  if (!data || typeof data !== 'object') throw new Error('Image service returned empty response');
  if (!data.ok) {
    throw new Error(data.message || data.error || 'Image generation failed');
  }
  if (!data.imagePath || !String(data.imagePath).trim()) {
    throw new Error('Image service response is missing imagePath');
  }
  return {
    provider: 'kandinsky',
    status: 'raw_ready',
    rawImagePath: String(data.imagePath),
    width: Number(data.width || 0) || null,
    height: Number(data.height || 0) || null,
    seed: Number.isInteger(data.seed) ? data.seed : (data.seed == null ? null : Number(data.seed)),
    usedFallback: false,
    cacheHit: Boolean(data.cacheHit),
    meta: data.meta && typeof data.meta === 'object' ? data.meta : {},
    error: null,
  };
}

async function generateSlideImage({
  requestId,
  jobId,
  userId,
  slideIndex,
  imageSpec,
  config = CONFIG,
  logger,
}) {
  const activeLogger = ensureLogger(logger);
  const payload = buildKandinskyGeneratePayload({ requestId, jobId, userId, slideIndex, imageSpec, config });
  const serverUrl = String(config?.image?.serverUrl || '').replace(/\/+$/, '');
  if (!serverUrl) throw new Error('IMAGE_SERVER_URL is not configured');

  activeLogger.info('image_provider_generate_started', {
    requestId,
    jobId,
    slideIndex,
    styleMode: payload.styleMode,
    width: payload.width,
    height: payload.height,
  });

  const response = await fetch(`${serverUrl}/v1/images/generate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(Number(config?.image?.timeoutMs || 180000)),
  });

  const data = await safeParseJsonResponse(response);
  if (!response.ok) {
    const message = data?.message || data?.error || `Image service request failed with status ${response.status}`;
    throw new Error(message);
  }

  const normalized = normalizeGenerateResponse(data);
  activeLogger.info('image_provider_generate_completed', {
    requestId,
    jobId,
    slideIndex,
    rawImagePath: normalized.rawImagePath,
    cacheHit: normalized.cacheHit,
  });
  return normalized;
}

async function getImageServiceHealth({ config = CONFIG, logger } = {}) {
  const activeLogger = ensureLogger(logger);
  const serverUrl = String(config?.image?.serverUrl || '').replace(/\/+$/, '');
  if (!serverUrl) throw new Error('IMAGE_SERVER_URL is not configured');
  const response = await fetch(`${serverUrl}/healthz`, {
    signal: AbortSignal.timeout(Number(config?.image?.warmupTimeoutMs || config?.image?.timeoutMs || 30000)),
  });
  const data = await safeParseJsonResponse(response);
  if (!response.ok) {
    throw new Error(data?.message || data?.error || `Image service health failed with status ${response.status}`);
  }
  activeLogger.info('image_provider_health_checked', { ready: data.ready, providerMode: data.providerMode });
  return data;
}

async function warmupImageService({ config = CONFIG, logger, width, height, mode = 'startup' } = {}) {
  const activeLogger = ensureLogger(logger);
  const serverUrl = String(config?.image?.serverUrl || '').replace(/\/+$/, '');
  if (!serverUrl) throw new Error('IMAGE_SERVER_URL is not configured');
  const payload = {
    mode,
    width: Number(width || config?.image?.width || 768),
    height: Number(height || config?.image?.height || 768),
  };
  const response = await fetch(`${serverUrl}/v1/images/warmup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(Number(config?.image?.warmupTimeoutMs || 30000)),
  });
  const data = await safeParseJsonResponse(response);
  if (!response.ok || !data.ok) {
    throw new Error(data?.message || data?.error || `Image service warmup failed with status ${response.status}`);
  }
  activeLogger.info('image_provider_warmup_completed', { durationMs: data.durationMs, mode: payload.mode });
  return data;
}

module.exports = {
  normalizeStyleMode,
  normalizeOutputFormat,
  buildKandinskyGeneratePayload,
  normalizeGenerateResponse,
  generateSlideImage,
  getImageServiceHealth,
  warmupImageService,
};
