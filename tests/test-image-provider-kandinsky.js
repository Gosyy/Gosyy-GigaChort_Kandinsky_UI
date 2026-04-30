const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {
  buildKandinskyGeneratePayload,
  generateSlideImage,
  normalizeGenerateResponse,
  warmupImageService,
  getImageServiceHealth,
} = require('../image-provider-kandinsky');
const { generateImageForSlide, normalizeProvider } = require('../image-provider');

function run(name, fn) {
  Promise.resolve()
    .then(fn)
    .then(() => console.log(`ok - ${name}`))
    .catch((error) => {
      console.error(`not ok - ${name}`);
      throw error;
    });
}

async function withServer(handler, fn) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    return await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

run('buildKandinskyGeneratePayload normalizes request', () => {
  const payload = buildKandinskyGeneratePayload({
    requestId: 'req-1',
    jobId: 'job-1',
    userId: 'user-1',
    slideIndex: 2,
    imageSpec: {
      prompt: 'A clean slide visual',
      negativePrompt: 'watermark',
      styleMode: 'corporate_clean_illustration',
      seed: 7,
      widthPx: 856,
      heightPx: 1352,
    },
    config: {
      image: {
        styleDefault: 'editorial_realistic',
        outputFormat: 'png',
        width: 1440,
        height: 900,
        minSidePx: 512,
        maxLongSidePx: 2048,
      },
    },
  });

  assert.deepEqual(payload, {
    requestId: 'req-1',
    jobId: 'job-1',
    userId: 'user-1',
    slideIndex: 2,
    prompt: 'A clean slide visual',
    negativePrompt: 'watermark',
    styleMode: 'corporate_clean_illustration',
    width: 856,
    height: 1352,
    seed: 7,
    numSteps: 100,
    outputFormat: 'png',
    returnMode: 'file',
  });
});

run('normalizeGenerateResponse validates service response', () => {
  const normalized = normalizeGenerateResponse({
    ok: true,
    imagePath: '/tmp/demo.png',
    width: 1280,
    height: 768,
    seed: 42,
    cacheHit: true,
    meta: { mode: 'mock' },
  });

  assert.equal(normalized.provider, 'kandinsky');
  assert.equal(normalized.status, 'raw_ready');
  assert.equal(normalized.rawImagePath, '/tmp/demo.png');
  assert.equal(normalized.cacheHit, true);
  assert.deepEqual(normalized.meta, { mode: 'mock' });
});

run('generateSlideImage sends HTTP request and parses response', async () => {
  await withServer(async (req, res) => {
    if (req.url === '/v1/images/generate' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const payload = JSON.parse(body);
      assert.equal(payload.requestId, 'req-2');
      assert.equal(payload.jobId, 'job-2');
      assert.equal(payload.userId, 'user-2');
      assert.equal(payload.slideIndex, 4);
      assert.equal(payload.styleMode, 'editorial_realistic');
      assert.equal(payload.width, 856);
      assert.equal(payload.height, 1352);

      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        ok: true,
        provider: 'kandinsky-5-t2i-lite',
        requestId: payload.requestId,
        jobId: payload.jobId,
        slideIndex: payload.slideIndex,
        imagePath: '/srv/mock/slide-04.png',
        width: payload.width,
        height: payload.height,
        seed: 99,
        durationMs: 1234,
        cacheHit: false,
        meta: { mode: 'mock-http' },
      }));
      return;
    }

    if (req.url === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, service: 'kandinsky-image-service', providerMode: 'mock', ready: true }));
      return;
    }

    if (req.url === '/v1/images/warmup' && req.method === 'POST') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, warmed: true, durationMs: 321 }));
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: 'not_found' }));
  }, async (baseUrl) => {
    const config = {
      image: {
        provider: 'kandinsky',
        serverUrl: baseUrl,
        timeoutMs: 5000,
        warmupTimeoutMs: 5000,
        styleDefault: 'editorial_realistic',
        outputFormat: 'png',
        width: 1280,
        height: 768,
        minSidePx: 512,
        maxLongSidePx: 2048,
      },
    };

    const result = await generateSlideImage({
      requestId: 'req-2',
      jobId: 'job-2',
      userId: 'user-2',
      slideIndex: 4,
      imageSpec: {
        prompt: 'Editorial realistic scene',
        negativePrompt: 'text',
        widthPx: 856,
        heightPx: 1352,
        styleMode: 'editorial_realistic',
        seed: null,
      },
      config,
    });

    assert.equal(result.status, 'raw_ready');
    assert.equal(result.rawImagePath, '/srv/mock/slide-04.png');
    assert.equal(result.width, 856);
    assert.equal(result.height, 1352);

    const health = await getImageServiceHealth({ config });
    assert.equal(health.ok, true);
    assert.equal(health.ready, true);

    const warmup = await warmupImageService({ config, mode: 'manual', width: 640, height: 640 });
    assert.equal(warmup.ok, true);
    assert.equal(warmup.warmed, true);

    const routed = await generateImageForSlide({
      requestId: 'req-2',
      jobId: 'job-2',
      userId: 'user-2',
      slideIndex: 4,
      imageSpec: {
        prompt: 'Editorial realistic scene',
        negativePrompt: 'text',
        styleMode: 'editorial_realistic',
        widthPx: 856,
        heightPx: 1352,
      },
      config,
    });
    assert.equal(routed.provider, 'kandinsky');
    assert.equal(normalizeProvider('kandinsky'), 'kandinsky');
  });
});

console.log('test-image-provider-kandinsky: ok');
