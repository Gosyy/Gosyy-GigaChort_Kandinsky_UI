const crypto = require('node:crypto');
const fsp = require('node:fs/promises');
const path = require('node:path');

const {
  selectSlidesForImages,
  buildSelectionDiagnostics,
} = require('./image-selection-policy');
const { buildSlideImageSpec } = require('./image-prompt-builder');
const { chooseImageLayoutMode, resolveImageLayoutForSlide, calculateImageTargetPixels } = require('./presentation-layout');
const {
  buildImageCacheKey,
  ensureImageCacheDir,
  findCachedImage,
  saveCachedImage,
} = require('./image-cache');
const { CONFIG } = require('./config');
const { withGlobalImageSlot } = require('./image-global-semaphore');

function ensureLogger(logger) {
  if (logger && typeof logger.info === 'function' && typeof logger.warn === 'function' && typeof logger.error === 'function') {
    return logger;
  }
  return {
    debug() {},
    info() {},
    warn() {},
    error() {},
  };
}

function ensurePaths(paths = {}) {
  const outputDir = String(paths.outputDir || '').trim();
  if (!outputDir) throw new Error('paths.outputDir is required');
  return {
    outputDir,
    imagesDir: path.join(outputDir, 'images'),
    rawDir: path.join(outputDir, 'images', 'raw'),
    normalizedDir: path.join(outputDir, 'images', 'normalized'),
    cacheDir: String(paths.cacheDir || '').trim() || path.join(path.dirname(outputDir), '_image_cache'),
    summaryPath: path.join(outputDir, 'images-summary.json'),
    diagnosticsPath: path.join(outputDir, 'image-diagnostics.json'),
    selectionDiagnosticsPath: path.join(outputDir, 'image-selection-diagnostics.json'),
  };
}

async function ensureImageDirs(paths = {}) {
  const resolved = ensurePaths(paths);
  await Promise.all([
    fsp.mkdir(resolved.imagesDir, { recursive: true }),
    fsp.mkdir(resolved.rawDir, { recursive: true }),
    fsp.mkdir(resolved.normalizedDir, { recursive: true }),
    ensureImageCacheDir(resolved.cacheDir),
  ]);
  return resolved;
}

function imageExtension(config = CONFIG) {
  return String(config?.image?.outputFormat || 'png').trim().toLowerCase() === 'jpeg' ? 'jpg' : 'png';
}

function buildNormalizedImagePath(paths, slideIndex, config = CONFIG) {
  const ext = imageExtension(config);
  return path.join(paths.normalizedDir, `slide-${String(slideIndex + 1).padStart(2, '0')}.${ext}`);
}

function getDeckSlides(deckPlan) {
  if (!deckPlan || !Array.isArray(deckPlan.slides)) return [];
  return deckPlan.slides;
}

async function writeJsonArtifact(filePath, payload) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(filePath, JSON.stringify(payload, null, 2), 'utf8');
  return filePath;
}

async function writeImagesSummary(summaryPath, summary) {
  return writeJsonArtifact(summaryPath, summary);
}

