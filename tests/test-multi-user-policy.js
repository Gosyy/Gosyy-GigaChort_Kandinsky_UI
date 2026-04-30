const assert = require('node:assert/strict');
const {
  resolveRequestIdentity,
  buildOwnedApiUrl,
  countJobsForUser,
  enforceUserJobLimits,
  assertJobOwnership,
  createSignedSessionToken,
  verifySignedSessionToken,
  userIdFromSessionId,
  parseCookieHeader,
} = require('../multi-user-policy');

const secret = 'test-secret';
const cookieName = 'ggc_session_test';
const signedToken = createSignedSessionToken('sess_cookie_owner', secret);
const cookieIdentity = resolveRequestIdentity({
  headers: { cookie: `${cookieName}=${encodeURIComponent(signedToken)}` },
  ip: '127.0.0.1',
}, { allowAnonymous: true, sessionSecret: secret, sessionCookieName: cookieName });
assert.equal(cookieIdentity.sessionId, 'sess_cookie_owner');
assert.equal(cookieIdentity.userId, userIdFromSessionId('sess_cookie_owner'));
assert.equal(cookieIdentity.source, 'signed_cookie');
assert.equal(cookieIdentity.setCookie, null);

const issuedIdentity = resolveRequestIdentity({
  headers: { 'user-agent': 'ua' },
  ip: '10.0.0.4',
}, { allowAnonymous: true, sessionSecret: secret, sessionCookieName: cookieName });
assert.match(issuedIdentity.userId, /^anon_/);
assert.equal(issuedIdentity.anonymous, true);
assert.equal(issuedIdentity.source, 'new_signed_cookie');
assert.match(issuedIdentity.setCookie, /^ggc_session_test=/);
assert.ok(issuedIdentity.setCookie.includes('HttpOnly'));
assert.ok(issuedIdentity.setCookie.includes('SameSite=Lax'));
const issuedCookieValue = parseCookieHeader(issuedIdentity.setCookie)[cookieName];
assert.equal(verifySignedSessionToken(issuedCookieValue, secret), issuedIdentity.sessionId);

const forgedBodyIdentity = resolveRequestIdentity({
  body: { userId: 'attacker_body', sessionId: 'sess_body' },
  ip: '127.0.0.1',
}, { allowAnonymous: true, sessionSecret: secret, sessionCookieName: cookieName });
assert.notEqual(forgedBodyIdentity.userId, 'attacker_body');
assert.equal(forgedBodyIdentity.source, 'new_signed_cookie');

const forgedQueryIdentity = resolveRequestIdentity({
  query: { userId: 'attacker_query', sessionId: 'sess_query' },
  ip: '127.0.0.1',
}, { allowAnonymous: true, sessionSecret: secret, sessionCookieName: cookieName });
assert.notEqual(forgedQueryIdentity.userId, 'attacker_query');
assert.equal(forgedQueryIdentity.source, 'new_signed_cookie');

const forgedHeaderIdentity = resolveRequestIdentity({
  headers: { 'x-user-id': 'attacker_header', 'x-session-id': 'sess_header' },
  ip: '127.0.0.1',
}, { allowAnonymous: true, sessionSecret: secret, sessionCookieName: cookieName });
assert.notEqual(forgedHeaderIdentity.userId, 'attacker_header');
assert.equal(forgedHeaderIdentity.source, 'new_signed_cookie');

const identityFromTrustedHeader = resolveRequestIdentity({
  headers: { 'x-user-id': 'user_1', 'x-session-id': 'sess_1' },
  ip: '127.0.0.1',
}, { allowAnonymous: true, sessionSecret: secret, trustProxyHeaders: true });
assert.equal(identityFromTrustedHeader.userId, 'user_1');
assert.equal(identityFromTrustedHeader.sessionId, 'sess_1');
assert.equal(identityFromTrustedHeader.anonymous, false);
assert.equal(identityFromTrustedHeader.source, 'trusted_header');

assert.throws(() => resolveRequestIdentity({ ip: '10.0.0.5' }, { allowAnonymous: false, sessionSecret: secret }), /Не удалось определить пользователя/);

assert.equal(
  buildOwnedApiUrl('/api/download/abc', { userId: 'user_1', sessionId: 'sess_1' }),
  '/api/download/abc',
);

const stats = countJobsForUser(
  [{ requestId: '1', userId: 'user_1' }, { requestId: '2', userId: 'user_2' }],
  new Map([
    ['3', { job: { requestId: '3', userId: 'user_1' } }],
  ]),
  'user_1',
);
assert.deepEqual(stats, { userId: 'user_1', queued: 1, active: 1, total: 2 });

assert.throws(() => enforceUserJobLimits({ queued: 0, active: 1, total: 1 }, { maxActiveJobsPerUser: 1 }), /активных задач/);
assert.throws(() => enforceUserJobLimits({ queued: 2, active: 0, total: 2 }, { maxQueuedJobsPerUser: 2 }), /в очереди/);
assert.throws(() => enforceUserJobLimits({ queued: 1, active: 1, total: 2 }, { maxTotalJobsPerUser: 2 }), /общий лимит/);
assert.equal(enforceUserJobLimits({ queued: 0, active: 0, total: 0 }, { maxActiveJobsPerUser: 1, maxQueuedJobsPerUser: 1, maxTotalJobsPerUser: 1 }), true);

const ownerA = resolveRequestIdentity({
  headers: { cookie: `${cookieName}=${encodeURIComponent(createSignedSessionToken('sess_owner_a', secret))}` },
}, { allowAnonymous: true, sessionSecret: secret, sessionCookieName: cookieName });
const ownerB = resolveRequestIdentity({
  headers: { cookie: `${cookieName}=${encodeURIComponent(createSignedSessionToken('sess_owner_b', secret))}` },
}, { allowAnonymous: true, sessionSecret: secret, sessionCookieName: cookieName });
assert.equal(assertJobOwnership({ userId: ownerA.userId }, ownerA, { requireOwnership: true }), true);
assert.throws(() => assertJobOwnership({ userId: ownerA.userId }, ownerB, { requireOwnership: true }), /нет доступа/i);
assert.equal(assertJobOwnership({ userId: 'user_1' }, { userId: 'user_1' }, { requireOwnership: true }), true);
assert.throws(() => assertJobOwnership({ userId: 'user_1' }, { userId: 'user_2' }, { requireOwnership: true }), /нет доступа/i);

console.log('test-multi-user-policy: ok');
