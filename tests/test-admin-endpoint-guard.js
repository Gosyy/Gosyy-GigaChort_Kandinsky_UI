const assert = require('node:assert/strict');
const {
  createAdminEndpointGuard,
  extractAdminToken,
  getRequestIp,
  isLoopbackIp,
  normalizeIp,
} = require('../admin-endpoint-guard');

function runGuard(options, reqOverrides = {}) {
  const guard = createAdminEndpointGuard(options);
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      headers: {},
      body: null,
      setHeader(name, value) {
        this.headers[String(name).toLowerCase()] = String(value);
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        resolve({ nextCalled: false, statusCode: this.statusCode, body, headers: this.headers });
        return this;
      },
      end(body) {
        this.body = body;
        resolve({ nextCalled: false, statusCode: this.statusCode, body, headers: this.headers });
      },
    };
    const req = {
      headers: {},
      ip: '127.0.0.1',
      socket: { remoteAddress: '127.0.0.1' },
      ...reqOverrides,
    };
    guard(req, res, () => resolve({ nextCalled: true, statusCode: res.statusCode, body: null, headers: res.headers }));
  });
}

async function main() {
  assert.equal(normalizeIp('::ffff:127.0.0.1'), '127.0.0.1');
  assert.equal(normalizeIp('203.0.113.10, 10.0.0.1'), '203.0.113.10');
  assert.equal(isLoopbackIp('127.12.3.4'), true);
  assert.equal(isLoopbackIp('10.0.0.7'), false);
  assert.equal(getRequestIp({ ip: '10.0.0.1', headers: { 'x-forwarded-for': '127.0.0.1' } }, { trustProxyHeaders: false }), '10.0.0.1');
  assert.equal(getRequestIp({ ip: '10.0.0.1', headers: { 'x-forwarded-for': '127.0.0.1' } }, { trustProxyHeaders: true }), '127.0.0.1');
  assert.equal(extractAdminToken({ headers: { authorization: 'Bearer secret-token' } }), 'secret-token');
  assert.equal(extractAdminToken({ headers: { 'x-admin-token': 'secret-token' } }), 'secret-token');

  const localDefault = await runGuard({}, { ip: '127.0.0.1' });
  assert.equal(localDefault.nextCalled, true);

  const remoteDefault = await runGuard({}, { ip: '10.0.0.10', socket: { remoteAddress: '10.0.0.10' } });
  assert.equal(remoteDefault.nextCalled, false);
  assert.equal(remoteDefault.statusCode, 403);
  assert.equal(remoteDefault.body.error, 'admin_endpoint_local_only');

  const remoteWithBearer = await runGuard(
    { apiToken: 'correct-token' },
    { ip: '10.0.0.10', socket: { remoteAddress: '10.0.0.10' }, headers: { authorization: 'Bearer correct-token' } },
  );
  assert.equal(remoteWithBearer.nextCalled, true);

  const remoteWithInvalidToken = await runGuard(
    { apiToken: 'correct-token' },
    { ip: '10.0.0.10', socket: { remoteAddress: '10.0.0.10' }, headers: { authorization: 'Bearer wrong-token' } },
  );
  assert.equal(remoteWithInvalidToken.nextCalled, false);
  assert.equal(remoteWithInvalidToken.statusCode, 401);
  assert.equal(remoteWithInvalidToken.body.error, 'admin_token_required');

  const disabled = await runGuard({ enabled: false }, { ip: '127.0.0.1' });
  assert.equal(disabled.nextCalled, false);
  assert.equal(disabled.statusCode, 404);
  assert.equal(disabled.body.error, 'admin_endpoint_disabled');

  const first = await runGuard({ rateLimitWindowMs: 60000, rateLimitMax: 1 }, { ip: '127.0.0.1' });
  const second = await runGuard({ rateLimitWindowMs: 60000, rateLimitMax: 1 }, { ip: '127.0.0.1' });
  assert.equal(first.nextCalled, true);
  assert.equal(second.nextCalled, true, 'fresh guard instances should not share rate buckets');

  const sharedGuard = createAdminEndpointGuard({ rateLimitWindowMs: 60000, rateLimitMax: 1 });
  const runShared = () => new Promise((resolve) => {
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(name, value) { this.headers[String(name).toLowerCase()] = String(value); },
      status(code) { this.statusCode = code; return this; },
      json(body) { resolve({ nextCalled: false, statusCode: this.statusCode, body, headers: this.headers }); return this; },
    };
    sharedGuard({ headers: {}, ip: '127.0.0.1', socket: { remoteAddress: '127.0.0.1' } }, res, () => resolve({ nextCalled: true, statusCode: res.statusCode, headers: res.headers }));
  });
  const allowed = await runShared();
  const limited = await runShared();
  assert.equal(allowed.nextCalled, true);
  assert.equal(limited.nextCalled, false);
  assert.equal(limited.statusCode, 429);
  assert.equal(limited.body.error, 'admin_rate_limited');
  assert.ok(Number(limited.headers['retry-after']) >= 1);

  console.log('test-admin-endpoint-guard: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
