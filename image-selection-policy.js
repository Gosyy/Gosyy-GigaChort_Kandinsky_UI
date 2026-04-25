const VISUAL_SLIDE_TYPES = new Set(['content', 'two-column', 'checklist']);

function normalizeText(value) {
  return String(value || '').trim().toLowerCase();
}

function isRenderableContentSlide(slide) {
  if (!slide || typeof slide !== 'object') return false;
  return VISUAL_SLIDE_TYPES.has(String(slide.type || '').trim().toLowerCase());
}

function getSlideVisualText(slide) {
  const parts = [
    slide?.title,
    slide?.header,
    slide?.purpose,
    slide?.lead,
    Array.isArray(slide?.bullets) ? slide.bullets.join(' ') : '',
  ];
  return normalizeText(parts.filter(Boolean).join(' | '));
}

function getKeyVisualMatches(slide) {
  const text = getSlideVisualText(slide);
  if (!text) return [];

  const weightedMatches = [
    { score: 3, label: 'architecture', pattern: /\b(архитектур|схем|диаграм|структур|конвейер|pipeline|workflow)\b/u },
    { score: 3, label: 'example', pattern: /\b(пример|кейс|сценар|демонстрац|витрин|use case)\b/u },
    { score: 2, label: 'application', pattern: /\b(практическ|применени|использован)\b/u },
    { score: 2, label: 'effect', pattern: /\b(эффект|результат|ценност|выгода|impact|benefit)\b/u },
    { score: 2, label: 'process', pattern: /\b(процесс|этап|таймлайн|roadmap|дорожн)\b/u },
    { score: 2, label: 'product', pattern: /\b(продукт|решени|сервис|платформ|system)\b/u },
    { score: 1, label: 'audience', pattern: /\b(рынок|аудитори|клиент|пользовател)\b/u },
    { score: 1, label: 'metrics', pattern: /\b(рост|динамик|сравнен|метрик|показател)\b/u },
  ];

  return weightedMatches.filter((item) => item.pattern.test(text));
}

function getKeyVisualScore(slide) {
  const matches = getKeyVisualMatches(slide);
  let score = matches.reduce((sum, item) => sum + item.score, 0);

  if (Array.isArray(slide?.bullets) && slide.bullets.length >= 4) score += 1;
  if (String(slide?.type || '').toLowerCase() === 'two-column') score += 1;
  if (String(slide?.type || '').toLowerCase() === 'checklist') score += 1;

  return score;
}

function isKeyVisualSlide(slide) {
  return isRenderableContentSlide(slide) && getKeyVisualScore(slide) >= 2;
}

function describeSlideImageSelection(slide, selectionMode = 'all_content') {
  const normalizedMode = String(selectionMode || 'all_content').trim().toLowerCase();
  const renderable = isRenderableContentSlide(slide);
  const score = getKeyVisualScore(slide);
  const matches = getKeyVisualMatches(slide).map((item) => item.label);

  if (!renderable) {
    return {
      selected: false,
      mode: normalizedMode,
      renderable: false,
      keyVisualScore: score,
      keyVisualMatches: matches,
      reason: 'slide_type_not_renderable',
    };
  }

  if (normalizedMode === 'key_only') {
    const selected = score >= 2;
    return {
      selected,
      mode: normalizedMode,
      renderable: true,
      keyVisualScore: score,
      keyVisualMatches: matches,
      reason: selected ? 'key_visual_threshold_met' : 'key_visual_threshold_not_met',
    };
  }

  return {
    selected: true,
    mode: normalizedMode,
    renderable: true,
    keyVisualScore: score,
    keyVisualMatches: matches,
    reason: 'all_content_renderable',
  };
}

function buildSelectionDiagnostics(deckPlan, selectionMode = 'all_content') {
  const slides = Array.isArray(deckPlan?.slides) ? deckPlan.slides : [];
  return slides.map((slide, index) => ({
    slideIndex: index,
    title: String(slide?.title || '').trim(),
    type: String(slide?.type || '').trim().toLowerCase(),
    ...describeSlideImageSelection(slide, selectionMode),
  }));
}

function selectSlidesForImages(deckPlan, selectionMode = 'all_content') {
  const slides = Array.isArray(deckPlan?.slides) ? deckPlan.slides : [];
  const diagnostics = buildSelectionDiagnostics(deckPlan, selectionMode);

  return slides
    .map((slide, index) => ({ slide, index, diagnostic: diagnostics[index] }))
    .filter(({ diagnostic }) => diagnostic?.selected);
}

module.exports = {
  VISUAL_SLIDE_TYPES,
  normalizeText,
  isRenderableContentSlide,
  getSlideVisualText,
  getKeyVisualMatches,
  getKeyVisualScore,
  isKeyVisualSlide,
  describeSlideImageSelection,
  buildSelectionDiagnostics,
  selectSlidesForImages,
};
