#!/usr/bin/env node
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const scriptPath = path.join(__dirname, '..', 'scripts', 'docker-smoke-check.sh');
const script = fs.readFileSync(scriptPath, 'utf8');

assert.ok(script.includes('--kandinsky-offline'), 'smoke check script must support --kandinsky-offline');
assert.ok(script.includes('KANDINSKY_OFFLINE_MODE="true"'), 'script must toggle kandinsky offline mode');
assert.ok(script.includes('json_ready_true'), 'script must validate ready JSON body in kandinsky offline mode');
assert.ok(script.includes('data.get("ready") is True'), 'script must require ready=true in image-service response');
assert.ok(script.includes('Image-service ready body:'), 'script must log ready body when kandinsky offline mode is enabled');

console.log('test-kandinsky-offline-smoke-check: ok');
