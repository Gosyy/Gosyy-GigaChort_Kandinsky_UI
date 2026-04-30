const crypto = require('crypto');

function getHeader(req, name) {
  const headers = req?.headers || {};
  const direct = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(direct)) return String(direct[0] || '');
  return String(direct || '');
}

function normalizeIp(value) {
  let ip = String(value || '').trim();
  if (!ip) return '';
  if (ip.includes(',')) ip = ip.split(',')[0].trim();
  if (ip.startsWith('::ffff:')) ip = ip.slice('::ffff:'.length);
  if (ip === '::1') return '127.0.0.1';
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
  return ip;
}

function getRequestIp(req, options = {}) {
  if (options.trustProxyHeaders) {
    const forwardedFor = getHeader(req, 'x-forwarded-for');
    if (forwardedFor) return normalizeIp(forwardedFor);
    const realIp = getHeader(req, 'x-real-ip');
    if (realIp) return normalizeIp(realIp);
  }
  return normalizeIp(req?.ip || req?.socket?.remoteAddress || req?.connection?.remoteAddress || '');
}

function isLoopbackIp(value) {
  const ip = normalizeIp(value);
  if (!ip) return false;
  if (ip === 'localhost') return true;
  if (ip === '127.0.0.1') return true;
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ip)) return true;
  return ip === '::1';
}

function hashText(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest();
}

function constantTimeEqual(a, b) {
  const left = hashText(a);
  const right = hashText(b);
  return crypto.timingSafeEqual(left, right) && String(a || '').length === String(b || '').length;
}

function extractAdminToken(req) {
  const authorization = getHeader(req, 'authorization');
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  if (match) return match[1].trim();
  return (getHeader(req, 'x-admin-token') || getHeader(req, 'x-warmup-token')).trim();
}

function sendJson(res, status, body, headers = {}) {
  for (const [key, value] of Object.entries(headers)) {
    if (typeof res.setHeader === 'function') res.setHeader(key, value);
  }
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    return res.status(status).json(body);
  }
  res.statusCode = status;
  if (typeof res.end === 'function') return res.end(JSON.stringify(body));
  return undefined;
}

function createMemoryRateLimiter({ windowMs, max }) {
  const buckets = new Map();
  const effectiveWindowMs = Math.max(1000, Number(windowMs) || 60000);
  const effectiveMax = Math.max(1, Number(max) || 10);

  return function checkRateLimit(key, now = Date.now()) {
    const bucketKey = key || 'unknown';
    const current = buckets.get(bucketKey);
    if (!current || now - current.windowStart >= effectiveWindowMs) {
      buckets.set(bucketKey, { windowStart: now, count: 1 });
      return { allowed: true, remaining: effectiveMax - 1, retryAfterMs: 0 };
    }
    current.count += 1;
    if (current.count > effectiveMax) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(0, effectiveWindowMs - (now - current.windowStart)),
      };
    }
    return { allowed: true, remaining: Math.max(0, effectiveMax - current.count), retryAfterMs: 0 };
  };
}

function createAdminEndpointGuard(rawConfig = {}) {
  const config = {
    enabled: rawConfig.enabled !== false,
    localOnly: rawConfig.localOnly !== false,
    apiToken: String(rawConfig.apiToken || ''),
    trustProxyHeaders: rawConfig.trustProxyHeaders === true,
    rateLimitWindowMs: Number(rawConfig.rateLimitWindowMs) || 60000,
    rateLimitMax: Number(rawConfig.rateLimitMax) || 10,
  };
  const checkRateLimit = createMemoryRateLimiter({
    windowMs: config.rateLimitWindowMs,
    max: config.rateLimitMax,
  });

  return function adminEndpointGuard(req, res, next) {
    if (!config.enabled) {
      return sendJson(res, 404, {
        ok: false,
        error: 'admin_endpoint_disabled',
        message: 'Административный endpoint отключён настройкой ADMIN_ENDPOINTS_ENABLED=false.',
      });
    }

    const requestIp = getRequestIp(req, config);
    const suppliedToken = extractAdminToken(req);
    const hasToken = Boolean(config.apiToken);
    const tokenAllowed = hasToken && suppliedToken && constantTimeEqual(suppliedToken, config.apiToken);
    const localAllowed = config.localOnly && isLoopbackIp(requestIp);

    if (!tokenAllowed && !localAllowed) {
      return sendJson(res, hasToken ? 401 : 403, {
        ok: false,
        error: hasToken ? 'admin_token_required' : 'admin_endpoint_local_only',
        message: hasToken
          ? 'Для запуска административного endpoint требуется корректный Bearer token или x-admin-token.'
          : 'Административный endpoint доступен только с loopback-адреса. Для доступа извне задайте ADMIN_API_TOKEN.',
      });
    }

    const limiterKey = tokenAllowed
      ? `token:${crypto.createHash('sha256').update(suppliedToken).digest('hex')}`
      : `ip:${requestIp || 'unknown'}`;
    const rate = checkRateLimit(limiterKey);
    if (!rate.allowed) {
      const retryAfterSec = Math.max(1, Math.ceil(rate.retryAfterMs / 1000));
      return sendJson(res, 429, {
        ok: false,
        error: 'admin_rate_limited',
        message: 'Слишком много административных запросов. Повторите позже.',
        retryAfterSec,
      }, { 'Retry-After': String(retryAfterSec) });
    }

    return next();
  };
}

module.exports = {
  createAdminEndpointGuard,
  createMemoryRateLimiter,
  extractAdminToken,
  getRequestIp,
  isLoopbackIp,
  normalizeIp,
};
