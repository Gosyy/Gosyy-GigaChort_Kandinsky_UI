#!/usr/bin/env node
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const scriptPath = path.join(__dirname, '..', 'scripts', 'docker-smoke-check.sh');
const script = fs.readFileSync(scriptPath, 'utf8');

assert.ok(script.includes('docker compose version'), 'script must verify docker compose availability');
assert.ok(script.includes('docker compose up'), 'script must be able to start the compose stack');
assert.ok(script.includes('docker compose') && script.includes('ps --all'), 'script must inspect docker compose ps --all');
assert.ok(/Restarting\|Exited\|Dead/.test(script), 'script must detect Restarting/Exited/Dead states');
assert.ok(script.includes('/api/health'), 'script must check app health endpoint');
assert.ok(script.includes('/readyz'), 'script must check image-service readiness endpoint');
assert.ok(script.includes('--build'), 'script must support build mode');
assert.ok(script.includes('--skip-up'), 'script must support skip-up mode');

console.log('test-docker-smoke-check: ok');
