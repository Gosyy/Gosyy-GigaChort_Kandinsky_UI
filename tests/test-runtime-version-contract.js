const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8').trim();

assert.strictEqual(read('.nvmrc'), '20', '.nvmrc must pin Node 20');
assert.strictEqual(read('.node-version'), '20', '.node-version must pin Node 20 for asdf/mise-style tooling');
assert.strictEqual(read('.python-version'), '3.10', '.python-version must pin Python 3.10');

const pkg = JSON.parse(read('package.json'));
assert.strictEqual(pkg.engines.node, '>=20 <21', 'package engines must reject non-Node-20 runtimes');
assert.strictEqual(pkg.packageManager, 'npm@10', 'packageManager must pin npm 10');
assert.strictEqual(pkg.scripts.preinstall, 'node scripts/check-runtime-versions.js --node-only');
assert.strictEqual(pkg.scripts['check:runtime'], 'node scripts/check-runtime-versions.js');
assert.strictEqual(pkg.scripts['check:runtime:node'], 'node scripts/check-runtime-versions.js --node-only');
assert.ok(pkg.scripts['test:smoke'].startsWith('npm run check:runtime:node && npm run test:runtime-contract && npm run test:ui && '));

const runtimeCheck = read('scripts/check-runtime-versions.js');
assert.match(runtimeCheck, /expected Node 20\.x/);
assert.match(runtimeCheck, /expected Python 3\.10\.x/);
assert.match(runtimeCheck, /package\.json engines\.node must be/);

const localEnvDoc = read('LOCAL_ENVIRONMENT.md');
assert.match(localEnvDoc, /Node\.js 20\.x/);
assert.match(localEnvDoc, /Python 3\.10\.x/);
assert.match(localEnvDoc, /npm ci/);
assert.match(localEnvDoc, /source \.venv\/bin\/activate/);

console.log('test-runtime-version-contract: ok');
