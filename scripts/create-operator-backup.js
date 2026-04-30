#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const crypto = require('crypto');

function parseArgs(argv = process.argv.slice(2)) {
  const opts = {
    dryRun: false,
    includeArtifacts: false,
    includeUploads: false,
    includeEnv: false,
    outputDir: path.join(process.cwd(), 'backups'),
    stdout: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--include-artifacts') opts.includeArtifacts = true;
    else if (arg === '--include-uploads') opts.includeUploads = true;
    else if (arg === '--include-env') opts.includeEnv = true;
    else if (arg === '--stdout') opts.stdout = true;
    else if (arg === '--output-dir') {
      const next = argv[i + 1];
      if (!next) throw new Error('--output-dir requires a path');
      opts.outputDir = path.resolve(process.cwd(), next);
      i += 1;
    } else if (arg.startsWith('--output-dir=')) {
      opts.outputDir = path.resolve(process.cwd(), arg.slice('--output-dir='.length));
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return opts;
}

function isSensitiveEnvFile(relPath) {
  const normalized = relPath.replace(/\\/g, '/');
  return /^\.env($|\.(?!example$).+)/.test(normalized);
}

function shouldIncludePath(relPath, opts = {}) {
  const normalized = relPath.replace(/\\/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  const base = parts[parts.length - 1] || normalized;

  if (!normalized || normalized === '.') return true;
  if (parts.includes('node_modules')) return false;
  if (parts.includes('.git')) return false;
  if (parts.includes('backups')) return false;
  if (parts.includes('.venv') || parts.includes('.venv-image-service') || parts.includes('.venv-rag')) return false;
  if (parts.includes('__pycache__') || parts.includes('.pytest_cache')) return false;
  if (parts[0] === 'outputs' && !opts.includeArtifacts) return false;
  if (parts[0] === 'image_service_output' && !opts.includeArtifacts) return false;
  if (parts[0] === 'uploads' && !opts.includeUploads) return false;
  if (isSensitiveEnvFile(normalized) && !opts.includeEnv) return false;
  if (base.endsWith('.pyc') || base.endsWith('.pyo')) return false;
  if (base.endsWith('.log')) return false;
  if (base.endsWith('.rej') || base.endsWith('.orig')) return false;
  return true;
}

function sha256File(absPath) {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(absPath);
  hash.update(data);
  return hash.digest('hex');
}

function walkProject(rootDir, opts = {}) {
  const files = [];
  function visit(absPath) {
    const rel = path.relative(rootDir, absPath) || '.';
    if (!shouldIncludePath(rel, opts)) return;
    const stat = fs.lstatSync(absPath);
    if (stat.isSymbolicLink()) return;
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(absPath).sort()) {
        visit(path.join(absPath, entry));
      }
      return;
    }
    if (stat.isFile()) {
      files.push({ relPath: rel, sizeBytes: stat.size, mtimeMs: stat.mtimeMs, sha256: sha256File(absPath) });
    }
  }
  visit(rootDir);
  return files;
}

function safeEnvState(names) {
  return Object.fromEntries(names.map((name) => [name, process.env[name] ? '(set)' : '(empty)']));
}

function gitInfo(rootDir) {
  const result = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (result.status !== 0) return { available: false, commit: null };
  return { available: true, commit: result.stdout.trim() || null };
}

function buildManifest(rootDir, opts, files) {
  const warnings = [];
  if (!opts.includeArtifacts) warnings.push('outputs/ and image_service_output/ are excluded; use --include-artifacts when you need generated artifacts in the backup.');
  if (!opts.includeUploads) warnings.push('uploads/ is excluded; use --include-uploads when uploaded source files must be preserved.');
  if (opts.includeEnv) warnings.push('Sensitive .env files are included because --include-env was used. Store this archive in a restricted location.');

  const totalBytes = files.reduce((sum, item) => sum + item.sizeBytes, 0);
  return {
    kind: 'gigachort-operator-backup',
    schemaVersion: 2,
    createdAt: new Date().toISOString(),
    projectRoot: rootDir,
    runtime: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      cwd: process.cwd(),
    },
    git: gitInfo(rootDir),
    options: {
      includeArtifacts: Boolean(opts.includeArtifacts),
      includeUploads: Boolean(opts.includeUploads),
      includeEnv: Boolean(opts.includeEnv),
    },
    secretState: safeEnvState([
      'MULTI_USER_SESSION_SECRET',
      'ADMIN_API_TOKEN',
      'GIGACHAT_API_KEY',
      'LLM_API_KEY',
    ]),
    fileSummary: {
      count: files.length,
      totalBytes,
      sample: files.slice(0, 25).map((item) => item.relPath),
    },
    fileInventory: files.map((item) => ({
      path: item.relPath,
      sizeBytes: item.sizeBytes,
      sha256: item.sha256 || null,
    })),
    restore: {
      requiredNode: '20.x',
      requiredPython: '3.10.x',
      checklist: [
        'Extract archive into a clean project directory.',
        'Restore secrets manually from the operator vault; they are excluded unless --include-env was used.',
        'Run nvm use 20 and source .venv/bin/activate.',
        'Run npm ci, npm run check:runtime, npm run check:secrets:strict, npm run test:smoke.',
        'Run npm run backup:verify -- <archive-path> before and after transfer.',
        'Run npm run diagnostics and keep the generated JSON with the restore record.',
      ],
    },
    warnings,
  };
}

