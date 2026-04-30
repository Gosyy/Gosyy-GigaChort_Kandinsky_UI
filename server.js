const express = require('express');
const multer = require('multer');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { CONFIG, getSafeRuntimeConfig } = require('./config');
const { createLogger } = require('./logger');
const { retrieveRelevantChunks, retrieveRelevantChunksForQueries } = require('./rag');
const { collectGenerationOptionsFromBody } = require('./generation-options');
const { JobManager } = require('./job-manager');
const { createImageWarmupManager } = require('./image-warmup');
const { createOllamaWarmupManager } = require('./ollama-warmup');
const { resolveRequestIdentity, assertJobOwnership, buildOwnedApiUrl } = require('./multi-user-policy');
const { createAdminEndpointGuard } = require('./admin-endpoint-guard');

const app = express();
const baseLogger = createLogger({ component: 'server' });
const PORT = CONFIG.port;

const baseDir = CONFIG.projectDir;
const uploadsDir = CONFIG.uploadsDir;
const outputsDir = CONFIG.outputsDir;
const publicDir = CONFIG.publicDir;
const maxUploadFiles = CONFIG.maxUploadFiles;
const maxUploadFileSizeMb = CONFIG.maxUploadFileSizeMb;

const jobManager = new JobManager({
  outputsDir,
  uploadsDir,
  workerScript: path.join(baseDir, 'generation-worker.js'),
  workerConcurrency: CONFIG.generation?.workerConcurrency || 1,
  workerTimeoutMs: CONFIG.generation?.workerTimeoutMs || 15 * 60 * 1000,
  logger: baseLogger.child({ component: 'job-manager' }),
  multiUser: CONFIG.multiUser,
});

const imageWarmupManager = createImageWarmupManager({
  config: CONFIG,
  logger: baseLogger.child({ component: 'image-warmup' }),
});

const ollamaWarmupManager = createOllamaWarmupManager({
  config: CONFIG,
  logger: baseLogger.child({ component: 'ollama-warmup' }),
});

const adminEndpointGuard = createAdminEndpointGuard(CONFIG.adminEndpoints || {});

function sanitizeResolvedOptions(options) {
  return {
    ...options,
    documentPaths: Array.isArray(options.documentPaths) ? options.documentPaths.length : undefined,
  };
}

function formatApiError(error, fallbackMessage = 'Внутренняя ошибка сервера') {
  const message = error?.message || String(error) || fallbackMessage;
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return { status: 400, body: { ok: false, error: 'upload_limit_exceeded', message: `Превышен допустимый размер файла (${maxUploadFileSizeMb} МБ).` } };
    }
    if (error.code === 'LIMIT_FILE_COUNT') {
      return { status: 400, body: { ok: false, error: 'upload_file_count_exceeded', message: `Можно загрузить не более ${maxUploadFiles} файлов за один запрос.` } };
    }
    return { status: 400, body: { ok: false, error: error.code || 'upload_error', message } };
  }
  if (error?.statusCode) {
    return { status: error.statusCode, body: { ok: false, error: error.code || 'request_error', message } };
  }
  return { status: 500, body: { ok: false, error: 'internal_error', message } };
}

function sendApiError(res, error, fallbackMessage) {
  const formatted = formatApiError(error, fallbackMessage);
  return res.status(formatted.status).json(formatted.body);
}

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(publicDir));

