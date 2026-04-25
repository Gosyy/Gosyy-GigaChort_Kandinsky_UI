const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { generateSlideImage, warmupImageService, getImageServiceHealth } = require('../image-provider-kandinsky');

const PROJECT_DIR = path.resolve(__dirname, '..');
const PORT = 8097;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const OUTPUT_DIR = path.join(PROJECT_DIR, 'outputs', 'image-service-integration');

async function waitForReady(timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/readyz`);
      if (res.ok) {
        const data = await res.json();
        if (data.ready) return;
      }
    } catch (_) {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('Timed out waiting for image_service /readyz');
}

async function main() {
  fs.rmSync(OUTPUT_DIR, { recursive: true, force: true });
  const env = {
    ...process.env,
    PYTHONPATH: PROJECT_DIR,
    KANDINSKY_PROVIDER_MODE: 'mock',
    KANDINSKY_PORT: String(PORT),
    KANDINSKY_OUTPUT_DIR: OUTPUT_DIR,
    KANDINSKY_AUTO_WARMUP: 'false',
  };

  const child = spawn('python3', ['-m', 'uvicorn', 'image_service.app:create_app', '--factory', '--host', '127.0.0.1', '--port', String(PORT)], {
    cwd: PROJECT_DIR,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

  try {
    await waitForReady();

    const config = {
      image: {
        provider: 'kandinsky',
        serverUrl: BASE_URL,
        timeoutMs: 20000,
        warmupTimeoutMs: 10000,
        styleDefault: 'editorial_realistic',
        outputFormat: 'png',
        width: 1024,
        height: 576,
      },
    };

    const health = await getImageServiceHealth({ config });
    assert.equal(health.ok, true);
    assert.equal(health.ready, true);

    const warmup = await warmupImageService({ config, mode: 'manual', width: 512, height: 512 });
    assert.equal(warmup.ok, true);

    const result = await generateSlideImage({
      requestId: 'req-int-1',
      jobId: 'job-int-1',
      userId: 'user-int-1',
      slideIndex: 1,
      imageSpec: {
        prompt: 'Editorial realistic macro food photography of a labeled jar',
        negativePrompt: 'text, watermark',
        styleMode: 'editorial_realistic',
      },
      config,
    });

    assert.equal(result.status, 'raw_ready');
    assert.ok(result.rawImagePath);
    assert.ok(fs.existsSync(result.rawImagePath), `expected generated file ${result.rawImagePath} to exist`);
    console.log('test-image-provider-integration: ok');
  } finally {
    child.kill('SIGTERM');
    try {
      await Promise.race([once(child, 'exit'), new Promise((resolve) => setTimeout(resolve, 2000))]);
    } catch (_) {}
    if (stderr.trim()) {
      process.stderr.write(stderr);
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
