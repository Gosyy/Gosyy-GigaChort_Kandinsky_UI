const crypto = require('node:crypto');

const DEFAULT_SESSION_COOKIE_NAME = 'ggc_session';
const SESSION_TOKEN_VERSION = 'v1';
const SESSION_ID_BYTES = 24;
const SESSION_HMAC_BYTES = 32;
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

function createApiError(code, message, statusCode = 400, extra = {}) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  Object.assign(error, extra);
  return error;
}

function normalizeIdentityValue(value, fallback = '') {
  const raw = String(value || '').trim();
  if (!raw) return fallback;
  const normalized = raw.replace(/[^a-zA-Z0-9_.:@-]+/g, '_').slice(0, 128);
  return normalized || fallback;
}

function normalizeCookieName(value) {
  const normalized = normalizeIdentityValue(value || DEFAULT_SESSION_COOKIE_NAME, DEFAULT_SESSION_COOKIE_NAME);
  return normalized.replace(/[^a-zA-Z0-9_.-]+/g, '_') || DEFAULT_SESSION_COOKIE_NAME;
}

function stableAnonymousUserId({ ip = '', sessionId = '', userAgent = '' } = {}) {
  const seed = [ip, sessionId, userAgent].filter(Boolean).join('|') || 'anonymous';
  const digest = crypto.createHash('sha256').update(seed).digest('hex').slice(0, 16);
  return `anon_${digest}`;
}

function userIdFromSessionId(sessionId) {
  const normalizedSessionId = normalizeIdentityValue(sessionId, '');
  if (!normalizedSessionId) return '';
  const digest = crypto.createHash('sha256').update(normalizedSessionId).digest('hex').slice(0, 16);
  return `anon_${digest}`;
}

