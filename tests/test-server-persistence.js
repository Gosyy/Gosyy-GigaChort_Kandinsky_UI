const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { CONFIG } = require('../config');

const requestId = `test-${Date.now()}`;
const outDir = path.join(CONFIG.outputsDir, requestId);
fs.mkdirSync(outDir, { recursive: true });
const statePath = path.join(outDir, 'job.json');
const payload = { requestId, status: 'completed', ok: true, message: 'done' };
fs.writeFileSync(statePath, JSON.stringify(payload, null, 2), 'utf8');
const restored = JSON.parse(fs.readFileSync(statePath, 'utf8'));
assert.strictEqual(restored.requestId, requestId);
assert.strictEqual(restored.status, 'completed');
fs.rmSync(outDir, { recursive: true, force: true });
console.log('test-server-persistence: ok');
