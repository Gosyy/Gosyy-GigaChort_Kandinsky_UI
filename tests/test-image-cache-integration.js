const assert = require('node:assert');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { enrichDeckWithImages } = require('../image-orchestrator');

async function main() {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gigaglavk-image-cache-int-'));
  const cacheDir = path.join(tmpDir, '_image_cache');
  const rawBase = path.join(tmpDir, 'provider-raw');
  await fsp.mkdir(rawBase, { recursive: true });

  const makeDeck = () => ({
    slides: [
      {
        type: 'content',
        title: 'Технология маринования',
        bullets: ['Подготовка сырья', 'Состав маринада'],
      },
      {
        type: 'closing',
        title: 'ДОКЛАД ЗАКОНЧИЛ',
      },
    ],
  });

  let providerCalls = 0;
  let normalizeCalls = 0;
  const deps = {
    async generateImageForSlide({ slideIndex }) {
      providerCalls += 1;
      const rawPath = path.join(rawBase, `raw-${providerCalls}-${slideIndex + 1}.png`);
      await fsp.writeFile(rawPath, `raw-${providerCalls}`, 'utf8');
      return {
        provider: 'kandinsky',
        status: 'raw_ready',
        rawImagePath: rawPath,
        cacheKey: null,
        width: 1280,
        height: 768,
        usedFallback: false,
        meta: { providerRequest: providerCalls },
      };
    },
    async normalizeImageForSlide({ rawImagePath, outPath, sizingMode }) {
      normalizeCalls += 1;
      await fsp.mkdir(path.dirname(outPath), { recursive: true });
      await fsp.copyFile(rawImagePath, outPath);
      return {
        outputPath: outPath,
        sizingMode,
        width: 1280,
        height: 768,
      };
    },
  };

  const config = {
    image: {
      provider: 'kandinsky',
      outputFormat: 'png',
      width: 1280,
      height: 768,
      cacheEnabled: true,
      cacheDir,
      styleDefault: 'editorial_realistic',
      selectionDefault: 'all_content',
    },
  };

  const first = await enrichDeckWithImages({
    requestId: 'req-cache-1',
    jobId: 'job-cache-1',
    userId: 'user-cache',
    deckPlan: makeDeck(),
    generationOptions: { topic: 'Маринованные комары', imageOptions: { enabled: true, styleMode: 'editorial_realistic', selectionMode: 'all_content' } },
    config,
    paths: { outputDir: path.join(tmpDir, 'job1') },
    deps,
  });

  assert.equal(providerCalls, 1);
  assert.equal(normalizeCalls, 1);
  assert.equal(first.summary.cacheHits, 0);
  assert.strictEqual(first.deckPlan.slides[0].imageResult.cacheHit, undefined);
  assert.ok(fs.existsSync(first.deckPlan.slides[0].imageResult.normalizedImagePath));

  const second = await enrichDeckWithImages({
    requestId: 'req-cache-2',
    jobId: 'job-cache-2',
    userId: 'user-cache',
    deckPlan: makeDeck(),
    generationOptions: { topic: 'Маринованные комары', imageOptions: { enabled: true, styleMode: 'editorial_realistic', selectionMode: 'all_content' } },
    config,
    paths: { outputDir: path.join(tmpDir, 'job2') },
    deps,
  });

  assert.equal(providerCalls, 1, 'provider should not be called on cache hit');
  assert.equal(normalizeCalls, 1, 'normalization should not be called on cache hit');
  assert.equal(second.summary.cacheHits, 1);
  assert.equal(second.summary.slidesGenerated, 1);
  assert.equal(second.deckPlan.slides[0].imageResult.cacheHit, true);
  assert.ok(fs.existsSync(second.deckPlan.slides[0].imageResult.normalizedImagePath));
  assert.ok(second.summary.items[0].cacheHit);

  console.log('test-image-cache-integration: ok');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
