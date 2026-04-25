const assert = require('node:assert/strict');
const {
  resolveRequestIdentity,
  buildOwnedApiUrl,
  countJobsForUser,
  enforceUserJobLimits,
  assertJobOwnership,
} = require('../multi-user-policy');

const identityFromHeader = resolveRequestIdentity({
  headers: { 'x-user-id': 'user_1', 'x-session-id': 'sess_1' },
  ip: '127.0.0.1',
}, { allowAnonymous: true });
assert.equal(identityFromHeader.userId, 'user_1');
assert.equal(identityFromHeader.sessionId, 'sess_1');
assert.equal(identityFromHeader.anonymous, false);

const identityFromBody = resolveRequestIdentity({
  body: { userId: 'user_body', sessionId: 'sess_body' },
  ip: '127.0.0.1',
}, { allowAnonymous: true });
assert.equal(identityFromBody.userId, 'user_body');
assert.equal(identityFromBody.sessionId, 'sess_body');

const anonymous = resolveRequestIdentity({ ip: '10.0.0.4', headers: { 'user-agent': 'ua' } }, { allowAnonymous: true });
assert.match(anonymous.userId, /^anon_/);
assert.equal(anonymous.anonymous, true);

assert.throws(() => resolveRequestIdentity({ ip: '10.0.0.5' }, { allowAnonymous: false }), /Не удалось определить пользователя/);

assert.equal(
  buildOwnedApiUrl('/api/download/abc', { userId: 'user_1', sessionId: 'sess_1' }),
  '/api/download/abc?userId=user_1&sessionId=sess_1',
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

assert.equal(assertJobOwnership({ userId: 'user_1' }, { userId: 'user_1' }, { requireOwnership: true }), true);
assert.throws(() => assertJobOwnership({ userId: 'user_1' }, { userId: 'user_2' }, { requireOwnership: true }), /нет доступа/i);

console.log('test-multi-user-policy: ok');
