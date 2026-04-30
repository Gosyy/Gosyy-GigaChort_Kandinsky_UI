const assert = require('node:assert');
const fsp = require('node:fs/promises');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ProgressTracker } = require('../progress-tracker');
const { enrichDeckWithImages } = require('../image-orchestrator');

async function main() {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gigaglavk-image-progress-'));
  const rawBase = path.join(tmpDir, 'provider-raw');
  await fsp.mkdir(rawBase, { recursive: true });

  const trackerEvents = [];
  const tracker = new ProgressTracker({
    totalUnits: 5,
    completedUnits: 2,
    onProgress(snapshot) {
      trackerEvents.push({ ...snapshot });
    },
  });

  const deckPlan = {
    slides: [
      { type: 'content', title: 'Технология маринования', bullets: ['Подготовка сырья'] },
      { type: 'content', title: 'Практическое применение', bullets: ['Сценарии использования'] },
      { type: 'closing', title: 'ДОКЛАД ЗАКОНЧИЛ' },
    ],
  };

  const result = await enrichDeckWithImages({
    requestId: 'req-progress',
    jobId: 'job-progress',
    userId: 'user-progress',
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
    progress: tracker,
    paths: { outputDir: tmpDir },
    deps: {
      async generateImageForSlide({ slideIndex }) {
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
      async normalizeImageForSlide({ rawImagePath, outPath, sizingMode }) {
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

  assert.equal(result.summary.slidesSelected, 2);
  assert.equal(tracker.totalUnits, 11, 'tracker totalUnits should include 3 units per selected slide');
  assert.equal(tracker.completedUnits, 8, 'tracker should complete 6 image units on top of initial completedUnits=2');
  assert.equal(tracker.getPercent(), Number(((8 / 11) * 100).toFixed(2)));
  assert.ok(trackerEvents.some((item) => item.stage === 'building_image_prompts' && item.completedUnits >= 3));
  assert.ok(trackerEvents.some((item) => item.stage === 'generating_images' && item.completedUnits >= 4));
  assert.ok(trackerEvents.some((item) => item.stage === 'normalizing_images' && item.completedUnits >= 5));
  assert.ok(fs.existsSync(path.join(tmpDir, 'images-summary.json')));

  const trackerFailure = new ProgressTracker({ totalUnits: 1, completedUnits: 0 });
  const failureDeck = {
    slides: [{ type: 'content', title: 'Сбой генерации', bullets: ['Тест'] }],
  };

  const failed = await enrichDeckWithImages({
    requestId: 'req-progress-failed',
    jobId: 'job-progress-failed',
    userId: 'user-progress',
    deckPlan: failureDeck,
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
    progress: trackerFailure,
    paths: { outputDir: path.join(tmpDir, 'failed') },
    deps: {
      async generateImageForSlide() {
        throw new Error('provider down');
      },
      async normalizeImageForSlide() {
        throw new Error('normalize should not be called');
      },
    },
  });

  assert.equal(failed.summary.slidesSelected, 1);
  assert.equal(failed.summary.slidesSkipped, 1);
  assert.equal(trackerFailure.totalUnits, 4);
  assert.equal(trackerFailure.completedUnits, 3, 'prompt + generate skip + normalize skip should count as completed work units');
  assert.equal(failureDeck.slides[0].imageResult.status, 'skipped');

  console.log('test-image-progress: ok');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
