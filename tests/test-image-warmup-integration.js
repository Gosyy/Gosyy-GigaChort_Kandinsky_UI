const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { createImageWarmupManager } = require('../image-warmup');
const { warmupImageProvider, getImageProviderHealth } = require('../image-provider');

async function waitForReady(url, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (res.ok) return true;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

async function main() {
  const workDir = path.resolve(__dirname, '..');
  const env = {
    ...process.env,
    PYTHONPATH: path.resolve(workDir, '..'),
    KANDINSKY_PROVIDER_MODE: 'mock',
    KANDINSKY_MAX_CONCURRENCY: '1',
    KANDINSKY_AUTO_WARMUP: 'false',
    KANDINSKY_OUTPUT_DIR: path.join(workDir, 'outputs', 'image-warmup-integration'),
  };

  const proc = spawn('python3', ['-m', 'uvicorn', 'image_service.app:create_app', '--factory', '--host', '127.0.0.1', '--port', '8013'], {
    cwd: workDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  proc.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
  proc.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

  try {
    await waitForReady('http://127.0.0.1:8013/readyz');

    const config = {
      image: {
        provider: 'kandinsky',
        serverUrl: 'http://127.0.0.1:8013',
        warmupOnStart: true,
        warmupTimeoutMs: 15000,
        timeoutMs: 15000,
        width: 640,
        height: 640,
      },
    };

    const manager = createImageWarmupManager({
      config,
      providerWarmup: warmupImageProvider,
      providerHealth: getImageProviderHealth,
    });

    const result = await manager.startStartupWarmup();
    assert.equal(result.ok, true);
    assert.equal(result.warmupDone, true);
    assert.equal(manager.getState().providerReady, true);
    assert.equal(manager.getState().lastMode, 'startup');

    console.log('test-image-warmup-integration: ok');
  } finally {
    proc.kill('SIGTERM');
    try {
      await once(proc, 'exit');
    } catch {}
    process.stdout.write(stdout);
    process.stderr.write(stderr);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
