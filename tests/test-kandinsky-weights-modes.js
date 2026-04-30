#!/usr/bin/env node
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
function read(file){ return fs.readFileSync(path.join(__dirname, '..', file), 'utf8'); }
const gpu = read('docker-compose.gpu.yml');
const cache = read('docker-compose.kandinsky-cache.yml');
const readme = read('README.md');
const deploy = read('DEPLOY_OFFLINE.md');
const imgReadme = read('image_service/README_RU.md');
assert.ok(gpu.includes('KANDINSKY_WEIGHTS_MODE: ${KANDINSKY_WEIGHTS_MODE:-baked}'), 'gpu compose must default to baked weights mode');
assert.ok(gpu.includes('KANDINSKY_CACHE_DIR: ${KANDINSKY_CACHE_DIR:-/opt/kandinsky-cache}'), 'gpu compose must expose cache dir');
assert.ok(cache.includes('KANDINSKY_WEIGHTS_MODE: external-cache'), 'cache override must enable external-cache mode');
assert.ok(cache.includes('kandinsky_cache:/opt/kandinsky-cache'), 'cache override must mount kandinsky cache dir via named volume');
assert.ok(!cache.includes('./kandinsky_cache:/opt/kandinsky-cache'), 'cache override must not use host bind mount');
assert.ok(readme.includes('docker-compose.kandinsky-cache.yml'), 'README must document kandinsky cache override');
assert.ok(deploy.includes('docker-compose.kandinsky-cache.yml'), 'DEPLOY_OFFLINE must document kandinsky cache override');
assert.ok(imgReadme.includes('external-cache'), 'image_service README must document external-cache mode');
console.log('test-kandinsky-weights-modes: ok');
