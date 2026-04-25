#!/usr/bin/env node
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
function read(file){return fs.readFileSync(path.join(__dirname, '..', file), 'utf8');}
const base = read('docker-compose.yml');
const gpu = read('docker-compose.gpu.yml');
const cache = read('docker-compose.kandinsky-cache.yml');
const dev = read('docker-compose.kandinsky-dev.yml');
const readme = read('README.md');
const offline = read('DEPLOY_OFFLINE.md');
assert.ok(!gpu.includes('./vendor/kandinsky-5:/opt/kandinsky-5:ro'), 'gpu compose must not bind-mount kandinsky repo by default');
assert.ok(!gpu.includes('./kandinsky_cache:/opt/kandinsky-cache'), 'gpu compose must not bind-mount kandinsky cache by default');
assert.ok(dev.includes('./vendor/kandinsky-5:/opt/kandinsky-5:ro'), 'dev override must provide kandinsky repo bind mount');
assert.ok(cache.includes('kandinsky_cache:/opt/kandinsky-cache'), 'external-cache compose must use named volume for kandinsky cache');
assert.ok(!cache.includes('./kandinsky_cache:/opt/kandinsky-cache'), 'external-cache compose must not use host bind mount for kandinsky cache');
assert.ok(base.includes('./image_service_output:/srv/image-service-output'), 'base compose must keep image output mount');
assert.ok(readme.includes('docker-compose.kandinsky-dev.yml'), 'README must document kandinsky dev override');
assert.ok(readme.includes('named volume') || readme.includes('named volume'.toUpperCase()) || readme.includes('named volume'.replace(' ','-')), 'README should mention named volume for external cache');
assert.ok(offline.includes('docker-compose.kandinsky-dev.yml'), 'DEPLOY_OFFLINE must mention kandinsky dev override');
console.log('test-kandinsky-bind-mounts: ok');
