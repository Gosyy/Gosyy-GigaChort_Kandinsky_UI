const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

const DEFAULT_SLIDE_WIDTH_IN = 10;
const DEFAULT_SLIDE_HEIGHT_IN = 5.625;
const DEFAULT_DPI = 128;

function ensurePositiveNumber(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

function ensureOutputDir(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function ensureImageBoxPixels(imageBox = {}, options = {}) {
  const slideWidthIn = ensurePositiveNumber(options.slideWidthIn, DEFAULT_SLIDE_WIDTH_IN);
  const slideHeightIn = ensurePositiveNumber(options.slideHeightIn, DEFAULT_SLIDE_HEIGHT_IN);
  const dpi = ensurePositiveNumber(options.dpi, DEFAULT_DPI);

  const pxWidth = ensurePositiveNumber(
    imageBox.pxWidth,
    Math.round(ensurePositiveNumber(imageBox.w, slideWidthIn) * dpi)
  );
  const pxHeight = ensurePositiveNumber(
    imageBox.pxHeight,
    Math.round(ensurePositiveNumber(imageBox.h, slideHeightIn) * dpi)
  );

  return {
    ...imageBox,
    dpi,
    slideWidthIn,
    slideHeightIn,
    pxWidth,
    pxHeight,
  };
}

async function normalizeImageForSlide({
  rawImagePath,
  outPath,
  imageBox,
  sizingMode = 'cover',
  background = '#ffffff',
  format = 'png',
  dpi = DEFAULT_DPI,
  slideWidthIn = DEFAULT_SLIDE_WIDTH_IN,
  slideHeightIn = DEFAULT_SLIDE_HEIGHT_IN,
}) {
  if (!rawImagePath || !String(rawImagePath).trim()) {
    throw new Error('rawImagePath is required');
  }
  if (!outPath || !String(outPath).trim()) {
    throw new Error('outPath is required');
  }

  const metrics = ensureImageBoxPixels(imageBox, { dpi, slideWidthIn, slideHeightIn });
  ensureOutputDir(outPath);

  const normalizedFormat = String(format || 'png').trim().toLowerCase() === 'jpeg' ? 'jpeg' : 'png';
  const normalizedSizing = ['cover', 'contain', 'fill'].includes(String(sizingMode || '').trim().toLowerCase())
    ? String(sizingMode).trim().toLowerCase()
    : 'cover';

  let pipeline = sharp(rawImagePath).rotate();

  if (normalizedSizing === 'cover') {
    pipeline = pipeline.resize(metrics.pxWidth, metrics.pxHeight, {
      fit: 'cover',
      position: 'attention',
    });
  } else if (normalizedSizing === 'contain') {
    pipeline = pipeline.resize(metrics.pxWidth, metrics.pxHeight, {
      fit: 'contain',
      background,
    });
  } else {
    pipeline = pipeline.resize(metrics.pxWidth, metrics.pxHeight, {
      fit: 'fill',
    });
  }

  if (normalizedFormat === 'jpeg') {
    await pipeline.jpeg({ quality: 92 }).toFile(outPath);
  } else {
    await pipeline.png().toFile(outPath);
  }

  const meta = await sharp(outPath).metadata();
  return {
    outputPath: outPath,
    format: normalizedFormat,
    sizingMode: normalizedSizing,
    width: Number(meta.width || metrics.pxWidth),
    height: Number(meta.height || metrics.pxHeight),
    imageBox: metrics,
  };
}

module.exports = {
  DEFAULT_SLIDE_WIDTH_IN,
  DEFAULT_SLIDE_HEIGHT_IN,
  DEFAULT_DPI,
  ensureImageBoxPixels,
  normalizeImageForSlide,
};
