'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const backup = require('../scripts/create-operator-backup.js');
const verify = require('../scripts/verify-operator-backup.js');

function writeFile(root, rel, content = 'x') {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

function testBackupManifestContainsChecksums() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ggc-backup-hashes-'));
  try {
    writeFile(root, 'package.json', '{"name":"fixture"}\n');
    writeFile(root, 'server.js', 'console.log("ok");\n');
    const files = backup.walkProject(root, {});
    assert.ok(files.length >= 2);
    assert.ok(files.every((item) => /^[a-f0-9]{64}$/.test(item.sha256)));
    const manifest = backup.buildManifest(root, {}, files);
    assert.equal(manifest.schemaVersion, 2);
    assert.equal(Array.isArray(manifest.fileInventory), true);
    assert.ok(manifest.fileInventory.find((item) => item.path === 'package.json' && /^[a-f0-9]{64}$/.test(item.sha256)));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function testVerifyRealArchive() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ggc-backup-verify-'));
  try {
    writeFile(root, 'package.json', '{}\n');
    writeFile(root, 'README.md', '# fixture\n');
    writeFile(root, 'outputs/generated.pptx', 'artifact');
    const result = backup.createBackup(root, {
      dryRun: false,
      includeArtifacts: false,
      includeUploads: false,
      includeEnv: false,
      outputDir: path.join(root, 'backups'),
    });
    assert.equal(fs.existsSync(result.archivePath), true);
    const verified = verify.verifyArchive(result.archivePath);
    assert.equal(verified.ok, true);
    assert.equal(verified.checkedFiles, result.manifest.fileSummary.count);
    assert.equal(verified.manifest.schemaVersion, 2);
    assert.equal(verified.warnings.length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function testVerifyCli() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ggc-backup-verify-cli-'));
  try {
    writeFile(root, 'package.json', '{}\n');
    const result = backup.createBackup(root, {
      dryRun: false,
      includeArtifacts: false,
      includeUploads: false,
      includeEnv: false,
      outputDir: path.join(root, 'backups'),
    });
    const scriptPath = path.join(__dirname, '..', 'scripts', 'verify-operator-backup.js');
    const cli = spawnSync(process.execPath, [scriptPath, result.archivePath], {
      cwd: root,
      encoding: 'utf8',
    });
    assert.equal(cli.status, 0, cli.stderr || cli.stdout);
    assert.match(cli.stdout, /operator-backup-verify: ok/);
    assert.match(cli.stdout, /checked \d+ file/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

testBackupManifestContainsChecksums();
testVerifyRealArchive();
testVerifyCli();

console.log('test-operator-backup-verify: ok');
