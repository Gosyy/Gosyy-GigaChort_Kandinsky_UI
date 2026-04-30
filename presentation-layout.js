const PAGE = { w: 10, h: 5.625 };

const FRAME = {
  headerBar: { x: 1.45, y: 0.63, w: 7.15, h: 0.31 },
  body: { x: 1.45, y: 0.98, w: 7.15, h: 3.80 },
  headerText: { x: 1.70, y: 0.66, w: 6.65, h: 0.21 },
  title: { x: 1.82, y: 1.47, w: 6.18, h: 0.40 },
  lead: { x: 1.82, y: 1.96, w: 6.18, h: 0.50 },
  bullets: { x: 1.82, y: 2.42, w: 6.18, h: 1.30 },
  note: { x: 1.82, y: 4.02, w: 6.18, h: 0.28 },
  twoTitle: { x: 1.82, y: 1.47, w: 6.18, h: 0.40 },
  twoLeft: { x: 1.82, y: 2.02, w: 2.82, h: 1.55 },
  twoRight: { x: 5.28, y: 2.02, w: 2.52, h: 1.55 },
  twoDividerX: 5.08,
  twoNote: { x: 1.82, y: 4.02, w: 6.18, h: 0.28 },
  checkTitle: { x: 1.82, y: 1.47, w: 6.18, h: 0.40 },
  checkRowsTop: 2.00,
  checkRowGap: 0.50,
  checkBoxX: 1.82,
  checkTextX: 2.16,
  checkTextW: 4.80,
  checkOwnerX: 7.05,
  checkOwnerW: 0.75,
  checkNote: { x: 1.82, y: 4.02, w: 6.18, h: 0.28 },
};

const COVER_LAYOUT = {
  serviceBox: { x: 7.98, y: 0.07, w: 1.72, h: 0.48, padX: 0.07 },
  titleArea: { x: 0.00, y: 0.66, w: 10.00, h: 4.56 },
  titlePanel: { x: 3.08, y: 1.54, w: 3.98, h: 1.42 },
  titleAccent: { x: 3.33, y: 1.66, w: 0.94, h: 0.06 },
  titleBox: { x: 3.34, y: 1.86, w: 3.46, h: 0.80 },
  titleSubline: { x: 3.33, y: 2.69, w: 3.50, h: 0.14 },
  yearBox: { x: 6.05, y: 1.18, w: 1.45, h: 0.58 },
  monthBox: { x: 6.05, y: 1.78, w: 1.45, h: 0.24 },
  authorBox: { x: 8.08, y: 4.40, w: 1.08, h: 0.78 },
  closingPanel: { x: 3.08, y: 1.62, w: 3.98, h: 1.28 },
  closingAccent: { x: 3.33, y: 1.76, w: 1.08, h: 0.06 },
  closingTitleBox: { x: 3.34, y: 1.97, w: 3.48, h: 0.70 },
  closingSubline: { x: 3.33, y: 2.71, w: 3.50, h: 0.12 },
};

const SLIDE_NUMBER_BOX = { x: 9.34, y: 0.04, w: 0.36, h: 0.20 };

const IMAGE_LAYOUTS = {
  right_panel: {
    mode: 'right_panel',
    // Keep generated visuals inside the blue content frame. The previous
    // larger box visually escaped the template body and made tall Kandinsky
    // outputs look cropped near the slide edge.
    x: 6.24,
    y: 1.32,
    w: 2.14,
    h: 3.38,
    sizingMode: 'contain',
    align: 'right',
    textSafeSide: 'left',
  },
  left_panel: {
    mode: 'left_panel',
    x: 1.62,
    y: 1.32,
    w: 2.14,
    h: 3.38,
    sizingMode: 'contain',
    align: 'left',
    textSafeSide: 'right',
  },
  hero_background: {
    mode: 'hero_background',
    x: 0.00,
    y: 0.00,
    w: 10.00,
    h: 5.625,
    sizingMode: 'cover',
    align: 'center',
    textSafeSide: 'overlay',
  },
};

