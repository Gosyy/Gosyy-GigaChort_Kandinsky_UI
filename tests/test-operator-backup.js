'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const backup = require('../scripts/create-operator-backup.js');

function writeFile(root, rel, content = 'x') {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

function testPathPolicy() {
  assert.equal(backup.shouldIncludePath('package.json', {}), true);
  assert.equal(backup.shouldIncludePath('node_modules/pkg/index.js', {}), false);
  assert.equal(backup.shouldIncludePath('.git/config', {}), false);
  assert.equal(backup.shouldIncludePath('.venv/bin/python', {}), false);
  assert.equal(backup.shouldIncludePath('backups/old.tar.gz', {}), false);
  assert.equal(backup.shouldIncludePath('outputs/result.pptx', {}), false);
  assert.equal(backup.shouldIncludePath('outputs/result.pptx', { includeArtifacts: true }), true);
  assert.equal(backup.shouldIncludePath('uploads/source.docx', {}), false);
  assert.equal(backup.shouldIncludePath('uploads/source.docx', { includeUploads: true }), true);
  assert.equal(backup.shouldIncludePath('.env', {}), false);
  assert.equal(backup.shouldIncludePath('.env.local', {}), false);
  assert.equal(backup.shouldIncludePath('.env.example', {}), true);
  assert.equal(backup.shouldIncludePath('.env', { includeEnv: true }), true);
}

function testManifestMasksSecrets() {
  const oldSecret = process.env.MULTI_USER_SESSION_SECRET;
  process.env.MULTI_USER_SESSION_SECRET = 'super-secret-value';
  const manifest = backup.buildManifest('/tmp/project', {}, [{ relPath: 'package.json', sizeBytes: 10 }]);
  assert.equal(manifest.secretState.MULTI_USER_SESSION_SECRET, '(set)');
  assert.equal(JSON.stringify(manifest).includes('super-secret-value'), false);
  if (oldSecret === undefined) delete process.env.MULTI_USER_SESSION_SECRET;
  else process.env.MULTI_USER_SESSION_SECRET = oldSecret;
}

function testDryRunOnFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ggc-backup-test-'));
  try {
    writeFile(root, 'package.json', '{}');
    writeFile(root, 'server.js', 'console.log("ok");');
    writeFile(root, 'outputs/generated.pptx', 'artifact');
    writeFile(root, 'uploads/source.txt', 'upload');
    writeFile(root, '.env', 'TOKEN=secret');
    writeFile(root, 'node_modules/pkg/index.js', 'module');

    const result = backup.createBackup(root, {
      dryRun: true,
      includeArtifacts: false,
      includeUploads: false,
      includeEnv: false,
      outputDir: path.join(root, 'backups'),
    });
    assert.equal(result.dryRun, true);
    assert.equal(result.manifest.fileSummary.sample.includes('package.json'), true);
    assert.equal(result.manifest.fileSummary.sample.includes('server.js'), true);
    assert.equal(JSON.stringify(result.manifest).includes('generated.pptx'), false);
    assert.equal(JSON.stringify(result.manifest).includes('source.txt'), false);
    assert.equal(JSON.stringify(result.manifest).includes('TOKEN=secret'), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function testCliDryRun() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ggc-backup-cli-'));
  try {
    writeFile(root, 'package.json', '{}');
    const scriptPath = path.join(__dirname, '..', 'scripts', 'create-operator-backup.js');
    const result = spawnSync(process.execPath, [scriptPath, '--dry-run'], {
      cwd: root,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /operator-backup: dry-run ok/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

testPathPolicy();
testManifestMasksSecrets();
testDryRunOnFixture();
testCliDryRun();

console.log('test-operator-backup: ok');
