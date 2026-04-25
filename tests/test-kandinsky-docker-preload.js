import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const dockerfile = fs.readFileSync(path.resolve('image_service/Dockerfile'), 'utf8');

assert.match(dockerfile, /ARG KANDINSKY_PRELOAD_ON_BUILD=false/);
assert.match(dockerfile, /ARG KANDINSKY_CACHE_DIR=\/opt\/kandinsky-cache/);
assert.match(dockerfile, /HF_HUB_OFFLINE=0 TRANSFORMERS_OFFLINE=0/);
assert.match(dockerfile, /python -m image_service\.scripts\.preload_kandinsky_weights --mode build/);

const preloadIdx = dockerfile.indexOf('python -m image_service.scripts.preload_kandinsky_weights --mode build');
const offlineIdx = dockerfile.indexOf('ENV HF_HUB_OFFLINE=1');
assert.ok(preloadIdx !== -1 && offlineIdx !== -1 && preloadIdx < offlineIdx, 'preload must happen before offline env');

console.log('test-kandinsky-docker-preload: ok');
