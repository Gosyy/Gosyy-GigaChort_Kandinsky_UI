function normalizeSectionTitle(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/["'`«»()\[\]{}:;!?.,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const REQUIRED_SECTION_GROUPS = {
  risks: ['риски и ограничения', 'риски', 'ограничения', 'барьеры', 'проблемы', 'зоны риска'],
  effect: ['ожидаемый эффект', 'эффект', 'результат', 'результаты', 'ценность', 'выгода'],
  application: ['практическое применение', 'применение', 'использование', 'практическое использование', 'сценарии использования'],
  next_steps: ['следующие шаги', 'дальнейшие шаги', 'план действий', 'дорожная карта', 'roadmap'],
  timeline: ['сроки реализации', 'сроки', 'этапы', 'таймлайн', 'календарный план'],
  budget: ['бюджет', 'стоимость', 'затраты', 'финансирование'],
  goals: ['цели', 'задачи', 'назначение', 'цель проекта'],
};

function detectCanonicalSection(value) {
  const normalized = normalizeSectionTitle(value);
  if (!normalized) return '';
  for (const variants of Object.values(REQUIRED_SECTION_GROUPS)) {
    if (variants.some((variant) => normalized.includes(normalizeSectionTitle(variant)) || normalizeSectionTitle(variant).includes(normalized))) {
      return variants[0];
    }
  }
  return normalized;
}

function normalizeRequiredSections(values) {
  const arr = Array.isArray(values) ? values : [values];
  const seen = new Set();
  const result = [];
  for (const value of arr) {
    const normalized = detectCanonicalSection(value);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

function matchesRequiredSection(text, section) {
  const haystack = normalizeSectionTitle(text);
  const canonical = detectCanonicalSection(section);
  if (!haystack || !canonical) return false;
  const variants = Object.values(REQUIRED_SECTION_GROUPS).find((items) => items[0] === canonical) || [canonical];
  return variants.some((variant) => {
    const normalizedVariant = normalizeSectionTitle(variant);
    return haystack.includes(normalizedVariant);
  });
}

module.exports = {
  REQUIRED_SECTION_GROUPS,
  normalizeSectionTitle,
  normalizeRequiredSections,
  matchesRequiredSection,
  detectCanonicalSection,
};
