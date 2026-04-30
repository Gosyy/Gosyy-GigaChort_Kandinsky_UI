const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { JobManager, redactMultiUserMetrics } = require('../job-manager');

async function makeManager(multiUser) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'gigaglavk-jm-mu-'));
  const outputsDir = path.join(root, 'outputs');
  const uploadsDir = path.join(root, 'uploads');
  const manager = new JobManager({
    outputsDir,
    uploadsDir,
    workerScript: path.join(root, 'noop-worker.js'),
    workerConcurrency: 1,
    workerTimeoutMs: 10000,
    multiUser,
  });
  manager.drain = async () => {};
  await manager.init();
  return { manager, root };
}

(async () => {
  {
    const { manager } = await makeManager({ maxActiveJobsPerUser: 1, maxQueuedJobsPerUser: 1, maxTotalJobsPerUser: 3 });
    await manager.submit({ requestId: 'job-1', userId: 'user_a', outputPath: 'a', documentPaths: [], options: {}, logger: { info(){}, warn(){}, error(){} } });
    await assert.rejects(
      () => manager.submit({ requestId: 'job-2', userId: 'user_a', outputPath: 'b', documentPaths: [], options: {}, logger: { info(){}, warn(){}, error(){} } }),
      /лимит задач в очереди/i,
    );
  }

  {
    const { manager } = await makeManager({ maxActiveJobsPerUser: 1, maxQueuedJobsPerUser: 5, maxTotalJobsPerUser: 5 });
    manager.activeWorkers.set('running-1', { job: { userId: 'user_b' } });
    await assert.rejects(
      () => manager.submit({ requestId: 'job-3', userId: 'user_b', outputPath: 'c', documentPaths: [], options: {}, logger: { info(){}, warn(){}, error(){} } }),
      /лимит активных задач/i,
    );
  }

  {
    const { manager } = await makeManager({ maxActiveJobsPerUser: 5, maxQueuedJobsPerUser: 5, maxTotalJobsPerUser: 1 });
    manager.activeWorkers.set('running-2', { job: { userId: 'user_c' } });
    await assert.rejects(
      () => manager.submit({ requestId: 'job-4', userId: 'user_c', outputPath: 'd', documentPaths: [], options: {}, logger: { info(){}, warn(){}, error(){} } }),
      /общий лимит/i,
    );
  }

  {
    const { manager } = await makeManager({ maxActiveJobsPerUser: 1, maxQueuedJobsPerUser: 1, maxTotalJobsPerUser: 1 });
    await manager.submit({ requestId: 'job-5', userId: 'user_x', outputPath: 'e', documentPaths: [], options: {}, logger: { info(){}, warn(){}, error(){} } });
    await manager.submit({ requestId: 'job-6', userId: 'user_y', outputPath: 'f', documentPaths: [], options: {}, logger: { info(){}, warn(){}, error(){} } });
    const statsX = manager.getUserJobStats('user_x');
    const statsY = manager.getUserJobStats('user_y');
    assert.equal(statsX.queued, 1);
    assert.equal(statsY.queued, 1);
  }

  {
    const rawSecret = 'super-secret-session-key-that-must-not-leak';
    const redacted = redactMultiUserMetrics({ enabled: true, sessionSecret: rawSecret, sessionCookieName: 'ggc_session' });
    assert.equal(redacted.sessionSecret, '(set)');
    assert.equal(redacted.sessionCookieName, 'ggc_session');
    assert.equal(JSON.stringify(redacted).includes(rawSecret), false);

    const { manager } = await makeManager({ enabled: true, sessionSecret: rawSecret, sessionCookieName: 'ggc_session' });
    const metrics = manager.metrics();
    assert.equal(metrics.multiUser.sessionSecret, '(set)');
    assert.equal(JSON.stringify(metrics).includes(rawSecret), false);
  }

  console.log('test-job-manager-multi-user: ok');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