const IMAGE_TARGET_DEFAULTS = {
  ppi: 400,
  minSidePx: 512,
  maxLongSidePx: 2048,
  even: true,
};

const CONTENT_FRAME_WITH_IMAGE = {
  right_panel: {
    title: { x: 1.82, y: 1.47, w: 4.10, h: 0.40 },
    lead: { x: 1.82, y: 1.96, w: 4.10, h: 0.50 },
    bullets: { x: 1.82, y: 2.42, w: 4.10, h: 1.30 },
    note: { x: 1.82, y: 4.02, w: 4.10, h: 0.28 },
    twoTitle: { x: 1.82, y: 1.47, w: 4.10, h: 0.40 },
    twoLeft: { x: 1.82, y: 2.02, w: 1.86, h: 1.55 },
    twoRight: { x: 3.92, y: 2.02, w: 1.86, h: 1.55 },
    twoDividerX: 3.78,
    twoNote: { x: 1.82, y: 4.02, w: 4.10, h: 0.28 },
    checkTitle: { x: 1.82, y: 1.47, w: 4.10, h: 0.40 },
    checkRowsTop: 2.00,
    checkRowGap: 0.50,
    checkBoxX: 1.82,
    checkTextX: 2.16,
    checkTextW: 2.88,
    checkOwnerX: 5.18,
    checkOwnerW: 0.74,
    checkNote: { x: 1.82, y: 4.02, w: 4.10, h: 0.28 },
  },
  left_panel: {
    title: { x: 3.96, y: 1.47, w: 4.02, h: 0.40 },
    lead: { x: 3.96, y: 1.96, w: 4.02, h: 0.50 },
    bullets: { x: 3.96, y: 2.42, w: 4.02, h: 1.30 },
    note: { x: 3.96, y: 4.02, w: 4.02, h: 0.28 },
    twoTitle: { x: 3.96, y: 1.47, w: 4.02, h: 0.40 },
    twoLeft: { x: 3.96, y: 2.02, w: 1.84, h: 1.55 },
    twoRight: { x: 6.02, y: 2.02, w: 1.76, h: 1.55 },
    twoDividerX: 5.90,
    twoNote: { x: 3.96, y: 4.02, w: 4.02, h: 0.28 },
    checkTitle: { x: 3.96, y: 1.47, w: 4.02, h: 0.40 },
    checkRowsTop: 2.00,
    checkRowGap: 0.50,
    checkBoxX: 3.96,
    checkTextX: 4.30,
    checkTextW: 2.72,
    checkOwnerX: 7.08,
    checkOwnerW: 0.70,
    checkNote: { x: 3.96, y: 4.02, w: 4.02, h: 0.28 },
  },
  hero_background: {
    title: { x: 0.90, y: 1.12, w: 8.20, h: 0.46 },
    lead: { x: 0.90, y: 1.70, w: 7.10, h: 0.56 },
    bullets: { x: 0.90, y: 2.35, w: 4.70, h: 1.85 },
    note: { x: 0.90, y: 4.45, w: 7.10, h: 0.30 },
    twoTitle: { x: 0.90, y: 1.12, w: 8.20, h: 0.46 },
    twoLeft: { x: 0.90, y: 2.04, w: 2.35, h: 1.75 },
    twoRight: { x: 3.46, y: 2.04, w: 2.35, h: 1.75 },
    twoDividerX: 3.32,
    twoNote: { x: 0.90, y: 4.45, w: 7.10, h: 0.30 },
    checkTitle: { x: 0.90, y: 1.12, w: 8.20, h: 0.46 },
    checkRowsTop: 2.02,
    checkRowGap: 0.52,
    checkBoxX: 0.90,
    checkTextX: 1.24,
    checkTextW: 4.14,
    checkOwnerX: 5.64,
    checkOwnerW: 1.24,
    checkNote: { x: 0.90, y: 4.45, w: 7.10, h: 0.30 },
  },
};