function timingSafeEqualText(left, right) {
  const leftBuffer = Buffer.from(String(left || ''), 'utf8');
  const rightBuffer = Buffer.from(String(right || ''), 'utf8');
  if (leftBuffer.length !== rightBuffer.length) return false;
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function parseCookieHeader(cookieHeader = '') {
  const cookies = {};
  for (const part of String(cookieHeader || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (!key) continue;
    cookies[key] = decodeURIComponent(value);
  }
  return cookies;
}

function signSessionId(sessionId, secret) {
  const normalizedSessionId = normalizeIdentityValue(sessionId, '');
  const rawSecret = String(secret || '').trim();
  if (!normalizedSessionId || !rawSecret) return '';
  return crypto.createHmac('sha256', rawSecret).update(`${SESSION_TOKEN_VERSION}:${normalizedSessionId}`).digest('base64url');
}

function createSignedSessionToken(sessionId, secret) {
  const normalizedSessionId = normalizeIdentityValue(sessionId, '');
  const signature = signSessionId(normalizedSessionId, secret);
  if (!normalizedSessionId || !signature) return '';
  return `${SESSION_TOKEN_VERSION}.${normalizedSessionId}.${signature}`;
}

function verifySignedSessionToken(token, secret) {
  const raw = String(token || '').trim();
  const parts = raw.split('.');
  if (parts.length !== 3 || parts[0] !== SESSION_TOKEN_VERSION) return null;
  const sessionId = normalizeIdentityValue(parts[1], '');
  const signature = String(parts[2] || '');
  const expected = signSessionId(sessionId, secret);
  if (!sessionId || !expected || !timingSafeEqualText(signature, expected)) return null;
  return sessionId;
}

function createSessionCookieValue(secret) {
  const sessionId = `sess_${crypto.randomBytes(SESSION_ID_BYTES).toString('base64url')}`;
  return {
    sessionId,
    token: createSignedSessionToken(sessionId, secret),
  };
}

function serializeSessionCookie(name, token, options = {}) {
  const cookieName = normalizeCookieName(name);
  const parts = [
    `${cookieName}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Number(options.maxAgeSeconds || ONE_YEAR_SECONDS)}`,
    `SameSite=${options.sameSite || 'Lax'}`,
  ];
  if (options.secure) parts.push('Secure');
  return parts.join('; ');
}

function resolveTrustedIdentity(input = {}, options = {}) {
  const headers = input.headers || {};
  const query = input.query || {};
  const body = input.body || {};

  const headerUserId = normalizeIdentityValue(headers['x-user-id'] || headers['X-User-Id'], '');
  const headerSessionId = normalizeIdentityValue(headers['x-session-id'] || headers['X-Session-Id'], '');
  if (options.trustProxyHeaders && headerUserId) {
    return {
      userId: headerUserId,
      sessionId: headerSessionId || `sess_${headerUserId}`,
      anonymous: false,
      source: 'trusted_header',
    };
  }

  const queryUserId = normalizeIdentityValue(query.userId, '');
  const querySessionId = normalizeIdentityValue(query.sessionId, '');
  if (options.trustQueryIdentity && queryUserId) {
    return {
      userId: queryUserId,
      sessionId: querySessionId || `sess_${queryUserId}`,
      anonymous: false,
      source: 'trusted_query',
    };
  }

  const bodyUserId = normalizeIdentityValue(body.userId, '');
  const bodySessionId = normalizeIdentityValue(body.sessionId, '');
  if (options.trustBodyIdentity && bodyUserId) {
    return {
      userId: bodyUserId,
      sessionId: bodySessionId || `sess_${bodyUserId}`,
      anonymous: false,
      source: 'trusted_body',
    };
  }

  return null;
}

function resolveRequestIdentity(input = {}, options = {}) {
  const headers = input.headers || {};
  const allowAnonymous = options.allowAnonymous !== false;
  const cookieName = normalizeCookieName(options.sessionCookieName || DEFAULT_SESSION_COOKIE_NAME);
  const sessionSecret = String(options.sessionSecret || '').trim();

  const trustedIdentity = resolveTrustedIdentity(input, options);
  if (trustedIdentity) return trustedIdentity;

  const cookieHeader = headers.cookie || headers.Cookie || '';
  const cookies = parseCookieHeader(cookieHeader);
  const existingSessionId = verifySignedSessionToken(cookies[cookieName], sessionSecret);
  if (existingSessionId) {
    return {
      userId: userIdFromSessionId(existingSessionId),
      sessionId: existingSessionId,
      anonymous: true,
      source: 'signed_cookie',
      cookieName,
      setCookie: null,
    };
  }

  if (!allowAnonymous) {
    throw createApiError('identity_required', 'Не удалось определить пользователя запроса.', 401);
  }

  if (!sessionSecret) {
    const fallbackSessionId = normalizeIdentityValue(input.sessionId || '', '') || `sess_${stableAnonymousUserId({
      ip: input.ip,
      userAgent: headers['user-agent'] || headers['User-Agent'] || '',
    })}`;
    return {
      userId: userIdFromSessionId(fallbackSessionId),
      sessionId: fallbackSessionId,
      anonymous: true,
      source: 'anonymous_no_secret',
      cookieName,
      setCookie: null,
    };
  }

  const issued = createSessionCookieValue(sessionSecret);
  return {
    userId: userIdFromSessionId(issued.sessionId),
    sessionId: issued.sessionId,
    anonymous: true,
    source: 'new_signed_cookie',
    cookieName,
    setCookie: serializeSessionCookie(cookieName, issued.token, {
      secure: Boolean(options.sessionCookieSecure),
      sameSite: options.sessionCookieSameSite || 'Lax',
      maxAgeSeconds: options.sessionCookieMaxAgeSeconds || ONE_YEAR_SECONDS,
    }),
  };
}

function buildOwnedApiUrl(pathname) {
  return pathname;
}

function countJobsForUser(queue = [], activeWorkers = new Map(), userId = '') {
  const normalizedUserId = normalizeIdentityValue(userId, '');
  const queued = queue.filter((job) => normalizeIdentityValue(job?.userId || job?.identity?.userId || job?.options?.userId || '', '') === normalizedUserId).length;
  let active = 0;
  for (const entry of activeWorkers.values()) {
    const entryUserId = normalizeIdentityValue(entry?.job?.userId || entry?.job?.identity?.userId || entry?.job?.options?.userId || '', '');
    if (entryUserId === normalizedUserId) active += 1;
  }
  return {
    userId: normalizedUserId,
    queued,
    active,
    total: queued + active,
  };
}

function enforceUserJobLimits(stats = {}, limits = {}) {
  const activeLimit = Number(limits.maxActiveJobsPerUser || 0);
  const queuedLimit = Number(limits.maxQueuedJobsPerUser || 0);
  const totalLimit = Number(limits.maxTotalJobsPerUser || 0);

  if (activeLimit > 0 && stats.active >= activeLimit) {
    throw createApiError(
      'user_active_jobs_limit',
      `Превышен лимит активных задач для пользователя (${activeLimit}).`,
      429,
      { stats, limits },
    );
  }

  if (queuedLimit > 0 && stats.queued >= queuedLimit) {
    throw createApiError(
      'user_queued_jobs_limit',
      `Превышен лимит задач в очереди для пользователя (${queuedLimit}).`,
      429,
      { stats, limits },
    );
  }

  if (totalLimit > 0 && stats.total >= totalLimit) {
    throw createApiError(
      'user_total_jobs_limit',
      `Превышен общий лимит задач для пользователя (${totalLimit}).`,
      429,
      { stats, limits },
    );
  }

  return true;
}

function assertJobOwnership(job, identity = {}, options = {}) {
  const requireOwnership = options.requireOwnership !== false;
  if (!requireOwnership) return true;
  const jobUserId = normalizeIdentityValue(job?.userId || '', '');
  const requestUserId = normalizeIdentityValue(identity?.userId || '', '');
  if (!jobUserId || !requestUserId || jobUserId !== requestUserId) {
    throw createApiError('job_forbidden', 'У вас нет доступа к этой задаче.', 403, {
      jobUserId,
      requestUserId,
    });
  }
  return true;
}

module.exports = {
  DEFAULT_SESSION_COOKIE_NAME,
  createApiError,
  normalizeIdentityValue,
  stableAnonymousUserId,
  userIdFromSessionId,
  parseCookieHeader,
  createSignedSessionToken,
  verifySignedSessionToken,
  serializeSessionCookie,
  resolveRequestIdentity,
  buildOwnedApiUrl,
  countJobsForUser,
  enforceUserJobLimits,
  assertJobOwnership,
};
