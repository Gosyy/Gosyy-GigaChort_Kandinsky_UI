const assert = require('node:assert');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { enrichDeckWithImages } = require('../image-orchestrator');
const { buildSelectionDiagnostics, describeSlideImageSelection } = require('../image-selection-policy');

async function main() {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gigaglavk-image-diagnostics-'));
  const deckPlan = {
    slides: [
      { type: 'content', title: 'Архитектура решения', bullets: ['Схема сервиса', 'Pipeline inference'] },
      { type: 'content', title: 'Обзор темы', bullets: ['Фон', 'Контекст'] },
      { type: 'closing', title: 'ДОКЛАД ЗАКОНЧИЛ' },
    ],
  };

  const selection = buildSelectionDiagnostics(deckPlan, 'key_only');
  assert.equal(selection.length, 3);
  assert.equal(selection[0].selected, true);
  assert.equal(selection[0].reason, 'key_visual_threshold_met');
  assert.equal(selection[2].selected, false);
  assert.equal(selection[2].reason, 'slide_type_not_renderable');

  const desc = describeSlideImageSelection(deckPlan.slides[1], 'all_content');
  assert.equal(desc.selected, true);
  assert.equal(desc.reason, 'all_content_renderable');

  const rawDir = path.join(tmpDir, 'provider');
  await fsp.mkdir(rawDir, { recursive: true });

  const result = await enrichDeckWithImages({
    requestId: 'req-step13',
    jobId: 'job-step13',
    userId: 'user-step13',
    deckPlan,
    generationOptions: {
      topic: 'Маринованные комары',
      imageOptions: {
        enabled: true,
        styleMode: 'editorial_realistic',
        selectionMode: 'key_only',
      },
    },
    config: {
      image: {
        provider: 'kandinsky',
        outputFormat: 'png',
        styleDefault: 'editorial_realistic',
        selectionDefault: 'all_content',
      },
    },
    paths: { outputDir: tmpDir },
    deps: {
      async generateImageForSlide({ slideIndex }) {
        const rawImagePath = path.join(rawDir, `raw-${slideIndex + 1}.png`);
        await fsp.writeFile(rawImagePath, 'raw', 'utf8');
        return {
          provider: 'kandinsky',
          status: 'raw_ready',
          rawImagePath,
          cacheKey: 'cache-key-1',
          cacheHit: true,
          width: 1280,
          height: 768,
          usedFallback: false,
          meta: { providerRequestId: 'img-1' },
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

  const summaryPath = path.join(tmpDir, 'images-summary.json');
  const diagnosticsPath = path.join(tmpDir, 'image-diagnostics.json');
  const selectionPath = path.join(tmpDir, 'image-selection-diagnostics.json');

  assert.ok(fs.existsSync(summaryPath));
  assert.ok(fs.existsSync(diagnosticsPath));
  assert.ok(fs.existsSync(selectionPath));

  const summary = JSON.parse(await fsp.readFile(summaryPath, 'utf8'));
  const diagnostics = JSON.parse(await fsp.readFile(diagnosticsPath, 'utf8'));
  const selectionSaved = JSON.parse(await fsp.readFile(selectionPath, 'utf8'));

  assert.equal(summary.version, 1);
  assert.equal(summary.slidesRequested, 3);
  assert.equal(summary.slidesSelected, 1);
  assert.equal(summary.slidesGenerated, 1);
  assert.equal(summary.cacheHits, 1);
  assert.equal(summary.providerFailures, 0);
  assert.equal(summary.normalizationFailures, 0);
  assert.equal(summary.items.length, 1);
  assert.equal(summary.items[0].cacheHit, true);
  assert.ok(summary.items[0].promptHash);
  assert.equal(summary.items[0].providerMeta.providerRequestId, 'img-1');
  assert.equal(summary.items[0].outputExists, true);
  assert.equal(summary.items[0].selectionReason, 'key_visual_threshold_met');

  assert.equal(diagnostics.items.length, 1);
  assert.equal(diagnostics.items[0].rawProviderResponse.provider, 'kandinsky');
  assert.equal(diagnostics.items[0].normalizationMeta.width, 1280);
  assert.ok(diagnostics.items[0].totalSlideImageMs >= 0);

  assert.equal(selectionSaved.length, 3);
  assert.equal(selectionSaved[0].selected, true);
  assert.equal(selectionSaved[1].selected, false);
  assert.equal(selectionSaved[2].reason, 'slide_type_not_renderable');

  assert.equal(result.diagnostics.items.length, 1);
  assert.equal(result.summary.items[0].status, 'ready');

  console.log('test-image-diagnostics: ok');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
