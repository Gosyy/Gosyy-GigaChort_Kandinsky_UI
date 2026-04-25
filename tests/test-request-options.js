const assert = require('assert');
const { resolveGenerationOptions, splitTopicAndRequirements, resolveImageOptions } = require('../request-options');

const parsed = splitTopicAndRequirements('Сделай слайды по теме риск-менеджмент с рисками и ограничениями, ожидаемый эффект, следующие шаги на 5 слайдов');
assert.strictEqual(parsed.topic, 'риск-менеджмент');

const options = resolveGenerationOptions({
  request: 'Сделай слайды по теме риск-менеджмент с рисками и ограничениями, ожидаемый эффект, следующие шаги на 5 слайдов',
});
assert.strictEqual(options.topic, 'риск-менеджмент');
assert.strictEqual(options.totalSlides, 5);
assert.deepStrictEqual(options.requiredSections, ['риски и ограничения', 'ожидаемый эффект', 'следующие шаги']);

const explicit = resolveGenerationOptions({
  request: 'Презентация про импортозамещение',
  requiredSections: 'Практическое использование\nДальнейшие шаги',
});
assert.deepStrictEqual(explicit.requiredSections, ['практическое применение', 'следующие шаги']);

const imageDefaults = resolveImageOptions({});
assert.deepStrictEqual(imageDefaults, {
  enabled: false,
  styleMode: 'editorial_realistic',
  selectionMode: 'all_content',
});

const imageExplicit = resolveGenerationOptions({
  request: 'Презентация про импортозамещение',
  imageEnabled: 'true',
  imageStyleMode: 'corporate_clean_illustration',
  imageSelectionMode: 'key_only',
});
assert.deepStrictEqual(imageExplicit.imageOptions, {
  enabled: true,
  styleMode: 'corporate_clean_illustration',
  selectionMode: 'key_only',
});

console.log('test-request-options: ok');