function copyFiles(rootDir, stagingProjectDir, files) {
  fs.mkdirSync(stagingProjectDir, { recursive: true });
  for (const file of files) {
    const src = path.join(rootDir, file.relPath);
    const dest = path.join(stagingProjectDir, file.relPath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function writeRestoreChecklist(stagingDir, manifest) {
  const lines = [
    '# GigaChort operator backup restore checklist',
    '',
    `Created: ${manifest.createdAt}`,
    `Files: ${manifest.fileSummary.count}`,
    '',
    '## Steps',
    '',
    ...manifest.restore.checklist.map((item, index) => `${index + 1}. ${item}`),
    '',
    '## Warnings',
    '',
    ...(manifest.warnings.length ? manifest.warnings.map((item) => `- ${item}`) : ['- No warnings.']),
    '',
  ];
  fs.writeFileSync(path.join(stagingDir, 'RESTORE_CHECKLIST.md'), lines.join('\n'), 'utf8');
}

function createBackup(rootDir, opts) {
  const files = walkProject(rootDir, opts);
  const manifest = buildManifest(rootDir, opts, files);
  const timestamp = manifest.createdAt.replace(/[:.]/g, '-');
  const archiveName = `gigachort-backup-${timestamp}.tar.gz`;
  const archivePath = path.join(opts.outputDir, archiveName);

  if (opts.dryRun) {
    return { dryRun: true, archivePath, manifest };
  }

  fs.mkdirSync(opts.outputDir, { recursive: true });
  const stagingRoot = fs.mkdtempSync(path.join(opts.outputDir, '_staging-'));
  try {
    const stagingProjectDir = path.join(stagingRoot, 'project');
    copyFiles(rootDir, stagingProjectDir, files);
    fs.writeFileSync(path.join(stagingRoot, 'MANIFEST.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    writeRestoreChecklist(stagingRoot, manifest);

    const tar = spawnSync('tar', ['-czf', archivePath, '-C', stagingRoot, '.'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (tar.status !== 0) {
      throw new Error(`tar failed: ${tar.stderr || tar.stdout || `exit ${tar.status}`}`);
    }
    return { dryRun: false, archivePath, manifest };
  } finally {
    fs.rmSync(stagingRoot, { recursive: true, force: true });
  }
}

function main() {
  try {
    const opts = parseArgs();
    const result = createBackup(process.cwd(), opts);
    if (opts.stdout) {
      process.stdout.write(`${JSON.stringify(result.manifest, null, 2)}\n`);
      return;
    }
    if (result.dryRun) {
      console.log(`operator-backup: dry-run ok -> ${result.archivePath}`);
    } else {
      console.log(`operator-backup: ok -> ${result.archivePath}`);
    }
    if (result.manifest.warnings.length) {
      console.log(`operator-backup: ${result.manifest.warnings.length} warning(s)`);
      for (const warning of result.manifest.warnings) console.log(`warning: ${warning}`);
    }
  } catch (error) {
    console.error(`operator-backup: failed: ${error.message}`);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main();
} else {
  module.exports = {
    parseArgs,
    isSensitiveEnvFile,
    sha256File,
    shouldIncludePath,
    walkProject,
    buildManifest,
    createBackup,
  };
}