function hashPrompt(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

async function fileExists(filePath) {
  if (!filePath) return false;
  try {
    await fsp.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function buildDiagnosticsHeader({ requestId, jobId, userId, imageOptions, config, slides, selectedSlides }) {
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    requestId,
    jobId,
    userId,
    imageEnabled: Boolean(imageOptions?.enabled),
    provider: config?.image?.provider || 'kandinsky',
    styleMode: imageOptions?.styleMode || config?.image?.styleDefault || 'editorial_realistic',
    selectionMode: imageOptions?.selectionMode || config?.image?.selectionDefault || 'all_content',
    outputFormat: config?.image?.outputFormat || 'png',
    slidesRequested: slides.length,
    slidesSelected: selectedSlides.length,
  };
}

function buildCachePayload({ imageSpec, imageLayout, config }) {
  return {
    provider: config?.image?.provider || 'kandinsky',
    prompt: imageSpec?.prompt,
    negativePrompt: imageSpec?.negativePrompt,
    styleMode: imageSpec?.styleMode,
    layoutMode: imageSpec?.layoutMode || 'right_panel',
    sizingMode: imageLayout?.sizingMode || 'cover',
    width: Number(imageSpec?.widthPx || config?.image?.width || 1280),
    height: Number(imageSpec?.heightPx || config?.image?.height || 768),
    format: config?.image?.outputFormat || 'png',
  };
}

async function materializeCachedImage(cached, normalizedPath) {
  await fsp.mkdir(path.dirname(normalizedPath), { recursive: true });
  await fsp.copyFile(cached.imagePath, normalizedPath);
  const outputExists = await fileExists(normalizedPath);
  return {
    outputPath: normalizedPath,
    outputExists,
    meta: cached.meta || null,
  };
}

async function enrichDeckWithImages({
  requestId,
  jobId,
  userId = 'anonymous',
  deckPlan,
  generationOptions = {},
  config = CONFIG,
  logger,
  progress,
  paths,
  deps = {},
} = {}) {
  if (!requestId) throw new Error('requestId is required');
  if (!jobId) throw new Error('jobId is required');
  if (!deckPlan || !Array.isArray(deckPlan.slides)) throw new Error('deckPlan.slides is required');

  const activeLogger = ensureLogger(logger);
  const imageOptions = generationOptions.imageOptions || { enabled: false };
  const resolvedPaths = await ensureImageDirs({ ...paths, cacheDir: paths?.cacheDir || config?.image?.cacheDir });
  const slides = getDeckSlides(deckPlan);
  const selectionDiagnostics = buildSelectionDiagnostics(deckPlan, imageOptions.selectionMode);
  const selectedSlides = imageOptions.enabled ? selectSlidesForImages(deckPlan, imageOptions.selectionMode) : [];
  const diagnosticsHeader = buildDiagnosticsHeader({ requestId, jobId, userId, imageOptions, config, slides, selectedSlides });

  const summary = {
    ...diagnosticsHeader,
    slidesGenerated: 0,
    slidesSkipped: 0,
    cacheHits: 0,
    providerFailures: 0,
    normalizationFailures: 0,
    items: [],
  };

  const diagnostics = {
    ...diagnosticsHeader,
    selectionDiagnostics,
    items: [],
  };

  await writeJsonArtifact(resolvedPaths.selectionDiagnosticsPath, selectionDiagnostics);

  if (!imageOptions.enabled) {
    await writeImagesSummary(resolvedPaths.summaryPath, summary);
    await writeJsonArtifact(resolvedPaths.diagnosticsPath, diagnostics);
    return { deckPlan, summary, diagnostics, paths: resolvedPaths };
  }

  const provider = deps.generateImageForSlide || require('./image-provider').generateImageForSlide;
  const postprocess = deps.normalizeImageForSlide || require('./image-postprocess').normalizeImageForSlide;

  if (selectedSlides.length > 0 && typeof progress?.addTotalUnits === 'function') {
    progress.addTotalUnits(selectedSlides.length * 3);
  }

  if (progress?.current) {
    progress.current('building_image_prompts', `Подготавливаем изображения: ${selectedSlides.length} слайдов`, {
      ...progress.getSnapshot?.(),
      selectedSlides: selectedSlides.length,
    });
  }

  for (let index = 0; index < selectedSlides.length; index += 1) {
    const { slide, index: slideIndex, diagnostic: selectionDiagnostic } = selectedSlides[index];
    const layoutMode = chooseImageLayoutMode(slide, slideIndex, index);
    slide.layoutMode = slide.layoutMode || layoutMode;
    const imageLayout = resolveImageLayoutForSlide(slide, layoutMode);
    const imageTarget = calculateImageTargetPixels(imageLayout, {
      ppi: config?.image?.targetPpi,
      minSidePx: config?.image?.minSidePx,
      maxLongSidePx: config?.image?.maxLongSidePx,
    });
    const imageLayoutForProcessing = { ...imageLayout, pxWidth: imageTarget.widthPx, pxHeight: imageTarget.heightPx };
    const progressExtraBase = {
      currentImageSlide: index + 1,
      totalImageSlides: selectedSlides.length,
      currentSlide: slideIndex + 1,
      selectedSlides: selectedSlides.length,
    };

    slide.imageSpec = buildSlideImageSpec({
      slide,
      slideIndex,
      deckContext: {
        topic: generationOptions.topic,
        imageSelectionMode: imageOptions.selectionMode,
      },
      styleMode: imageOptions.styleMode,
      layoutMode,
      imageLayout,
      imageTargetOptions: {
        ppi: config?.image?.targetPpi,
        minSidePx: config?.image?.minSidePx,
        maxLongSidePx: config?.image?.maxLongSidePx,
      },
    });

    if (typeof progress?.step === 'function') {
      progress.step(1, 'building_image_prompts', `Подготовлен image prompt ${index + 1} из ${selectedSlides.length}`, {
        ...progress.getSnapshot?.(),
        ...progressExtraBase,
      });
    }

    const cacheKey = buildImageCacheKey(buildCachePayload({ imageSpec: slide.imageSpec, imageLayout: imageLayoutForProcessing, config }));
    const itemSummary = {
      slideIndex,
      title: String(slide?.title || '').trim(),
      type: String(slide?.type || '').trim().toLowerCase(),
      status: 'pending',
      layoutMode,
      sizingMode: imageLayout.sizingMode,
      prompt: slide.imageSpec.prompt,
      negativePrompt: slide.imageSpec.negativePrompt,
      promptHash: hashPrompt(slide.imageSpec.prompt),
      cacheKey,
      cacheHit: false,
      rawImagePath: null,
      normalizedImagePath: null,
      provider: config?.image?.provider || 'kandinsky',
      keyVisualScore: selectionDiagnostic?.keyVisualScore ?? null,
      selectionReason: selectionDiagnostic?.reason || null,
      keyVisualMatches: selectionDiagnostic?.keyVisualMatches || [],
      targetWidthPx: imageTarget.widthPx,
      targetHeightPx: imageTarget.heightPx,
      aspectRatio: imageTarget.aspectRatio,
      usedFallback: false,
      width: null,
      height: null,
      providerMeta: null,
      providerDurationMs: null,
      normalizationDurationMs: null,
      outputExists: false,
      error: null,
    };

    let generationUnitDone = false;
    let normalizationUnitDone = false;
    let providerCompleted = false;
    const startedAt = Date.now();

    try {
      const normalizedPath = buildNormalizedImagePath(resolvedPaths, slideIndex, config);
      const cacheEnabled = Boolean(config?.image?.cacheEnabled);
      if (cacheEnabled) {
        const cached = await findCachedImage(resolvedPaths.cacheDir, cacheKey, config?.image?.outputFormat || 'png');
        if (cached) {
          if (progress?.current) {
            progress.current('generating_images', `Берём изображение ${index + 1} из ${selectedSlides.length} из кэша`, {
              ...progress.getSnapshot?.(),
              ...progressExtraBase,
              cacheHit: true,
            });
          }

          const cacheStartedAt = Date.now();
          const cachedResult = await materializeCachedImage(cached, normalizedPath);
          itemSummary.providerDurationMs = Date.now() - cacheStartedAt;
          itemSummary.normalizationDurationMs = 0;
          itemSummary.cacheHit = true;
          itemSummary.width = cached.meta?.width ?? Number(config?.image?.width || 1280);
          itemSummary.height = cached.meta?.height ?? Number(config?.image?.height || 768);
          itemSummary.providerMeta = cached.meta?.providerMeta || { source: 'image-cache' };
          itemSummary.rawImagePath = cached.meta?.rawImagePath || null;
          itemSummary.normalizedImagePath = cachedResult.outputPath;
          itemSummary.outputExists = cachedResult.outputExists;
          itemSummary.status = 'ready';

          slide.imageResult = {
            provider: config?.image?.provider || 'kandinsky',
            status: 'ready',
            rawImagePath: cached.meta?.rawImagePath || null,
            normalizedImagePath: cachedResult.outputPath,
            cacheKey,
            cacheHit: true,
            width: itemSummary.width,
            height: itemSummary.height,
            targetWidthPx: itemSummary.targetWidthPx,
            targetHeightPx: itemSummary.targetHeightPx,
            aspectRatio: itemSummary.aspectRatio,
            layoutMode,
            sizingMode: imageLayout.sizingMode,
            usedFallback: false,
            meta: itemSummary.providerMeta,
            error: null,
          };

          if (typeof progress?.step === 'function') {
            generationUnitDone = true;
            progress.step(1, 'generating_images', `Изображение ${index + 1} из ${selectedSlides.length} получено из кэша`, {
              ...progress.getSnapshot?.(),
              ...progressExtraBase,
              cacheHit: true,
            });
            normalizationUnitDone = true;
            progress.step(1, 'normalizing_images', `Нормализация изображения ${index + 1} из ${selectedSlides.length} пропущена: кэш`, {
              ...progress.getSnapshot?.(),
              ...progressExtraBase,
              cacheHit: true,
            });
          }

          diagnostics.items.push({
            ...itemSummary,
            rawProviderResponse: { cacheHit: true, cacheKey },
            normalizationMeta: { cacheHit: true, outputPath: cachedResult.outputPath },
            totalSlideImageMs: Date.now() - startedAt,
          });
          summary.slidesGenerated += 1;
          summary.cacheHits += 1;
          summary.items.push(itemSummary);
          continue;
        }
      }

      const guarded = await withGlobalImageSlot({
        dir: String(config?.image?.semaphoreDir || path.join(path.dirname(resolvedPaths.outputDir), '_image_slots')),
        maxConcurrency: Number(config?.image?.maxConcurrency || 1),
        waitMs: Number(config?.image?.semaphoreWaitMs || 60000),
        staleMs: Number(config?.image?.semaphoreStaleMs || 30 * 60 * 1000),
        holder: { requestId, jobId, userId, slideIndex },
      }, async () => {
        if (progress?.current) {
          progress.current('generating_images', `Генерируем изображение ${index + 1} из ${selectedSlides.length}`, {
            ...progress.getSnapshot?.(),
            ...progressExtraBase,
          });
        }

        const providerStartedAt = Date.now();
        const raw = await provider({
          requestId,
          jobId,
          userId,
          slideIndex,
          imageSpec: slide.imageSpec,
          config,
          logger: activeLogger,
        });
        const providerDurationMs = Date.now() - providerStartedAt;
        providerCompleted = true;

        if (typeof progress?.step === 'function') {
          generationUnitDone = true;
          progress.step(1, 'generating_images', `Изображение ${index + 1} из ${selectedSlides.length} сгенерировано`, {
            ...progress.getSnapshot?.(),
            ...progressExtraBase,
          });
        }

        if (progress?.current) {
          progress.current('normalizing_images', `Нормализуем изображение ${index + 1} из ${selectedSlides.length}`, {
            ...progress.getSnapshot?.(),
            ...progressExtraBase,
          });
        }

        const normalizeStartedAt = Date.now();
        const normalized = await postprocess({
          rawImagePath: raw.rawImagePath,
          outPath: normalizedPath,
          imageBox: imageLayoutForProcessing,
          sizingMode: imageLayout.sizingMode,
          format: config?.image?.outputFormat || 'png',
        });
        const normalizationDurationMs = Date.now() - normalizeStartedAt;
        return { raw, normalized, providerDurationMs, normalizationDurationMs };
      });
      const raw = guarded.raw;
      const normalized = guarded.normalized;
      itemSummary.providerDurationMs = guarded.providerDurationMs;
      itemSummary.normalizationDurationMs = guarded.normalizationDurationMs;

      if (typeof progress?.step === 'function') {
        normalizationUnitDone = true;
        progress.step(1, 'normalizing_images', `Изображение ${index + 1} из ${selectedSlides.length} нормализовано`, {
          ...progress.getSnapshot?.(),
          ...progressExtraBase,
        });
      }

      const outputPath = normalized.outputPath;
      const outputExists = await fileExists(outputPath);

      slide.imageResult = {
        ...raw,
        status: 'ready',
        normalizedImagePath: outputPath,
        cacheKey,
        layoutMode,
        sizingMode: imageLayout.sizingMode,
        targetWidthPx: itemSummary.targetWidthPx,
        targetHeightPx: itemSummary.targetHeightPx,
        aspectRatio: itemSummary.aspectRatio,
        usedFallback: false,
        error: null,
      };

      itemSummary.status = 'ready';
      itemSummary.rawImagePath = raw.rawImagePath;
      itemSummary.normalizedImagePath = outputPath;
      itemSummary.cacheHit = Boolean(raw.cacheHit);
      itemSummary.usedFallback = Boolean(raw.usedFallback);
      itemSummary.width = raw.width ?? normalized.width ?? null;
      itemSummary.height = raw.height ?? normalized.height ?? null;
      itemSummary.providerMeta = raw.meta || null;
      itemSummary.outputExists = outputExists;
      diagnostics.items.push({
        ...itemSummary,
        rawProviderResponse: raw,
        normalizationMeta: normalized,
        totalSlideImageMs: Date.now() - startedAt,
      });

      if (cacheEnabled && outputExists) {
        await saveCachedImage(
          resolvedPaths.cacheDir,
          cacheKey,
          outputPath,
          config?.image?.outputFormat || 'png',
          {
            provider: config?.image?.provider || 'kandinsky',
            width: itemSummary.width,
            height: itemSummary.height,
            providerMeta: itemSummary.providerMeta,
            rawImagePath: raw.rawImagePath,
            layoutMode,
            sizingMode: imageLayout.sizingMode,
            targetWidthPx: itemSummary.targetWidthPx,
            targetHeightPx: itemSummary.targetHeightPx,
            aspectRatio: itemSummary.aspectRatio,
            generatedAt: new Date().toISOString(),
          },
        );
      }

      summary.slidesGenerated += 1;
      if (itemSummary.cacheHit) summary.cacheHits += 1;
    } catch (error) {
      const message = error?.message || String(error);
      activeLogger.warn('image_orchestration_slide_failed', { requestId, jobId, slideIndex, error: message });
      slide.imageResult = {
        provider: config?.image?.provider || 'kandinsky',
        status: 'skipped',
        rawImagePath: null,
        normalizedImagePath: null,
        cacheKey,
        width: null,
        height: null,
        layoutMode,
        sizingMode: imageLayout.sizingMode,
        targetWidthPx: itemSummary.targetWidthPx,
        targetHeightPx: itemSummary.targetHeightPx,
        aspectRatio: itemSummary.aspectRatio,
        usedFallback: true,
        error: message,
      };
      itemSummary.status = 'skipped';
      itemSummary.usedFallback = true;
      itemSummary.error = message;
      summary.slidesSkipped += 1;

      if (!generationUnitDone && typeof progress?.step === 'function') {
        generationUnitDone = true;
        progress.step(1, 'generating_images', `Изображение ${index + 1} из ${selectedSlides.length} пропущено`, {
          ...progress.getSnapshot?.(),
          ...progressExtraBase,
          imageError: message,
        });
      }

      if (!normalizationUnitDone && typeof progress?.step === 'function') {
        normalizationUnitDone = true;
        progress.step(1, 'normalizing_images', `Нормализация изображения ${index + 1} из ${selectedSlides.length} пропущена`, {
          ...progress.getSnapshot?.(),
          ...progressExtraBase,
          imageError: message,
        });
      }

      if (providerCompleted) {
        summary.normalizationFailures += 1;
      } else {
        summary.providerFailures += 1;
      }

      diagnostics.items.push({
        ...itemSummary,
        totalSlideImageMs: Date.now() - startedAt,
      });
    }

    summary.items.push(itemSummary);
  }

  await writeImagesSummary(resolvedPaths.summaryPath, summary);
  await writeJsonArtifact(resolvedPaths.diagnosticsPath, diagnostics);
  return { deckPlan, summary, diagnostics, paths: resolvedPaths };
}

module.exports = {
  ensurePaths,
  ensureImageDirs,
  imageExtension,
  buildNormalizedImagePath,
  writeImagesSummary,
  writeJsonArtifact,
  hashPrompt,
  enrichDeckWithImages,
};
