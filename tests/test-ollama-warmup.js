const assert = require('node:assert/strict');
const {
  createOllamaWarmupManager,
  buildOpenAiUrls,
  resolveModelName,
} = require('../ollama-warmup');

async function main() {
  assert.equal(resolveModelName('qwen2.5:3b'), 'qwen2.5:3b');
  assert.equal(resolveModelName('auto'), '');
  assert.equal(resolveModelName('.'), '');

  assert.deepEqual(buildOpenAiUrls({
    baseUrl: 'http://ollama:11434/v1/',
    chatPath: '/chat/completions',
  }), {
    baseUrl: 'http://ollama:11434/v1',
    chatUrl: 'http://ollama:11434/v1/chat/completions',
    modelsUrl: 'http://ollama:11434/v1/models',
  });

  assert.deepEqual(buildOpenAiUrls({
    baseUrl: 'http://llm-gateway:8080',
    chatUrl: 'http://llm-gateway:8080/custom/chat',
    modelsUrl: 'http://llm-gateway:8080/custom/models',
  }), {
    baseUrl: 'http://llm-gateway:8080',
    chatUrl: 'http://llm-gateway:8080/custom/chat',
    modelsUrl: 'http://llm-gateway:8080/custom/models',
  });

  let healthCalls = 0;
  let warmupCalls = 0;

  const manager = createOllamaWarmupManager({
    config: {
      llm: {
        model: 'qwen2.5:3b',
        warmup: { onStart: true, timeoutMs: 1000, maxTokens: 8 },
      },
    },
    providerHealth: async () => {
      healthCalls += 1;
      return { ok: true, ready: true, models: ['qwen2.5:3b'] };
    },
    providerWarmup: async ({ mode, model }) => {
      warmupCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 15));
      return { ok: true, warmed: true, durationMs: 15, mode, model: model || 'qwen2.5:3b' };
    },
  });

  const startup = await manager.startStartupWarmup();
  assert.equal(startup.ok, true);
  assert.equal(startup.warmupDone, true);
  assert.equal(manager.getState().warmupDone, true);
  assert.equal(healthCalls, 1);
  assert.equal(warmupCalls, 1);
  assert.equal(manager.getState().providerReady, true);

  let concurrentCalls = 0;
  const concurrentManager = createOllamaWarmupManager({
    config: { llm: { warmup: { onStart: true } } },
    providerHealth: async () => ({ ok: true, ready: true }),
    providerWarmup: async () => {
      concurrentCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 25));
      return { ok: true, warmed: true, durationMs: 25 };
    },
  });

  const [a, b] = await Promise.all([
    concurrentManager.runWarmup({ mode: 'manual' }),
    concurrentManager.runWarmup({ mode: 'manual' }),
  ]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(concurrentCalls, 1);

  const disabledManager = createOllamaWarmupManager({
    config: { llm: { warmup: { onStart: false } } },
    providerHealth: async () => ({ ok: true, ready: true }),
    providerWarmup: async () => {
      throw new Error('should not run');
    },
  });

  const disabled = await disabledManager.startStartupWarmup();
  assert.equal(disabled.ok, true);
  assert.equal(disabled.skipped, true);
  assert.equal(disabled.reason, 'disabled_by_config');

  const failureManager = createOllamaWarmupManager({
    config: { llm: { warmup: { onStart: true } } },
    providerHealth: async () => ({ ok: true, ready: true }),
    providerWarmup: async () => {
      throw new Error('warmup failed intentionally');
    },
  });

  const failed = await failureManager.runWarmup({ mode: 'manual' });
  assert.equal(failed.ok, false);
  assert.equal(failureManager.getState().warmupDone, false);
  assert.match(failureManager.getState().lastError, /warmup failed intentionally/);

  console.log('test-ollama-warmup: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
