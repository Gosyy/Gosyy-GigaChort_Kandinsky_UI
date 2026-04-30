const fs = require('node:fs/promises');
const path = require('node:path');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function slotPath(dir, index) {
  return path.join(dir, `slot-${index}.lock.json`);
}

async function readJson(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function removeIfStale(filePath, staleMs) {
  try {
    const stat = await fs.stat(filePath);
    if ((Date.now() - stat.mtimeMs) > staleMs) {
      await fs.rm(filePath, { force: true });
      return true;
    }
  } catch {}
  return false;
}

async function acquireImageSlot(options = {}) {
  const dir = String(options.dir || '').trim();
  if (!dir) throw new Error('Semaphore dir is required');
  const maxConcurrency = Math.max(1, Number(options.maxConcurrency || 1));
  const waitMs = Math.max(100, Number(options.waitMs || 60000));
  const staleMs = Math.max(1000, Number(options.staleMs || 30 * 60 * 1000));
  const pollMs = Math.max(10, Number(options.pollMs || 50));
  const holder = options.holder || {};
  const startedAt = Date.now();

  await fs.mkdir(dir, { recursive: true });

  while ((Date.now() - startedAt) < waitMs) {
    for (let index = 0; index < maxConcurrency; index += 1) {
      const target = slotPath(dir, index);
      try {
        const payload = {
          acquiredAt: new Date().toISOString(),
          pid: process.pid,
          holder,
        };
        await fs.writeFile(target, JSON.stringify(payload, null, 2), { flag: 'wx' });
        return {
          slotIndex: index,
          slotPath: target,
          holder,
          acquiredAt: payload.acquiredAt,
        };
      } catch (error) {
        if (error && error.code === 'EEXIST') {
          await removeIfStale(target, staleMs);
          continue;
        }
        throw error;
      }
    }
    await sleep(pollMs);
  }

  throw new Error(`image_global_semaphore_timeout after ${waitMs}ms`);
}

async function releaseImageSlot(slot) {
  if (!slot?.slotPath) return false;
  try {
    await fs.rm(slot.slotPath, { force: true });
    return true;
  } catch {
    return false;
  }
}

async function withGlobalImageSlot(options = {}, fn) {
  const slot = await acquireImageSlot(options);
  try {
    return await fn(slot);
  } finally {
    await releaseImageSlot(slot);
  }
}

async function listImageSlots(dir) {
  try {
    const names = await fs.readdir(dir);
    const items = [];
    for (const name of names) {
      if (!name.startsWith('slot-')) continue;
      const target = path.join(dir, name);
      const payload = await readJson(target);
      items.push({ path: target, payload });
    }
    return items;
  } catch {
    return [];
  }
}

module.exports = {
  acquireImageSlot,
  releaseImageSlot,
  withGlobalImageSlot,
  listImageSlots,
};
