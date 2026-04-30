#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const crypto = require('crypto');

function parseArgs(argv = process.argv.slice(2)) {
  const opts = { archivePath: null, extractDir: null, keep: false, stdout: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--keep') opts.keep = true;
    else if (arg === '--stdout') opts.stdout = true;
    else if (arg === '--extract-dir') {
      const next = argv[i + 1];
      if (!next) throw new Error('--extract-dir requires a path');
      opts.extractDir = path.resolve(process.cwd(), next);
      i += 1;
    } else if (arg.startsWith('--extract-dir=')) {
      opts.extractDir = path.resolve(process.cwd(), arg.slice('--extract-dir='.length));
    } else if (!opts.archivePath) {
      opts.archivePath = path.resolve(process.cwd(), arg);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  if (!opts.archivePath) throw new Error('Usage: npm run backup:verify -- <archive.tar.gz> [--keep] [--extract-dir DIR]');
  return opts;
}

function sha256File(absPath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(absPath));
  return hash.digest('hex');
}

function extractArchive(archivePath, extractDir) {
  fs.mkdirSync(extractDir, { recursive: true });
  const tar = spawnSync('tar', ['-xzf', archivePath, '-C', extractDir], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (tar.status !== 0) throw new Error(`tar extract failed: ${tar.stderr || tar.stdout || `exit ${tar.status}`}`);
}

function readManifest(extractDir) {
  const manifestPath = path.join(extractDir, 'MANIFEST.json');
  if (!fs.existsSync(manifestPath)) throw new Error('MANIFEST.json is missing from backup archive');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.kind !== 'gigachort-operator-backup') throw new Error(`Unexpected backup kind: ${manifest.kind || '(missing)'}`);
  if (!manifest.schemaVersion || manifest.schemaVersion < 1) throw new Error(`Unsupported backup schemaVersion: ${manifest.schemaVersion || '(missing)'}`);
  return manifest;
}

function assertNoUnsafeSecrets(projectDir, manifest, warnings) {
  const includeEnv = Boolean(manifest.options && manifest.options.includeEnv);
  const secretCandidates = ['.env', '.env.local', '.env.production'];
  for (const rel of secretCandidates) {
    if (fs.existsSync(path.join(projectDir, rel)) && !includeEnv) throw new Error(`${rel} exists in backup but manifest.options.includeEnv is false`);
  }
  if (includeEnv) warnings.push('Archive includes .env-style secret files; keep it in a restricted operator vault.');
}

function verifyInventory(projectDir, manifest) {
  const warnings = [];
  const inventory = Array.isArray(manifest.fileInventory) ? manifest.fileInventory : null;
  if (!inventory) {
    warnings.push('Manifest has no fileInventory; only archive structure was verified. Create a fresh backup to enable checksum verification.');
    return { checkedFiles: 0, warnings };
  }
  let checkedFiles = 0;
  for (const item of inventory) {
    if (!item || !item.path) throw new Error('Invalid fileInventory entry without path');
    const abs = path.join(projectDir, item.path);
    if (!abs.startsWith(projectDir + path.sep)) throw new Error(`Unsafe inventory path: ${item.path}`);
    if (!fs.existsSync(abs)) throw new Error(`Inventory file is missing from archive: ${item.path}`);
    const stat = fs.statSync(abs);
    if (!stat.isFile()) throw new Error(`Inventory path is not a file: ${item.path}`);
    if (typeof item.sizeBytes === 'number' && stat.size !== item.sizeBytes) throw new Error(`Size mismatch for ${item.path}: expected ${item.sizeBytes}, got ${stat.size}`);
    if (item.sha256) {
      const actual = sha256File(abs);
      if (actual !== item.sha256) throw new Error(`SHA256 mismatch for ${item.path}`);
    }
    checkedFiles += 1;
  }
  return { checkedFiles, warnings };
}

function verifyArchive(archivePath, opts = {}) {
  if (!fs.existsSync(archivePath)) throw new Error(`Archive does not exist: ${archivePath}`);
  const extractDir = opts.extractDir || fs.mkdtempSync(path.join(os.tmpdir(), 'ggc-backup-verify-'));
  const ownsExtractDir = !opts.extractDir;
  try {
    extractArchive(archivePath, extractDir);
    const manifest = readManifest(extractDir);
    const projectDir = path.join(extractDir, 'project');
    const checklistPath = path.join(extractDir, 'RESTORE_CHECKLIST.md');
    if (!fs.existsSync(projectDir) || !fs.statSync(projectDir).isDirectory()) throw new Error('project/ directory is missing from backup archive');
    if (!fs.existsSync(checklistPath)) throw new Error('RESTORE_CHECKLIST.md is missing from backup archive');
    const warnings = [];
    assertNoUnsafeSecrets(projectDir, manifest, warnings);
    const inventoryResult = verifyInventory(projectDir, manifest);
    warnings.push(...inventoryResult.warnings);
    return {
      ok: true,
      archivePath,
      extractDir,
      manifest: {
        kind: manifest.kind,
        schemaVersion: manifest.schemaVersion,
        createdAt: manifest.createdAt,
        options: manifest.options || {},
        fileCount: manifest.fileSummary ? manifest.fileSummary.count : null,
      },
      checkedFiles: inventoryResult.checkedFiles,
      warnings,
    };
  } finally {
    if (ownsExtractDir && !opts.keep) fs.rmSync(extractDir, { recursive: true, force: true });
  }
}

function main() {
  try {
    const opts = parseArgs();
    const result = verifyArchive(opts.archivePath, { extractDir: opts.extractDir, keep: opts.keep });
    if (opts.stdout) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      return;
    }
    console.log(`operator-backup-verify: ok -> ${result.archivePath}`);
    console.log(`operator-backup-verify: checked ${result.checkedFiles} file(s)`);
    if (result.warnings.length) {
      console.log(`operator-backup-verify: ${result.warnings.length} warning(s)`);
      for (const warning of result.warnings) console.log(`warning: ${warning}`);
    }
  } catch (error) {
    console.error(`operator-backup-verify: failed: ${error.message}`);
    process.exitCode = 1;
  }
}

if (require.main === module) main();
else module.exports = { parseArgs, sha256File, extractArchive, readManifest, verifyInventory, verifyArchive };
