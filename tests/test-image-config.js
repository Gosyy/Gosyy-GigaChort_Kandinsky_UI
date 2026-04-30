const assert = require('assert');
const path = require('path');

const CONFIG_PATH = path.resolve(__dirname, '..', 'config.js');

function loadFreshConfig(overrides = {}) {
  const previous = {};
  for (const [key, value] of Object.entries(overrides)) {
    previous[key] = process.env[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = String(value);
    }
  }
  delete require.cache[CONFIG_PATH];
  const loaded = require(CONFIG_PATH);
  for (const key of Object.keys(overrides)) {
    if (previous[key] === undefined) delete process.env[key];
    else process.env[key] = previous[key];
  }
  delete require.cache[CONFIG_PATH];
  return loaded;
}

{
  const { CONFIG, getSafeRuntimeConfig } = loadFreshConfig({
    IMAGE_ENABLED_DEFAULT: undefined,
    IMAGE_PROVIDER: undefined,
    IMAGE_SERVER_URL: undefined,
    IMAGE_TIMEOUT_MS: undefined,
    IMAGE_MAX_CONCURRENCY: undefined,
    IMAGE_STYLE_DEFAULT: undefined,
    IMAGE_SELECTION_DEFAULT: undefined,
    IMAGE_OUTPUT_FORMAT: undefined,
    IMAGE_WIDTH: undefined,
    IMAGE_HEIGHT: undefined,
    IMAGE_WARMUP_ON_START: undefined,
    IMAGE_WARMUP_TIMEOUT_MS: undefined,
    IMAGE_CACHE_ENABLED: undefined,
    IMAGE_CACHE_DIR: undefined,
  });

  assert.strictEqual(CONFIG.image.enabledDefault, false);
  assert.strictEqual(CONFIG.image.provider, 'kandinsky');
  assert.strictEqual(CONFIG.image.serverUrl, 'http://127.0.0.1:8091');
  assert.strictEqual(CONFIG.image.timeoutMs, 180000);
  assert.strictEqual(CONFIG.image.maxConcurrency, 2);
  assert.strictEqual(CONFIG.image.styleDefault, 'editorial_realistic');
  assert.strictEqual(CONFIG.image.selectionDefault, 'all_content');
  assert.strictEqual(CONFIG.image.outputFormat, 'png');
  assert.strictEqual(CONFIG.image.width, 1280);
  assert.strictEqual(CONFIG.image.height, 768);
  assert.strictEqual(CONFIG.image.warmupOnStart, false);
  assert.strictEqual(CONFIG.image.warmupTimeoutMs, 30000);
  assert.strictEqual(CONFIG.image.cacheEnabled, true);
  assert.ok(CONFIG.image.cacheDir.endsWith(path.join('outputs', '_image_cache')));

  const safe = getSafeRuntimeConfig();
  assert.strictEqual(safe.image.provider, 'kandinsky');
  assert.strictEqual(safe.image.serverUrl, 'http://127.0.0.1:8091');
  assert.strictEqual(safe.image.cacheEnabled, true);
}

{
  const { CONFIG, getSafeRuntimeConfig } = loadFreshConfig({
    IMAGE_ENABLED_DEFAULT: 'true',
    IMAGE_PROVIDER: 'KaNdInSkY',
    IMAGE_SERVER_URL: 'http://images.internal:9000/',
    IMAGE_TIMEOUT_MS: '240000',
    IMAGE_MAX_CONCURRENCY: '3',
    IMAGE_STYLE_DEFAULT: 'corporate_clean_illustration',
    IMAGE_SELECTION_DEFAULT: 'key_only',
    IMAGE_OUTPUT_FORMAT: 'jpeg',
    IMAGE_WIDTH: '1440',
    IMAGE_HEIGHT: '900',
    IMAGE_WARMUP_ON_START: 'true',
    IMAGE_WARMUP_TIMEOUT_MS: '45000',
    IMAGE_CACHE_ENABLED: 'false',
    IMAGE_CACHE_DIR: '/tmp/gigaglavk-image-cache',
  });

  assert.strictEqual(CONFIG.image.enabledDefault, true);
  assert.strictEqual(CONFIG.image.provider, 'kandinsky');
  assert.strictEqual(CONFIG.image.serverUrl, 'http://images.internal:9000');
  assert.strictEqual(CONFIG.image.timeoutMs, 240000);
  assert.strictEqual(CONFIG.image.maxConcurrency, 3);
  assert.strictEqual(CONFIG.image.styleDefault, 'corporate_clean_illustration');
  assert.strictEqual(CONFIG.image.selectionDefault, 'key_only');
  assert.strictEqual(CONFIG.image.outputFormat, 'jpeg');
  assert.strictEqual(CONFIG.image.width, 1440);
  assert.strictEqual(CONFIG.image.height, 900);
  assert.strictEqual(CONFIG.image.warmupOnStart, true);
  assert.strictEqual(CONFIG.image.warmupTimeoutMs, 45000);
  assert.strictEqual(CONFIG.image.cacheEnabled, false);
  assert.strictEqual(CONFIG.image.cacheDir, '/tmp/gigaglavk-image-cache');

  const safe = getSafeRuntimeConfig();
  assert.strictEqual(safe.image.width, 1440);
  assert.strictEqual(safe.image.height, 900);
  assert.strictEqual(safe.image.warmupOnStart, true);
  assert.strictEqual(safe.image.cacheEnabled, false);
  assert.strictEqual(safe.image.cacheDir, '/tmp/gigaglavk-image-cache');
}

{
  const { CONFIG } = loadFreshConfig({
    IMAGE_TIMEOUT_MS: '1',
    IMAGE_MAX_CONCURRENCY: '0',
    IMAGE_WIDTH: '99999',
    IMAGE_HEIGHT: '1',
    IMAGE_WARMUP_TIMEOUT_MS: '9999999',
  });

  assert.strictEqual(CONFIG.image.timeoutMs, 5000);
  assert.strictEqual(CONFIG.image.maxConcurrency, 1);
  assert.strictEqual(CONFIG.image.width, 4096);
  assert.strictEqual(CONFIG.image.height, 256);
  assert.strictEqual(CONFIG.image.warmupTimeoutMs, 600000);
}

console.log('test-image-config: ok');
