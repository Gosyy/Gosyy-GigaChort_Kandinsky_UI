import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { CONFIG } = require('../config');

async function cleanupDir(rootDir, maxAgeMs, { skipRunningJobs = false } = {}) {
  let removed = [];
  let entries = [];
  try {
    entries = await fs.readdir(rootDir);
  } catch {
    return removed;
  }

  for (const entry of entries) {
    const fullPath = path.join(rootDir, entry);
    let stat;
    try {
      stat = await fs.stat(fullPath);
    } catch {
      continue;
    }
    const jobPath = path.join(fullPath, 'job.json');
    if (skipRunningJobs) {
      try {
        const job = JSON.parse(await fs.readFile(jobPath, 'utf8'));
        if (job?.status === 'running' || job?.status === 'queued') continue;
      } catch {
        // ignore invalid/missing job state
      }
    }
    if (Date.now() - stat.mtimeMs > maxAgeMs) {
      await fs.rm(fullPath, { recursive: true, force: true });
      removed.push(fullPath);
    }
  }
  return removed;
}

const uploadMaxAge = CONFIG.retention.uploadsHours * 60 * 60 * 1000;
const outputMaxAge = CONFIG.retention.outputsHours * 60 * 60 * 1000;

const removedUploads = await cleanupDir(CONFIG.uploadsDir, uploadMaxAge);
const removedOutputs = await cleanupDir(CONFIG.outputsDir, outputMaxAge, { skipRunningJobs: true });

console.log(JSON.stringify({
  ok: true,
  removedUploads: removedUploads.length,
  removedOutputs: removedOutputs.length,
}, null, 2));
