const assert = require('assert');
const {
  isRenderableContentSlide,
  getKeyVisualScore,
  isKeyVisualSlide,
  selectSlidesForImages,
} = require('../image-selection-policy');

const deckPlan = {
  slides: [
    { type: 'content', title: 'Введение', header: 'Контекст', bullets: ['Проблема', 'Цель', 'Подход'] },
    { type: 'two-column', title: 'Архитектура решения', header: 'Схема', bullets: ['Контур A', 'Контур B', 'Интеграция', 'Потоки'] },
    { type: 'checklist', title: 'Практическое применение', bullets: ['Сценарий 1', 'Сценарий 2', 'Сценарий 3', 'Сценарий 4'] },
    { type: 'closing', title: 'ДОКЛАД ЗАКОНЧИЛ' },
  ],
};

assert.strictEqual(isRenderableContentSlide(deckPlan.slides[0]), true);
assert.strictEqual(isRenderableContentSlide(deckPlan.slides[1]), true);
assert.strictEqual(isRenderableContentSlide(deckPlan.slides[2]), true);
assert.strictEqual(isRenderableContentSlide(deckPlan.slides[3]), false);

assert.strictEqual(getKeyVisualScore(deckPlan.slides[0]) >= 0, true);
assert.strictEqual(isKeyVisualSlide(deckPlan.slides[1]), true);
assert.strictEqual(isKeyVisualSlide(deckPlan.slides[2]), true);
assert.strictEqual(isKeyVisualSlide(deckPlan.slides[3]), false);

const allContent = selectSlidesForImages(deckPlan, 'all_content');
assert.deepStrictEqual(allContent.map((item) => item.index), [0, 1, 2]);

const keyOnly = selectSlidesForImages(deckPlan, 'key_only');
assert.deepStrictEqual(keyOnly.map((item) => item.index), [1, 2]);

const fallback = selectSlidesForImages(deckPlan, 'bad-mode');
assert.deepStrictEqual(fallback.map((item) => item.index), [0, 1, 2]);

console.log('test-image-selection-policy: ok');