function roundToEven(value) {
  const rounded = Math.max(1, Math.round(Number(value) || 1));
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

function calculateImageTargetPixels(imageLayout = {}, options = {}) {
  const ppi = Number(options.ppi || IMAGE_TARGET_DEFAULTS.ppi);
  const minSidePx = Number(options.minSidePx || IMAGE_TARGET_DEFAULTS.minSidePx);
  const maxLongSidePx = Number(options.maxLongSidePx || IMAGE_TARGET_DEFAULTS.maxLongSidePx);
  const widthIn = Number(imageLayout.w || 0);
  const heightIn = Number(imageLayout.h || 0);
  if (!Number.isFinite(widthIn) || widthIn <= 0 || !Number.isFinite(heightIn) || heightIn <= 0) {
    throw new Error('imageLayout.w and imageLayout.h must be positive numbers');
  }

  const aspectRatio = widthIn / heightIn;
  let widthPx = widthIn * ppi;
  let heightPx = heightIn * ppi;

  const longSide = Math.max(widthPx, heightPx);
  if (Number.isFinite(maxLongSidePx) && maxLongSidePx > 0 && longSide > maxLongSidePx) {
    const scale = maxLongSidePx / longSide;
    widthPx *= scale;
    heightPx *= scale;
  }

  const shortSide = Math.min(widthPx, heightPx);
  if (Number.isFinite(minSidePx) && minSidePx > 0 && shortSide < minSidePx) {
    const scale = minSidePx / shortSide;
    widthPx *= scale;
    heightPx *= scale;
  }

  widthPx = roundToEven(widthPx);
  heightPx = roundToEven(heightPx);

  return {
    widthPx,
    heightPx,
    aspectRatio,
    aspectRatioText: String(widthPx) + ':' + String(heightPx),
    ppi,
    minSidePx,
    maxLongSidePx,
  };
}

function isKnownImageLayoutMode(value) {
  return Boolean(value) && Object.prototype.hasOwnProperty.call(IMAGE_LAYOUTS, value);
}

function resolveImageLayoutMode(slide, preferredMode = 'right_panel') {
  if (isKnownImageLayoutMode(slide?.imageSpec?.layoutMode)) {
    return slide.imageSpec.layoutMode;
  }
  if (isKnownImageLayoutMode(slide?.imageResult?.layoutMode)) {
    return slide.imageResult.layoutMode;
  }
  if (isKnownImageLayoutMode(slide?.layoutMode)) {
    return slide.layoutMode;
  }
  if (isKnownImageLayoutMode(preferredMode)) {
    return preferredMode;
  }
  return 'right_panel';
}

function resolveImageLayoutForSlide(slide, preferredMode = 'right_panel') {
  return IMAGE_LAYOUTS[resolveImageLayoutMode(slide, preferredMode)];
}

function resolveContentFrameForSlide(slide, preferredMode = 'right_panel') {
  const mode = resolveImageLayoutMode(slide, preferredMode);
  return CONTENT_FRAME_WITH_IMAGE[mode] || CONTENT_FRAME_WITH_IMAGE.right_panel;
}

function chooseImageLayoutMode(slide, slideIndex = 0, selectionIndex = slideIndex) {
  const hasExplicitMode = isKnownImageLayoutMode(slide?.imageSpec?.layoutMode)
    || isKnownImageLayoutMode(slide?.imageResult?.layoutMode)
    || isKnownImageLayoutMode(slide?.layoutMode);

  if (hasExplicitMode) return resolveImageLayoutMode(slide, 'right_panel');

  // Alternate panels so a generated deck does not put every picture into the
  // same place. Hero background stays opt-in because it can conflict with text.
  return Number(selectionIndex || 0) % 2 === 0 ? 'right_panel' : 'left_panel';
}

module.exports = {
  PAGE,
  FRAME,
  COVER_LAYOUT,
  SLIDE_NUMBER_BOX,
  IMAGE_LAYOUTS,
  CONTENT_FRAME_WITH_IMAGE,
  IMAGE_TARGET_DEFAULTS,
  calculateImageTargetPixels,
  isKnownImageLayoutMode,
  chooseImageLayoutMode,
  resolveImageLayoutMode,
  resolveImageLayoutForSlide,
  resolveContentFrameForSlide,
};
