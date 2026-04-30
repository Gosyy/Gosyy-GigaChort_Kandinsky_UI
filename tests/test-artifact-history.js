const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { JobManager } = require('../job-manager');

async function writeJob(root, requestId, job, pptx = true) {
  const dir = path.join(root, 'outputs', requestId);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'job.json'), JSON.stringify({ requestId, ...job }, null, 2), 'utf8');
  if (pptx) await fs.writeFile(path.join(dir, 'presentation.pptx'), `pptx:${requestId}`);
}

(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'gigaglavk-history-'));
  const outputsDir = path.join(root, 'outputs');
  const uploadsDir = path.join(root, 'uploads');
  const manager = new JobManager({
    outputsDir,
    uploadsDir,
    workerScript: path.join(root, 'noop-worker.js'),
    workerConcurrency: 1,
    workerTimeoutMs: 10000,
    multiUser: {},
  });

  await writeJob(root, 'owned-old', {
    userId: 'user_a',
    status: 'completed',
    ok: true,
    topic: 'Старый доклад',
    totalSlides: 5,
    createdAt: '2026-04-29T10:00:00.000Z',
    updatedAt: '2026-04-29T10:10:00.000Z',
    report: { issues: ['minor'], slideValidation: [] },
  });
  await writeJob(root, 'owned-new', {
    userId: 'user_a',
    status: 'completed',
    ok: true,
    topic: 'Новый доклад',
    totalSlides: 9,
    createdAt: '2026-04-30T10:00:00.000Z',
    updatedAt: '2026-04-30T10:20:00.000Z',
    report: { issues: [], slideValidation: [{ issues: ['needs repair'] }] },
  });
  await writeJob(root, 'owned-failed', {
    userId: 'user_a',
    status: 'failed',
    ok: false,
    topic: 'Ошибка',
    createdAt: '2026-04-30T09:00:00.000Z',
    updatedAt: '2026-04-30T09:02:00.000Z',
  }, false);
  await writeJob(root, 'foreign', {
    userId: 'user_b',
    status: 'completed',
    ok: true,
    topic: 'Чужой доклад',
    createdAt: '2026-04-30T11:00:00.000Z',
    updatedAt: '2026-04-30T11:10:00.000Z',
  });

  await manager.init();
  const items = await manager.listArtifactHistory({ userId: 'user_a' }, { limit: 10, requireOwnership: true });
  assert.equal(items.length, 3);
  assert.deepEqual(items.map((item) => item.requestId), ['owned-new', 'owned-failed', 'owned-old']);
  assert.equal(items[0].topic, 'Новый доклад');
  assert.equal(items[0].hasDownload, true);
  assert.equal(items[0].downloadUrl, '/api/download/owned-new');
  assert.equal(items[0].report.slideIssueCount, 1);
  assert.equal(items[1].hasDownload, false);
  assert.equal(items[1].downloadUrl, null);
  assert.equal(items[2].report.issueCount, 1);
  assert.ok(!Object.prototype.hasOwnProperty.call(items[0], 'outputPath'));
  assert.ok(!Object.prototype.hasOwnProperty.call(items[0], 'jsonPath'));
  assert.ok(!items.some((item) => item.requestId === 'foreign'));

  const limited = await manager.listArtifactHistory({ userId: 'user_a' }, { limit: 1, requireOwnership: true });
  assert.equal(limited.length, 1);
  assert.equal(limited[0].requestId, 'owned-new');

  const allItems = await manager.listArtifactHistory({}, { limit: 10, requireOwnership: false });
  assert.ok(allItems.some((item) => item.requestId === 'foreign'));

  console.log('test-artifact-history: ok');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
