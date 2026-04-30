const assert = require('node:assert');
const {
  IMAGE_LAYOUTS,
  CONTENT_FRAME_WITH_IMAGE,
  isKnownImageLayoutMode,
  resolveImageLayoutMode,
  resolveImageLayoutForSlide,
  resolveContentFrameForSlide,
  chooseImageLayoutMode,
  FRAME,
  calculateImageTargetPixels,
} = require('../presentation-layout');

assert.strictEqual(isKnownImageLayoutMode('right_panel'), true);
assert.strictEqual(isKnownImageLayoutMode('left_panel'), true);
assert.strictEqual(isKnownImageLayoutMode('hero_background'), true);
assert.strictEqual(isKnownImageLayoutMode('bad_mode'), false);

const rightLayout = resolveImageLayoutForSlide({ imageSpec: { layoutMode: 'right_panel' } });
assert.strictEqual(rightLayout.mode, 'right_panel');
assert.strictEqual(rightLayout.sizingMode, 'contain');
assert.ok(rightLayout.x > FRAME.title.x);

const leftLayout = resolveImageLayoutForSlide({ imageResult: { layoutMode: 'left_panel' } });
assert.strictEqual(leftLayout.mode, 'left_panel');
assert.strictEqual(leftLayout.align, 'left');

const heroMode = resolveImageLayoutMode({ layoutMode: 'hero_background' }, 'right_panel');
assert.strictEqual(heroMode, 'hero_background');

const fallbackMode = resolveImageLayoutMode({}, 'bad_mode');
assert.strictEqual(fallbackMode, 'right_panel');
assert.strictEqual(chooseImageLayoutMode({}, 0, 0), 'right_panel');
assert.strictEqual(chooseImageLayoutMode({}, 1, 1), 'left_panel');
assert.strictEqual(chooseImageLayoutMode({ layoutMode: 'right_panel' }, 1, 1), 'right_panel');

const frameRight = resolveContentFrameForSlide({ imageSpec: { layoutMode: 'right_panel' } });
assert.strictEqual(frameRight.title.w < FRAME.title.w, true);
assert.strictEqual(frameRight.bullets.w < FRAME.bullets.w, true);

const frameLeft = resolveContentFrameForSlide({ imageSpec: { layoutMode: 'left_panel' } });
assert.strictEqual(frameLeft.title.x > FRAME.title.x, true);
assert.strictEqual(frameLeft.bullets.x > FRAME.bullets.x, true);

const frameHero = resolveContentFrameForSlide({ imageSpec: { layoutMode: 'hero_background' } });
assert.strictEqual(frameHero.title.w > frameRight.title.w, true);
assert.strictEqual(frameHero.bullets.w > frameRight.bullets.w, true);

assert.deepStrictEqual(Object.keys(IMAGE_LAYOUTS), ['right_panel', 'left_panel', 'hero_background']);
assert.deepStrictEqual(Object.keys(CONTENT_FRAME_WITH_IMAGE), ['right_panel', 'left_panel', 'hero_background']);

const rightPixels = calculateImageTargetPixels(IMAGE_LAYOUTS.right_panel);
assert.strictEqual(rightPixels.widthPx, 856);
assert.strictEqual(rightPixels.heightPx, 1352);
assert.ok(Math.abs(rightPixels.aspectRatio - (IMAGE_LAYOUTS.right_panel.w / IMAGE_LAYOUTS.right_panel.h)) < 0.0001);

const heroPixels = calculateImageTargetPixels(IMAGE_LAYOUTS.hero_background);
assert.strictEqual(heroPixels.widthPx, 2048);
assert.strictEqual(heroPixels.heightPx, 1152);
assert.ok(Math.abs(heroPixels.aspectRatio - (16 / 9)) < 0.001);

console.log('test-image-layouts: ok');
