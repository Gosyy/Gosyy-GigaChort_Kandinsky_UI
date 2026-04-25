const fs = require('fs');
const assert = require('assert');

const offline = fs.readFileSync('docker-compose.offline.yml', 'utf8');
const cacheOverride = fs.readFileSync('docker-compose.kandinsky-cache.yml', 'utf8');
const readme = fs.readFileSync('README.md', 'utf8');
const deployOffline = fs.readFileSync('DEPLOY_OFFLINE.md', 'utf8');

assert(offline.includes('gigaglavk/app:offline-v1.0'), 'offline compose must use prebuilt app image');
assert(offline.includes('gigaglavk/image-service:offline-v1.0'), 'offline compose must use prebuilt image-service image');
assert(!offline.includes('build:'), 'offline compose must not rebuild images');
assert(offline.includes('KANDINSKY_PROVIDER_MODE: ${KANDINSKY_PROVIDER_MODE:-kandinsky5}'), 'offline compose must default to kandinsky5');
assert(offline.includes('KANDINSKY_WEIGHTS_MODE: ${KANDINSKY_WEIGHTS_MODE:-baked}'), 'offline compose must default to baked weights mode');
assert(offline.includes('KANDINSKY_OFFLINE_RUNTIME: ${KANDINSKY_OFFLINE_RUNTIME:-true}'), 'offline compose must enable offline runtime');
assert(offline.includes('HF_HUB_OFFLINE: ${HF_HUB_OFFLINE:-1}'), 'offline compose must set HF_HUB_OFFLINE=1 by default');
assert(offline.includes('TRANSFORMERS_OFFLINE: ${TRANSFORMERS_OFFLINE:-1}'), 'offline compose must set TRANSFORMERS_OFFLINE=1 by default');
assert(!offline.includes('./vendor/kandinsky-5:/opt/kandinsky-5:ro'), 'offline compose must not mask baked Kandinsky repo');
assert(!offline.includes('./kandinsky_cache'), 'offline compose must not use host bind mount for cache');
assert(cacheOverride.includes('kandinsky_cache:/opt/kandinsky-cache'), 'external-cache override must use named volume');
assert(readme.includes('docker-compose.offline.yml'), 'README must document offline compose');
assert(readme.includes('docker-compose.kandinsky-cache.yml'), 'README must document external-cache override');
assert(deployOffline.includes('docker-compose.offline.yml'), 'DEPLOY_OFFLINE must document offline compose');
assert(deployOffline.includes('KANDINSKY_PROVIDER_MODE=kandinsky5') || deployOffline.includes('kandinsky5'), 'DEPLOY_OFFLINE must mention kandinsky5 offline runtime');

console.log('test-kandinsky-offline-compose: ok');
