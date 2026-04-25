const crypto = require('node:crypto');
const fsp = require('node:fs/promises');
const path = require('node:path');

const DEFAULT_FORMAT = 'png';

function normalizeFormat(value = DEFAULT_FORMAT) {
  const candidate = String(value || DEFAULT_FORMAT).trim().toLowerCase();
  return candidate === 'jpeg' || candidate === 'jpg' ? 'jpg' : 'png';
}

function safeObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function buildImageCacheKey(input = {}) {
  const payload = {
    provider: String(input.provider || 'kandinsky').trim().toLowerCase(),
    prompt: String(input.prompt || '').trim(),
    negativePrompt: String(input.negativePrompt || '').trim(),
    styleMode: String(input.styleMode || 'editorial_realistic').trim().toLowerCase(),
    layoutMode: String(input.layoutMode || 'right_panel').trim().toLowerCase(),
    sizingMode: String(input.sizingMode || 'cover').trim().toLowerCase(),
    width: Number(input.width || 0),
    height: Number(input.height || 0),
    format: normalizeFormat(input.format),
  };
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function resolveCachePaths(cacheDir, key, format = DEFAULT_FORMAT) {
  const normalizedFormat = normalizeFormat(format);
  const normalizedKey = String(key || '').trim();
  if (!String(cacheDir || '').trim()) throw new Error('cacheDir is required');
  if (!normalizedKey) throw new Error('cache key is required');
  const bucket = normalizedKey.slice(0, 2) || '00';
  const dir = path.join(cacheDir, bucket, normalizedKey);
  return {
    dir,
    imagePath: path.join(dir, `image.${normalizedFormat}`),
    metaPath: path.join(dir, 'meta.json'),
  };
}

async function ensureImageCacheDir(cacheDir) {
  if (!String(cacheDir || '').trim()) throw new Error('cacheDir is required');
  await fsp.mkdir(cacheDir, { recursive: true });
  return cacheDir;
}

async function readJsonFile(filePath) {
  try {
    const raw = await fsp.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function findCachedImage(cacheDir, key, format = DEFAULT_FORMAT) {
  const paths = resolveCachePaths(cacheDir, key, format);
  try {
    await fsp.access(paths.imagePath);
  } catch {
    return null;
  }
  const meta = await readJsonFile(paths.metaPath);
  return {
    cacheKey: key,
    imagePath: paths.imagePath,
    meta,
  };
}

async function saveCachedImage(cacheDir, key, sourcePath, format = DEFAULT_FORMAT, meta = {}) {
  if (!String(sourcePath || '').trim()) throw new Error('sourcePath is required');
  const paths = resolveCachePaths(cacheDir, key, format);
  await fsp.mkdir(paths.dir, { recursive: true });
  await fsp.copyFile(sourcePath, paths.imagePath);
  await fsp.writeFile(paths.metaPath, JSON.stringify(safeObject(meta), null, 2), 'utf8');
  return {
    cacheKey: key,
    imagePath: paths.imagePath,
    metaPath: paths.metaPath,
  };
}

module.exports = {
  normalizeFormat,
  buildImageCacheKey,
  resolveCachePaths,
  ensureImageCacheDir,
  findCachedImage,
  saveCachedImage,
};
