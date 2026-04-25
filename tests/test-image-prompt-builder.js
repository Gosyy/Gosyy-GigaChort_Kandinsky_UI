const assert = require('node:assert');
const {
  buildPrompt,
  buildNegativePrompt,
  buildSlideImageSpec,
  extractVisualAnchors,
  pickMainSubject,
} = require('../image-prompt-builder');

function run(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
}

const demoSlide = {
  type: 'content',
  title: 'Технология маринования',
  bullets: [
    'Подготовка сырья',
    'Состав маринада',
    'Режим выдержки',
  ],
  lead: 'Стабильная технология пищевой обработки',
};

run('pickMainSubject prefers slide title', () => {
  assert.equal(pickMainSubject(demoSlide, { topic: 'Маринованные комары' }), 'Технология маринования');
});

run('extractVisualAnchors returns first two meaningful bullets', () => {
  assert.deepEqual(extractVisualAnchors(demoSlide), ['Подготовка сырья', 'Состав маринада']);
});

run('buildPrompt creates editorial realistic prompt with right-side composition hint', () => {
  const prompt = buildPrompt({
    slide: demoSlide,
    deckContext: { topic: 'Маринованные комары', imageSelectionMode: 'all_content' },
    styleMode: 'editorial_realistic',
    layoutMode: 'right_panel',
  });

  assert.match(prompt, /editorial realistic style/i);
  assert.match(prompt, /Технология маринования/);
  assert.match(prompt, /Подготовка сырья/);
  assert.match(prompt, /Состав маринада/);
  assert.match(prompt, /main subject on the right side/i);
  assert.match(prompt, /negative space on the left/i);
  assert.match(prompt, /no text, no logo, no watermark/i);
});

run('buildPrompt creates clean corporate illustration prompt with left-side composition hint', () => {
  const prompt = buildPrompt({
    slide: demoSlide,
    deckContext: { topic: 'Маринованные комары' },
    styleMode: 'corporate_clean_illustration',
    layoutMode: 'left_panel',
  });

  assert.match(prompt, /clean corporate illustration/i);
  assert.match(prompt, /main subject on the left side/i);
  assert.match(prompt, /negative space on the right/i);
  assert.match(prompt, /balanced corporate palette/i);
});

run('buildNegativePrompt returns style-aware exclusions', () => {
  const editorial = buildNegativePrompt({ styleMode: 'editorial_realistic' });
  const corporate = buildNegativePrompt({ styleMode: 'corporate_clean_illustration' });

  assert.match(editorial, /watermark/i);
  assert.match(editorial, /vector icons/i);
  assert.match(corporate, /chaotic background/i);
  assert.match(corporate, /photorealistic skin/i);
});

run('buildSlideImageSpec creates normalized spec with defaults', () => {
  const spec = buildSlideImageSpec({
    slide: demoSlide,
    slideIndex: 2,
    deckContext: {
      topic: 'Маринованные комары',
      imageSelectionMode: 'key_only',
    },
    styleMode: 'unknown_mode',
    layoutMode: 'wrong_mode',
  });

  assert.equal(spec.enabled, true);
  assert.equal(spec.selectionMode, 'key_only');
  assert.equal(spec.styleMode, 'editorial_realistic');
  assert.equal(spec.layoutMode, 'right_panel');
  assert.equal(spec.aspectRatio, '16:9');
  assert.equal(spec.seed, null);
  assert.match(spec.prompt, /editorial realistic style/i);
  assert.match(spec.negativePrompt, /watermark/i);
});

console.log('test-image-prompt-builder: ok');
