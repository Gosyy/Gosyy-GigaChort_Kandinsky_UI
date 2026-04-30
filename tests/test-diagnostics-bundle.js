'use strict';

const assert = require('assert');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const {
  collectDiagnostics,
  writeDiagnosticsReport,
  redactEnvPresence,
  buildWarnings,
} = require('../scripts/collect-diagnostics');

async function makeTempProject() {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'ggc-diagnostics-'));
  await fsp.mkdir(path.join(root, 'public'), { recursive: true });
  await fsp.mkdir(path.join(root, 'uploads'), { recursive: true });
  await fsp.mkdir(path.join(root, 'outputs', 'job-ok'), { recursive: true });
  await fsp.mkdir(path.join(root, 'outputs', 'job-failed'), { recursive: true });
  await fsp.mkdir(path.join(root, 'assets'), { recursive: true });
  await fsp.writeFile(path.join(root, 'assets', 'star2.png'), Buffer.from('png'));
  await fsp.writeFile(path.join(root, 'package-lock.json'), '{}\n');
  await fsp.writeFile(path.join(root, 'Dockerfile'), 'FROM node:20\n');
  await fsp.writeFile(path.join(root, 'docker-compose.yml'), 'services: {}\n');
  await fsp.writeFile(path.join(root, 'docker-compose.gpu.yml'), 'services: {}\n');
  await fsp.writeFile(path.join(root, 'docker-compose.models.yml'), 'services: {}\n');
  await fsp.writeFile(path.join(root, 'docker-compose.offline.yml'), 'services: {}\n');
  await fsp.writeFile(path.join(root, 'package.json'), JSON.stringify({
    name: 'diagnostics-test',
    version: '1.0.0',
    private: true,
    engines: { node: '>=20 <21' },
    dependencies: { express: '^4.0.0' },
    scripts: { test: 'node test.js' },
  }, null, 2));
  await fsp.writeFile(path.join(root, 'outputs', 'job-ok', 'job.json'), JSON.stringify({
    requestId: 'job-ok',
    status: 'completed',
    stage: 'done',
    percent: 100,
    updatedAt: '2026-04-30T08:00:00.000Z',
    outputPath: path.join(root, 'outputs', 'job-ok', 'presentation.pptx'),
  }));
  await fsp.writeFile(path.join(root, 'outputs', 'job-failed', 'job.json'), JSON.stringify({
    requestId: 'job-failed',
    status: 'failed',
    stage: 'error',
    percent: 55,
    message: 'boom',
    updatedAt: '2026-04-30T08:01:00.000Z',
  }));
  return root;
}

(async () => {
  const root = await makeTempProject();
  const fakeConfig = {
    projectDir: root,
    publicDir: path.join(root, 'public'),
    uploadsDir: path.join(root, 'uploads'),
    outputsDir: path.join(root, 'outputs'),
    rag: { pythonBin: process.execPath },
  };
  const safeConfig = {
    port: 8081,
    debugSaveArtifacts: false,
    adminEndpoints: { enabled: true, localOnly: true, apiToken: '(empty)' },
    multiUser: { trustQueryIdentity: false, trustBodyIdentity: false, sessionSecret: '(set)' },
  };

  const envPresence = redactEnvPresence({
    MULTI_USER_SESSION_SECRET: 'super-secret-value',
    ADMIN_API_TOKEN: 'admin-secret-token',
    LLM_BASE_URL: 'http://127.0.0.1:8080',
  });
  assert.strictEqual(envPresence.MULTI_USER_SESSION_SECRET, '(set)');
  assert.strictEqual(envPresence.ADMIN_API_TOKEN, '(set)');
  assert(!JSON.stringify(envPresence).includes('super-secret-value'));
  assert(!JSON.stringify(envPresence).includes('admin-secret-token'));

  const report = await collectDiagnostics({
    config: fakeConfig,
    safeConfig,
    env: { MULTI_USER_SESSION_SECRET: 'set' },
    checkPython: false,
  });

  assert.strictEqual(report.schemaVersion, 1);
  assert.strictEqual(report.project.package.name, 'diagnostics-test');
  assert.strictEqual(report.filesystem.outputsDir.exists, true);
  assert.strictEqual(report.filesystem.outputsDir.writable, true);
  assert.strictEqual(report.jobs.totalJobDirs, 2);
  assert.strictEqual(report.jobs.statusCounts.completed, 1);
  assert.strictEqual(report.jobs.statusCounts.failed, 1);
  assert(report.warnings.some((warning) => warning.includes('failed job')));
  assert(!JSON.stringify(report).includes('super-secret-value'));

  const outPath = await writeDiagnosticsReport(report, path.join(root, 'outputs', '_diagnostics'));
  assert(fs.existsSync(outPath));
  const saved = JSON.parse(await fsp.readFile(outPath, 'utf8'));
  assert.strictEqual(saved.schemaVersion, 1);

  const warnings = buildWarnings({
    safeConfig: { adminEndpoints: { enabled: true, localOnly: false, apiToken: '(empty)' }, multiUser: { trustQueryIdentity: true } },
    filesystem: {},
    jobs: { statusCounts: {} },
    runtime: { node: 'v20.20.2' },
    envPresence: {},
  });
  assert(warnings.some((warning) => warning.includes('Admin endpoints')));
  assert(warnings.some((warning) => warning.includes('Query/body identity')));

  await fsp.rm(root, { recursive: true, force: true });
  console.log('test-diagnostics-bundle: ok');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
