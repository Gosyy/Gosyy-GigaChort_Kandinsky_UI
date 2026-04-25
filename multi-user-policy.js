const crypto = require('node:crypto');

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

function stableAnonymousUserId({ ip = '', sessionId = '', userAgent = '' } = {}) {
  const seed = [ip, sessionId, userAgent].filter(Boolean).join('|') || 'anonymous';
  const digest = crypto.createHash('sha256').update(seed).digest('hex').slice(0, 16);
  return `anon_${digest}`;
}

function resolveRequestIdentity(input = {}, options = {}) {
  const headers = input.headers || {};
  const query = input.query || {};
  const body = input.body || {};
  const ip = String(input.ip || '').trim();
  const allowAnonymous = options.allowAnonymous !== false;

  const userId = normalizeIdentityValue(
    headers['x-user-id']
      || headers['X-User-Id']
      || query.userId
      || body.userId,
    '',
  );

  const sessionId = normalizeIdentityValue(
    headers['x-session-id']
      || headers['X-Session-Id']
      || query.sessionId
      || body.sessionId,
    '',
  );

  if (userId) {
    return {
      userId,
      sessionId: sessionId || `sess_${userId}`,
      anonymous: false,
      source: userId === body.userId ? 'body' : userId === query.userId ? 'query' : 'header',
    };
  }

  if (!allowAnonymous) {
    throw createApiError('identity_required', 'Не удалось определить пользователя запроса.', 401);
  }

  const anonUserId = stableAnonymousUserId({
    ip,
    sessionId,
    userAgent: headers['user-agent'] || headers['User-Agent'] || '',
  });

  return {
    userId: anonUserId,
    sessionId: sessionId || `sess_${anonUserId}`,
    anonymous: true,
    source: 'anonymous',
  };
}

function buildOwnedApiUrl(pathname, identity = {}) {
  const userId = normalizeIdentityValue(identity.userId, '');
  const sessionId = normalizeIdentityValue(identity.sessionId, '');
  if (!userId && !sessionId) return pathname;
  const url = new URL(pathname, 'http://local.invalid');
  if (userId) url.searchParams.set('userId', userId);
  if (sessionId) url.searchParams.set('sessionId', sessionId);
  const query = url.searchParams.toString();
  return `${url.pathname}${query ? `?${query}` : ''}`;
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
  createApiError,
  normalizeIdentityValue,
  stableAnonymousUserId,
  resolveRequestIdentity,
  buildOwnedApiUrl,
  countJobsForUser,
  enforceUserJobLimits,
  assertJobOwnership,
};
