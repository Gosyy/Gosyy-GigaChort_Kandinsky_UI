const assert = require('node:assert');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const {
  normalizeFormat,
  buildImageCacheKey,
  resolveCachePaths,
  ensureImageCacheDir,
  findCachedImage,
  saveCachedImage,
} = require('../image-cache');

async function main() {
  assert.equal(normalizeFormat('png'), 'png');
  assert.equal(normalizeFormat('jpeg'), 'jpg');
  assert.equal(normalizeFormat('jpg'), 'jpg');

  const keyA = buildImageCacheKey({
    provider: 'kandinsky',
    prompt: 'a prompt',
    negativePrompt: 'none',
    styleMode: 'editorial_realistic',
    layoutMode: 'right_panel',
    sizingMode: 'cover',
    width: 1280,
    height: 768,
    format: 'png',
  });
  const keyB = buildImageCacheKey({
    provider: 'kandinsky',
    prompt: 'a prompt',
    negativePrompt: 'none',
    styleMode: 'editorial_realistic',
    layoutMode: 'right_panel',
    sizingMode: 'cover',
    width: 1280,
    height: 768,
    format: 'png',
  });
  const keyC = buildImageCacheKey({
    provider: 'kandinsky',
    prompt: 'another prompt',
    negativePrompt: 'none',
    styleMode: 'editorial_realistic',
    layoutMode: 'right_panel',
    sizingMode: 'cover',
    width: 1280,
    height: 768,
    format: 'png',
  });
  assert.equal(keyA, keyB);
  assert.notEqual(keyA, keyC);

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gigaglavk-image-cache-'));
  const cacheDir = path.join(tmpDir, 'cache');
  await ensureImageCacheDir(cacheDir);
  assert.ok(fs.existsSync(cacheDir));

  const sourcePath = path.join(tmpDir, 'source.png');
  await fsp.writeFile(sourcePath, 'image-data', 'utf8');

  const resolved = resolveCachePaths(cacheDir, keyA, 'png');
  assert.ok(resolved.imagePath.endsWith(path.join(keyA.slice(0, 2), keyA, 'image.png')));

  const miss = await findCachedImage(cacheDir, keyA, 'png');
  assert.equal(miss, null);

  await saveCachedImage(cacheDir, keyA, sourcePath, 'png', { width: 1280, height: 768, cacheVersion: 1 });
  const hit = await findCachedImage(cacheDir, keyA, 'png');
  assert.ok(hit);
  assert.equal(hit.cacheKey, keyA);
  assert.ok(fs.existsSync(hit.imagePath));
  assert.equal(hit.meta.width, 1280);
  assert.equal(hit.meta.height, 768);

  console.log('test-image-cache: ok');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
