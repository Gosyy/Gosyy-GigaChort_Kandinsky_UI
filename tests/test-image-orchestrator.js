const assert = require('node:assert');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const {
  ensurePaths,
  ensureImageDirs,
  buildNormalizedImagePath,
  enrichDeckWithImages,
} = require('../image-orchestrator');

async function main() {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gigaglavk-image-orchestrator-'));
  const paths = { outputDir: tmpDir };
  const resolved = ensurePaths(paths);
  assert.ok(resolved.rawDir.endsWith(path.join('images', 'raw')));
  await ensureImageDirs(paths);
  assert.ok(fs.existsSync(resolved.rawDir));
  assert.ok(fs.existsSync(resolved.normalizedDir));
  assert.ok(buildNormalizedImagePath(resolved, 2, { image: { outputFormat: 'png' } }).endsWith('slide-03.png'));

  const deckPlan = {
    slides: [
      {
        type: 'content',
        title: 'Технология маринования',
        bullets: ['Подготовка сырья', 'Состав маринада'],
      },
      {
        type: 'content',
        title: 'Практическое применение',
        bullets: ['Сценарии использования'],
      },
      {
        type: 'closing',
        title: 'ДОКЛАД ЗАКОНЧИЛ',
      },
    ],
  };

  const progressEvents = [];
  const progress = {
    getSnapshot() {
      return { completedUnits: 0, totalUnits: 1, percent: 0 };
    },
    current(stage, message, extra) {
      progressEvents.push({ stage, message, extra });
    },
  };

  const rawBase = path.join(tmpDir, 'provider-raw');
  await fsp.mkdir(rawBase, { recursive: true });

  let providerCalls = 0;
  const result = await enrichDeckWithImages({
    requestId: 'req-step10',
    jobId: 'job-step10',
    userId: 'user-step10',
    deckPlan,
    generationOptions: {
      topic: 'Маринованные комары',
      imageOptions: {
        enabled: true,
        styleMode: 'editorial_realistic',
        selectionMode: 'all_content',
      },
    },
    config: {
      image: {
        provider: 'kandinsky',
        outputFormat: 'png',
      },
    },
    progress,
    paths,
    deps: {
      async generateImageForSlide({ slideIndex, imageSpec }) {
        assert.equal(imageSpec.widthPx, 856);
        assert.equal(imageSpec.heightPx, 1352);
        providerCalls += 1;
        const rawPath = path.join(rawBase, `raw-${slideIndex + 1}.png`);
        await fsp.writeFile(rawPath, 'raw', 'utf8');
        return {
          provider: 'kandinsky',
          status: 'raw_ready',
          rawImagePath: rawPath,
          cacheKey: null,
          width: 1280,
          height: 768,
          usedFallback: false,
        };
      },
      async normalizeImageForSlide({ rawImagePath, outPath, sizingMode, imageBox }) {
        assert.equal(imageBox.pxWidth, 856);
        assert.equal(imageBox.pxHeight, 1352);
        await fsp.mkdir(path.dirname(outPath), { recursive: true });
        await fsp.copyFile(rawImagePath, outPath);
        return {
          outputPath: outPath,
          sizingMode,
          width: 1280,
          height: 768,
        };
      },
    },
  });

  assert.equal(providerCalls, 2);
  assert.equal(result.summary.slidesSelected, 2);
  assert.equal(result.summary.slidesGenerated, 2);
  assert.equal(result.summary.slidesSkipped, 0);
  assert.equal(result.deckPlan.slides[0].imageResult.status, 'ready');
  assert.equal(result.deckPlan.slides[0].imageSpec.widthPx, 856);
  assert.equal(result.deckPlan.slides[0].imageSpec.heightPx, 1352);
  assert.equal(result.deckPlan.slides[0].imageResult.targetWidthPx, 856);
  assert.equal(result.deckPlan.slides[0].imageResult.targetHeightPx, 1352);
  assert.equal(result.deckPlan.slides[1].imageResult.status, 'ready');
  assert.equal(result.deckPlan.slides[2].imageResult, undefined);
  assert.ok(result.deckPlan.slides[0].imageSpec.prompt.includes('Технология маринования'));
  assert.ok(fs.existsSync(result.deckPlan.slides[0].imageResult.normalizedImagePath));
  assert.ok(fs.existsSync(path.join(tmpDir, 'images-summary.json')));
  assert.ok(progressEvents.some((item) => item.stage === 'building_image_prompts'));
  assert.ok(progressEvents.some((item) => item.stage === 'generating_images'));
  assert.ok(progressEvents.some((item) => item.stage === 'normalizing_images'));

  const disabledDeck = { slides: [{ type: 'content', title: 'Без картинок', bullets: ['Тезис'] }] };
  let disabledCalls = 0;
  const disabled = await enrichDeckWithImages({
    requestId: 'req-step10-disabled',
    jobId: 'job-step10-disabled',
    userId: 'user-step10',
    deckPlan: disabledDeck,
    generationOptions: { topic: 'Тема', imageOptions: { enabled: false, styleMode: 'editorial_realistic', selectionMode: 'all_content' } },
    config: { image: { outputFormat: 'png' } },
    paths: { outputDir: path.join(tmpDir, 'disabled') },
    deps: {
      async generateImageForSlide() {
        disabledCalls += 1;
        throw new Error('should not be called');
      },
      async normalizeImageForSlide() {
        throw new Error('should not be called');
      },
    },
  });
  assert.equal(disabledCalls, 0);
  assert.equal(disabled.summary.slidesSelected, 0);
  assert.ok(fs.existsSync(path.join(tmpDir, 'disabled', 'images-summary.json')));

  console.log('test-image-orchestrator: ok');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