const storage = multer.diskStorage({
  destination(req, file, cb) {
    const requestId = req.requestId || crypto.randomUUID();
    req.requestId = requestId;
    const targetDir = path.join(uploadsDir, requestId);
    fs.mkdirSync(targetDir, { recursive: true });
    cb(null, targetDir);
  },
  filename(req, file, cb) {
    const safeName = file.originalname.replace(/[^a-zA-Zа-яА-Я0-9._-]+/g, '_');
    cb(null, `${Date.now()}_${safeName}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: maxUploadFileSizeMb * 1024 * 1024,
    files: maxUploadFiles,
  },
});

function runUpload(req, res) {
  return new Promise((resolve, reject) => {
    upload.array('documents', maxUploadFiles)(req, res, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function collectGenerationOptions(req) {
  return collectGenerationOptionsFromBody(req.body || {});
}

function collectRequestIdentity(req, res) {
  const identity = resolveRequestIdentity({
    headers: req.headers || {},
    query: req.query || {},
    body: req.body || {},
    ip: req.ip || req.socket?.remoteAddress || '',
  }, CONFIG.multiUser || {});
  if (identity?.setCookie && res && !res.headersSent) {
    res.setHeader('Set-Cookie', identity.setCookie);
  }
  return identity;
}

function ensureJobAccess(job, identity) {
  return assertJobOwnership(job, identity, { requireOwnership: CONFIG.multiUser?.requireOwnership !== false });
}

app.get('/api/health', async (req, res) => {
  res.json({
    ok: true,
    service: 'gigaglavk_offline',
    config: getSafeRuntimeConfig(),
    runtime: { node: process.version },
    queue: jobManager.metrics(),
    imageWarmup: imageWarmupManager.getState(),
    ollamaWarmup: ollamaWarmupManager.getState(),
  });
});

app.get('/api/image/warmup/status', async (req, res) => {
  res.json({ ok: true, imageWarmup: imageWarmupManager.getState() });
});

app.post('/api/image/warmup', adminEndpointGuard, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await imageWarmupManager.runWarmup({
      mode: body.mode || 'manual',
      width: body.width,
      height: body.height,
    });
    res.json({ ok: Boolean(result?.ok), imageWarmup: result });
  } catch (error) {
    sendApiError(res, error, 'Не удалось выполнить прогрев image-service');
  }
});

app.get('/api/ollama/warmup/status', async (req, res) => {
  res.json({ ok: true, ollamaWarmup: ollamaWarmupManager.getState() });
});

app.post('/api/ollama/warmup', adminEndpointGuard, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await ollamaWarmupManager.runWarmup({
      mode: body.mode || 'manual',
      prompt: body.prompt,
      model: body.model,
      force: body.force === true,
    });
    res.json({ ok: Boolean(result?.ok), ollamaWarmup: result });
  } catch (error) {
    sendApiError(res, error, 'Не удалось выполнить прогрев Ollama');
  }
});

app.get('/api/generate/status/:requestId', async (req, res) => {
  const requestId = req.params.requestId;
  const job = await jobManager.getJob(requestId);
  if (!job) {
    return res.status(404).json({ ok: false, error: 'job_not_found', message: 'Статус генерации не найден.' });
  }
  try {
    const identity = collectRequestIdentity(req, res);
    ensureJobAccess(job, identity);
    res.json({ ok: true, ...job, requestIdentity: identity });
  } catch (error) {
    sendApiError(res, error, 'Нет доступа к задаче');
  }
});

app.post('/api/generate/cancel/:requestId', async (req, res) => {
  const requestId = req.params.requestId;
  const job = await jobManager.getJob(requestId);
  if (!job) {
    return res.status(404).json({ ok: false, error: 'job_not_found', message: 'Задача не найдена или уже завершена.' });
  }
  try {
    const identity = collectRequestIdentity(req, res);
    ensureJobAccess(job, identity);
    const result = await jobManager.cancelJob(requestId);
    if (!result.cancelled) {
      return res.status(404).json({ ok: false, error: 'job_not_found', message: 'Задача не найдена или уже завершена.' });
    }
    return res.json({ ok: true, cancelled: true, state: result.state, requestIdentity: identity });
  } catch (error) {
    sendApiError(res, error, 'Нет доступа к задаче');
  }
});

app.get('/api/download/:requestId', async (req, res) => {
  const requestId = req.params.requestId;
  const job = await jobManager.getJob(requestId);
  if (!job) {
    return res.status(404).json({ ok: false, error: 'job_not_found', message: 'Файл презентации не найден.' });
  }
  try {
    const identity = collectRequestIdentity(req, res);
    ensureJobAccess(job, identity);
    const outputPath = job?.outputPath || path.join(outputsDir, requestId, 'presentation.pptx');
    await fsp.access(outputPath, fs.constants.F_OK);
    res.download(outputPath, `${requestId}.pptx`);
  } catch (error) {
    if (error && error.statusCode) return sendApiError(res, error, 'Нет доступа к файлу');
    return res.status(404).json({ ok: false, error: 'file_not_found', message: 'Файл презентации не найден.' });
  }
});

app.get('/api/artifacts/history', async (req, res) => {
  try {
    const identity = collectRequestIdentity(req, res);
    const artifacts = await jobManager.listArtifactHistory(identity, {
      limit: req.query?.limit,
      requireOwnership: CONFIG.multiUser?.requireOwnership !== false,
    });
    res.json({ ok: true, count: artifacts.length, artifacts, requestIdentity: identity });
  } catch (error) {
    sendApiError(res, error, 'Не удалось загрузить историю артефактов');
  }
});

app.post('/api/rag/preview', async (req, res) => {
  try {
    await runUpload(req, res);
    const options = collectGenerationOptions(req);
    const files = (req.files || []).map((file) => file.path);
    const requestId = req.requestId || crypto.randomUUID();
    const identity = collectRequestIdentity(req, res);
    const reqLogger = baseLogger.child({ requestId, route: 'rag_preview' });
    const queries = [
      { id: 'topic', label: 'Общая тема', query: options.topic, maxChunks: 6 },
      ...options.requiredSections.slice(0, 4).map((section, index) => ({
        id: `section_${index + 1}`,
        label: section,
        query: `${options.topic}. ${section}`,
        maxChunks: 4,
      })),
    ].filter((item) => item.query);

    const ragOptions = {
      maxChunks: 6,
      embeddingProvider: options.ragEmbeddingProvider,
      embeddingModel: options.ragEmbeddingModel,
      requestId,
      logger: reqLogger,
    };

    const rag = queries.length > 1
      ? await retrieveRelevantChunksForQueries(queries, files, ragOptions)
      : await retrieveRelevantChunks(options.topic, files, ragOptions);

    reqLogger.info('rag_preview_completed', { backend: rag.backend, fallbackReason: rag.fallbackReason || null, totalChunks: rag.totalChunks, selectedChunks: rag.selectedChunks, selectionSummary: rag.selectionSummary || null });
    res.json({ ok: true, requestId, rag, resolvedOptions: options });
  } catch (error) {
    sendApiError(res, error, 'Не удалось выполнить RAG-предпросмотр');
  }
});

app.post('/api/generate', async (req, res) => {
  try {
    await runUpload(req, res);
    const options = collectGenerationOptions(req);
    if (!String(options.topic || '').trim()) {
      return res.status(400).json({ ok: false, error: 'invalid_topic', message: 'Не указана тема презентации или содержательный запрос.' });
    }

    const files = (req.files || []).map((file) => file.path);
    const requestId = req.requestId || crypto.randomUUID();
    const identity = collectRequestIdentity(req, res);
    const reqLogger = baseLogger.child({ requestId, route: 'generate' });
    const outputDir = await jobManager.ensureOutputDir(requestId);
    const outputPath = path.join(outputDir, 'presentation.pptx');

    reqLogger.info('generate_request_received', { files: files.length, topic: options.topic, totalSlides: options.totalSlides });
    await jobManager.setJobStatus(requestId, {
      status: 'queued',
      percent: 2,
      stage: 'queued',
      message: 'Запрос принят и поставлен в очередь',
      requestId,
      outputDir,
      userId: identity.userId,
      sessionId: identity.sessionId,
      queuePosition: jobManager.queue.length + 1,
      queuedJobsAhead: jobManager.queue.length,
      progressMode: 'exact_units',
      resolvedOptions: sanitizeResolvedOptions({
        ...options,
        useRag: !!options.useRag,
        ragEmbeddingProvider: options.ragEmbeddingProvider || 'sentence_transformers',
        ragEmbeddingModel: options.ragEmbeddingModel || '',
      }),
    });

    res.json({
      ok: true,
      started: true,
      requestId,
      statusUrl: buildOwnedApiUrl(`/api/generate/status/${requestId}`, identity),
      cancelUrl: buildOwnedApiUrl(`/api/generate/cancel/${requestId}`, identity),
      resolvedOptions: sanitizeResolvedOptions({
        ...options,
        useRag: !!options.useRag,
        ragEmbeddingProvider: options.ragEmbeddingProvider || 'sentence_transformers',
        ragEmbeddingModel: options.ragEmbeddingModel || '',
      }),
    });

    await jobManager.submit({
      requestId,
      outputPath,
      documentPaths: files,
      options: { ...options, outputPath, userId: identity.userId, sessionId: identity.sessionId },
      userId: identity.userId,
      sessionId: identity.sessionId,
      identity,
      logger: reqLogger,
    });
  } catch (error) {
    if (res.headersSent) {
      baseLogger.error('generate_enqueue_failed_after_response', { error });
      return;
    }
    sendApiError(res, error, 'Не удалось запустить генерацию');
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  return sendApiError(res, error);
});

let server = null;
let startPromise = null;

async function startServer() {
  if (startPromise) return startPromise;
  startPromise = (async () => {
    await jobManager.init();
    server = await new Promise((resolve) => {
      const started = app.listen(PORT, () => {
        baseLogger.info('gigaglavk_offline web interface started', { port: PORT, config: getSafeRuntimeConfig(), ...jobManager.metrics() });
        resolve(started);
      });
    });
    setImmediate(() => {
      ollamaWarmupManager.startStartupWarmup().catch((error) => {
        baseLogger.warn('ollama_warmup_startup_failed', { error: error?.message || String(error) });
      });
      imageWarmupManager.startStartupWarmup().catch((error) => {
        baseLogger.warn('image_warmup_startup_failed', { error: error?.message || String(error) });
      });
    });
    setInterval(() => {
      jobManager.cleanupOldArtifacts().catch((error) => baseLogger.error('cleanup_failed', { error }));
    }, 1000 * 60 * 30).unref();
    return server;
  })();
  return startPromise;
}

if (require.main === module) {
  startServer().catch((error) => {
    baseLogger.error('server_start_failed', { error });
    process.exit(1);
  });
}

module.exports = {
  app,
  startServer,
  get server() { return server; },
  __test: { jobManager, imageWarmupManager, ollamaWarmupManager, collectGenerationOptions, collectGenerationOptionsFromBody },
};
