const path = require('path');
const { pathToFileURL } = require('url');

function send(type, payload = {}) {
  if (typeof process.send === 'function') process.send({ type, ...payload });
}

async function loadGenerator() {
  const moduleUrl = pathToFileURL(path.join(__dirname, 'generate-from-topic.mjs')).href;
  return import(moduleUrl);
}

process.on('message', async (message) => {
  if (!message || message.type !== 'run' || !message.job) return;
  const { job } = message;
  try {
    send('started', { requestId: job.requestId, pid: process.pid });
    const mod = await loadGenerator();
    const result = await mod.generatePresentationFromTopic({
      ...job.options,
      requestId: job.requestId,
      outputPath: job.outputPath,
      documentPaths: job.documentPaths,
      onProgress: (progress) => send('progress', { requestId: job.requestId, progress }),
    });

    send('completed', {
      requestId: job.requestId,
      result: {
        outputPath: result.outputPath,
        jsonPath: result.jsonPath,
        debugDir: result.debugDir,
        report: result.report,
        finalProgress: result.finalProgress || result.report?.progress || null,
      },
    });
    setTimeout(() => process.exit(0), 20).unref();
  } catch (error) {
    send('failed', {
      requestId: job.requestId,
      error: {
        message: error?.message || String(error),
        stack: error?.stack || '',
      },
    });
    setTimeout(() => process.exit(1), 20).unref();
  }
});

process.on('disconnect', () => {
  process.exit(0);
});

process.on('SIGTERM', () => {
  process.exit(143);
});

process.on('SIGINT', () => {
  process.exit(130);
});
