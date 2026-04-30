const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const root = path.join(__dirname, '..');
const script = path.join(root, 'scripts', 'check-secrets-preflight.js');

function run(extraEnv = {}, args = []) {
  const env = {
    ...process.env,
    NODE_ENV: '',
    PREFLIGHT_STRICT: '',
    MULTI_USER_SESSION_SECRET: '',
    ADMIN_API_TOKEN: '',
    ADMIN_ENDPOINTS_LOCAL_ONLY: '',
    MULTI_USER_TRUST_QUERY_IDENTITY: '',
    MULTI_USER_TRUST_BODY_IDENTITY: '',
    ...extraEnv,
  };
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    env,
    encoding: 'utf8',
  });
  return {
    status: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    combined: `${result.stdout || ''}${result.stderr || ''}`,
  };
}

const devDefault = run();
assert.equal(devDefault.status, 0, devDefault.combined);
assert.match(devDefault.combined, /secrets-preflight: ok/);
assert.match(devDefault.combined, /MULTI_USER_SESSION_SECRET/);

const strictMissingSecret = run({}, ['--strict']);
assert.equal(strictMissingSecret.status, 1, strictMissingSecret.combined);
assert.match(strictMissingSecret.combined, /MULTI_USER_SESSION_SECRET is not set/);

const strictValidLocalOnly = run({
  MULTI_USER_SESSION_SECRET: '0123456789abcdef0123456789abcdef',
}, ['--strict']);
assert.equal(strictValidLocalOnly.status, 0, strictValidLocalOnly.combined);
assert.match(strictValidLocalOnly.combined, /secrets-preflight: ok/);

const strictRemoteAdminWithoutToken = run({
  MULTI_USER_SESSION_SECRET: '0123456789abcdef0123456789abcdef',
  ADMIN_ENDPOINTS_LOCAL_ONLY: 'false',
}, ['--strict']);
assert.equal(strictRemoteAdminWithoutToken.status, 1, strictRemoteAdminWithoutToken.combined);
assert.match(strictRemoteAdminWithoutToken.combined, /ADMIN_API_TOKEN is not set/);

const strictRemoteAdminWithToken = run({
  MULTI_USER_SESSION_SECRET: '0123456789abcdef0123456789abcdef',
  ADMIN_ENDPOINTS_LOCAL_ONLY: 'false',
  ADMIN_API_TOKEN: 'abcdef0123456789abcdef0123456789',
}, ['--strict']);
assert.equal(strictRemoteAdminWithToken.status, 0, strictRemoteAdminWithToken.combined);

const strictQueryIdentityOverride = run({
  MULTI_USER_SESSION_SECRET: '0123456789abcdef0123456789abcdef',
  MULTI_USER_TRUST_QUERY_IDENTITY: 'true',
}, ['--strict']);
assert.equal(strictQueryIdentityOverride.status, 1, strictQueryIdentityOverride.combined);
assert.match(strictQueryIdentityOverride.combined, /MULTI_USER_TRUST_QUERY_IDENTITY=true/);

const jsonReport = run({
  MULTI_USER_SESSION_SECRET: '0123456789abcdef0123456789abcdef',
}, ['--strict', '--json']);
assert.equal(jsonReport.status, 0, jsonReport.combined);
const parsed = JSON.parse(jsonReport.stdout);
assert.equal(parsed.ok, true);
assert.equal(parsed.strict, true);
assert.equal(parsed.checked.sessionSecretSet, true);

console.log('test-secrets-preflight: ok');
