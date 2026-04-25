const assert = require('node:assert/strict');
const { createImageWarmupManager } = require('../image-warmup');

async function main() {
  let healthCalls = 0;
  let warmupCalls = 0;

  const manager = createImageWarmupManager({
    config: {
      image: {
        warmupOnStart: true,
      },
    },
    providerHealth: async () => {
      healthCalls += 1;
      return { ok: true, ready: true, providerMode: 'mock' };
    },
    providerWarmup: async ({ mode, width, height }) => {
      warmupCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 15));
      return { ok: true, warmed: true, durationMs: 15, mode, width: width || 768, height: height || 768 };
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
  const managerConcurrent = createImageWarmupManager({
    config: { image: { warmupOnStart: true } },
    providerHealth: async () => ({ ok: true, ready: true }),
    providerWarmup: async () => {
      concurrentCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 25));
      return { ok: true, warmed: true, durationMs: 25 };
    },
  });

  const [a, b] = await Promise.all([
    managerConcurrent.runWarmup({ mode: 'manual' }),
    managerConcurrent.runWarmup({ mode: 'manual' }),
  ]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(concurrentCalls, 1);

  const managerDisabled = createImageWarmupManager({
    config: { image: { warmupOnStart: false } },
    providerHealth: async () => ({ ok: true, ready: true }),
    providerWarmup: async () => {
      throw new Error('should not run');
    },
  });

  const disabled = await managerDisabled.startStartupWarmup();
  assert.equal(disabled.ok, true);
  assert.equal(disabled.skipped, true);
  assert.equal(disabled.reason, 'disabled_by_config');

  const managerFailure = createImageWarmupManager({
    config: { image: { warmupOnStart: true } },
    providerHealth: async () => ({ ok: true, ready: true }),
    providerWarmup: async () => {
      throw new Error('warmup failed intentionally');
    },
  });

  const failed = await managerFailure.runWarmup({ mode: 'manual', width: 512, height: 512 });
  assert.equal(failed.ok, false);
  assert.equal(managerFailure.getState().warmupDone, false);
  assert.match(managerFailure.getState().lastError, /warmup failed intentionally/);

  console.log('test-image-warmup: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
