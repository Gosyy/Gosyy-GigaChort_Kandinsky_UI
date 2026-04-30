const { calculateImageTargetPixels, resolveImageLayoutForSlide } = require('./presentation-layout');

const DEFAULT_STYLE_MODE = 'editorial_realistic';
const DEFAULT_LAYOUT_MODE = 'right_panel';
const DEFAULT_SELECTION_MODE = 'all_content';
const DEFAULT_NEGATIVE_PROMPT = 'text, letters, captions, labels, watermark, logo, UI, infographic, collage, multiple frames, blurry details';

function normalizeText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function normalizeStyleMode(value) {
  const normalized = normalizeText(value).toLowerCase();
  return ['editorial_realistic', 'corporate_clean_illustration'].includes(normalized)
    ? normalized
    : DEFAULT_STYLE_MODE;
}

function normalizeLayoutMode(value) {
  const normalized = normalizeText(value).toLowerCase();
  return ['right_panel', 'left_panel', 'hero_background'].includes(normalized)
    ? normalized
    : DEFAULT_LAYOUT_MODE;
}

function normalizeSelectionMode(value) {
  const normalized = normalizeText(value).toLowerCase();
  return ['all_content', 'key_only'].includes(normalized)
    ? normalized
    : DEFAULT_SELECTION_MODE;
}

function clampBullets(bullets, maxItems = 2) {
  if (!Array.isArray(bullets)) return [];
  return bullets
    .map((item) => normalizeText(item))
    .filter(Boolean)
    .slice(0, maxItems);
}

function pickMainSubject(slide, deckContext = {}) {
  const title = normalizeText(slide?.title);
  if (title) return title;

  const topic = normalizeText(deckContext?.topic);
  if (topic) return topic;

  const bullets = clampBullets(slide?.bullets, 1);
  if (bullets.length) return bullets[0];

  return 'presentation subject';
}

function extractVisualAnchors(slide, maxItems = 2) {
  const candidates = [
    ...clampBullets(slide?.bullets, maxItems),
    normalizeText(slide?.lead),
    normalizeText(slide?.purpose),
  ].filter(Boolean);

  return candidates.slice(0, maxItems);
}

function buildLayoutDirective(layoutMode) {
  switch (normalizeLayoutMode(layoutMode)) {
    case 'left_panel':
      return 'main subject on the left side, negative space on the right for slide text';
    case 'hero_background':
      return 'composition suitable for a full-slide hero background, visually clean center and edges, no embedded text';
    case 'right_panel':
    default:
      return 'main subject on the right side, negative space on the left for slide text';
  }
}

function buildStylePrefix(styleMode) {
  const normalized = normalizeStyleMode(styleMode);
  if (normalized === 'corporate_clean_illustration') {
    return 'Clean corporate illustration for a presentation slide, simplified polished shapes, minimalistic business-style composition';
  }

  return 'Illustration for a presentation slide, editorial realistic style, controlled lighting, high-detail visual scene';
}

function buildNegativePrompt({ styleMode } = {}) {
  const normalized = normalizeStyleMode(styleMode);
  if (normalized === 'corporate_clean_illustration') {
    return `${DEFAULT_NEGATIVE_PROMPT}, photorealistic skin, gritty texture, chaotic background`;
  }
  return `${DEFAULT_NEGATIVE_PROMPT}, vector icons, flat UI elements, overdrawn outlines`;
}

function buildPrompt({ slide, deckContext = {}, styleMode, layoutMode }) {
  const normalizedStyle = normalizeStyleMode(styleMode);
  const stylePrefix = buildStylePrefix(normalizedStyle);
  const layoutDirective = buildLayoutDirective(layoutMode);
  const mainSubject = pickMainSubject(slide, deckContext);
  const anchors = extractVisualAnchors(slide, 2);
  const topic = normalizeText(deckContext?.topic);

  const parts = [
    stylePrefix,
    `main subject: ${mainSubject}`,
  ];

  if (topic && topic.toLowerCase() !== mainSubject.toLowerCase()) {
    parts.push(`presentation topic context: ${topic}`);
  }

  if (anchors.length) {
    parts.push(`visual anchors: ${anchors.join('; ')}`);
  }

  parts.push(layoutDirective);
  parts.push('clean slide-friendly composition');
  parts.push('no text, no logo, no watermark');

  if (normalizedStyle === 'editorial_realistic') {
    parts.push('soft controlled light, realistic materials, natural depth of field');
  } else {
    parts.push('balanced corporate palette, simplified forms, polished illustration style');
  }

  return parts.join(', ');
}

function buildSlideImageSpec({
  slide,
  slideIndex,
  deckContext = {},
  styleMode = DEFAULT_STYLE_MODE,
  layoutMode = DEFAULT_LAYOUT_MODE,
  imageLayout = null,
  imageTargetOptions = {},
} = {}) {
  const normalizedStyle = normalizeStyleMode(styleMode);
  const normalizedLayout = normalizeLayoutMode(layoutMode);
  const selectionMode = normalizeSelectionMode(deckContext?.imageSelectionMode);
  const resolvedImageLayout = imageLayout || resolveImageLayoutForSlide({ ...slide, layoutMode: normalizedLayout }, normalizedLayout);
  const target = calculateImageTargetPixels(resolvedImageLayout, imageTargetOptions);

  return {
    enabled: true,
    selectionMode,
    styleMode: normalizedStyle,
    priority: 'normal',
    layoutMode: normalizedLayout,
    prompt: buildPrompt({
      slide,
      slideIndex,
      deckContext,
      styleMode: normalizedStyle,
      layoutMode: normalizedLayout,
    }),
    negativePrompt: buildNegativePrompt({ styleMode: normalizedStyle }),
    widthPx: target.widthPx,
    heightPx: target.heightPx,
    aspectRatio: target.aspectRatio,
    aspectRatioText: target.aspectRatioText,
    seed: null,
  };
}

module.exports = {
  DEFAULT_STYLE_MODE,
  DEFAULT_LAYOUT_MODE,
  DEFAULT_SELECTION_MODE,
  normalizeText,
  normalizeStyleMode,
  normalizeLayoutMode,
  normalizeSelectionMode,
  clampBullets,
  pickMainSubject,
  extractVisualAnchors,
  buildLayoutDirective,
  buildStylePrefix,
  buildNegativePrompt,
  buildPrompt,
  buildSlideImageSpec,
};
