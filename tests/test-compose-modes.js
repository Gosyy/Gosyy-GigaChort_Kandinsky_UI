#!/usr/bin/env node
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

function read(file) {
  return fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
}

const base = read('docker-compose.yml');
const gpu = read('docker-compose.gpu.yml');
const models = read('docker-compose.models.yml');
const offline = read('docker-compose.offline.yml');
const readme = read('README.md');

assert.ok(base.includes('build:'), 'base compose must support local build workflow');
assert.ok(base.includes('image-service'), 'base compose must include image-service');
assert.ok(!base.includes('./models:/app/models'), 'base compose must not bind-mount /app/models');

assert.ok(gpu.includes('KANDINSKY_PROVIDER_MODE: kandinsky5'), 'gpu compose must enable kandinsky5 mode');
assert.ok(gpu.includes('capabilities: [gpu]'), 'gpu compose must declare GPU capability');

assert.ok(models.includes('./models:/app/models'), 'models override must bind-mount host models directory');

assert.ok(offline.includes('gigaglavk/app:offline-v1.0'), 'offline compose must use prebuilt app image');
assert.ok(offline.includes('gigaglavk/image-service:offline-v1.0'), 'offline compose must use prebuilt image-service image');
assert.ok(!offline.includes('build:'), 'offline compose must not rebuild images');
assert.ok(!offline.includes('./models:/app/models'), 'offline compose must remain self-contained');
assert.ok(offline.includes('KANDINSKY_PROVIDER_MODE: ${KANDINSKY_PROVIDER_MODE:-kandinsky5}'), 'offline compose must default to kandinsky5 runtime');
assert.ok(offline.includes('KANDINSKY_WEIGHTS_MODE: ${KANDINSKY_WEIGHTS_MODE:-baked}'), 'offline compose must default to baked weights');
assert.ok(offline.includes('KANDINSKY_OFFLINE_RUNTIME: ${KANDINSKY_OFFLINE_RUNTIME:-true}'), 'offline compose must enable offline runtime');
assert.ok(offline.includes('HF_HUB_OFFLINE: ${HF_HUB_OFFLINE:-1}'), 'offline compose must default HF_HUB_OFFLINE=1');
assert.ok(offline.includes('TRANSFORMERS_OFFLINE: ${TRANSFORMERS_OFFLINE:-1}'), 'offline compose must default TRANSFORMERS_OFFLINE=1');

assert.ok(readme.includes('docker-compose.offline.yml'), 'README must document offline compose mode');
assert.ok(readme.includes('docker-compose.gpu.yml'), 'README must document GPU compose mode');
assert.ok(readme.includes('docker-compose.models.yml'), 'README must document models override mode');
assert.ok(readme.includes('docker-compose.kandinsky-cache.yml'), 'README must document Kandinsky external-cache override mode');

console.log('test-compose-modes: ok');
