const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const {
  ensureImageBoxPixels,
  normalizeImageForSlide,
  DEFAULT_DPI,
} = require('../image-postprocess');

async function makeFixture(filePath, { width, height, color }) {
  await sharp({
    create: {
      width,
      height,
      channels: 3,
      background: color,
    },
  }).png().toFile(filePath);
}

async function run() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gigaglavk-image-postprocess-'));
  const src = path.join(tmpDir, 'src.png');
  const coverOut = path.join(tmpDir, 'cover.png');
  const containOut = path.join(tmpDir, 'contain.png');
  const fillOut = path.join(tmpDir, 'fill.jpeg');

  await makeFixture(src, { width: 1200, height: 600, color: '#ff0000' });

  const metrics = ensureImageBoxPixels({ w: 2.5, h: 1.5 }, { dpi: 100 });
  assert.strictEqual(metrics.pxWidth, 250);
  assert.strictEqual(metrics.pxHeight, 150);
  assert.strictEqual(metrics.dpi, 100);

  const cover = await normalizeImageForSlide({
    rawImagePath: src,
    outPath: coverOut,
    imageBox: { pxWidth: 320, pxHeight: 180 },
    sizingMode: 'cover',
  });
  assert.strictEqual(cover.width, 320);
  assert.strictEqual(cover.height, 180);
  assert.strictEqual(cover.sizingMode, 'cover');

  const contain = await normalizeImageForSlide({
    rawImagePath: src,
    outPath: containOut,
    imageBox: { pxWidth: 300, pxHeight: 300 },
    sizingMode: 'contain',
  });
  assert.strictEqual(contain.width, 300);
  assert.strictEqual(contain.height, 300);
  assert.strictEqual(contain.sizingMode, 'contain');

  const fill = await normalizeImageForSlide({
    rawImagePath: src,
    outPath: fillOut,
    imageBox: { pxWidth: 200, pxHeight: 200 },
    sizingMode: 'fill',
    format: 'jpeg',
  });
  assert.strictEqual(fill.width, 200);
  assert.strictEqual(fill.height, 200);
  assert.strictEqual(fill.format, 'jpeg');

  const realFixture = '/mnt/data/step6_work/outputs/image-service-integration/job-int-1/slide-01.png';
  if (fs.existsSync(realFixture)) {
    const realOut = path.join(tmpDir, 'real-out.png');
    const normalizedReal = await normalizeImageForSlide({
      rawImagePath: realFixture,
      outPath: realOut,
      imageBox: ensureImageBoxPixels({ w: 3.0, h: 2.0 }, { dpi: DEFAULT_DPI }),
      sizingMode: 'cover',
    });
    assert.ok(fs.existsSync(normalizedReal.outputPath));
    assert.strictEqual(normalizedReal.width, 384);
    assert.strictEqual(normalizedReal.height, 256);
  }

  console.log('test-image-postprocess: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
