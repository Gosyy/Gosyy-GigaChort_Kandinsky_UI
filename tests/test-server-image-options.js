const assert = require('assert');
const { collectGenerationOptionsFromBody } = require('../generation-options');

const options = collectGenerationOptionsFromBody({
  request: 'Сделай презентацию по теме Маринованные комары на 8 слайдов',
  imageEnabled: 'true',
  imageStyleMode: 'corporate_clean_illustration',
  imageSelectionMode: 'key_only',
});

assert.strictEqual(options.topic, 'Маринованные комары');
assert.strictEqual(options.totalSlides, 8);
assert.deepStrictEqual(options.imageOptions, {
  enabled: true,
  styleMode: 'corporate_clean_illustration',
  selectionMode: 'key_only',
});

const fallback = collectGenerationOptionsFromBody({
  request: 'Презентация про риски проекта',
  imageEnabled: 'oops',
  imageStyleMode: 'bad-style',
  imageSelectionMode: 'bad-mode',
});

assert.deepStrictEqual(fallback.imageOptions, {
  enabled: false,
  styleMode: 'editorial_realistic',
  selectionMode: 'all_content',
});

console.log('test-server-image-options: ok');
