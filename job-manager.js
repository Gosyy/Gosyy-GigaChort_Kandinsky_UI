const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { fork } = require('child_process');
const { CONFIG } = require('./config');
const { createLogger } = require('./logger');
const { countJobsForUser, enforceUserJobLimits, buildOwnedApiUrl } = require('./multi-user-policy');

function isTerminalStatus(status) {
  return ['completed', 'failed', 'interrupted', 'cancelled'].includes(String(status || ''));
}

class JobManager {
  constructor(options = {}) {
    this.outputsDir = options.outputsDir;
    this.uploadsDir = options.uploadsDir;
    this.workerScript = options.workerScript;
    this.workerConcurrency = Math.max(1, Number(options.workerConcurrency || 1));
    this.workerTimeoutMs = Math.max(10000, Number(options.workerTimeoutMs || 15 * 60 * 1000));
    this.logger = options.logger || createLogger({ component: 'job-manager' });
    this.multiUser = options.multiUser || CONFIG.multiUser || {};
    this.jobs = new Map();
    this.queue = [];
    this.activeWorkers = new Map();
    this._draining = false;
    this._initPromise = null;
  }

  async init() {
    if (this._initPromise) return this._initPromise;
    this._initPromise = (async () => {
      await fsp.mkdir(this.outputsDir, { recursive: true });
      await fsp.mkdir(this.uploadsDir, { recursive: true });
      await this.cleanupOldArtifacts();
      await this.restorePersistedJobs();
    })();
    return this._initPromise;
  }

  metrics() {
    return {
      queueLength: this.queue.length,
      activeWorkers: this.activeWorkers.size,
      workerConcurrency: this.workerConcurrency,
      workerTimeoutMs: this.workerTimeoutMs,
      multiUser: this.multiUser,
    };
  }

  getUserJobStats(userId) {
    return countJobsForUser(this.queue, this.activeWorkers, userId);
  }

  jobStatePath(requestId) {
    return path.join(this.outputsDir, requestId, 'job.json');
  }

  async ensureOutputDir(requestId) {
    const dir = path.join(this.outputsDir, requestId);
    await fsp.mkdir(dir, { recursive: true });
    return dir;
  }

  async loadJobState(requestId) {
    const target = this.jobStatePath(requestId);
    try {
      const raw = await fsp.readFile(target, 'utf8');
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  async saveJobState(requestId, job) {
    const target = this.jobStatePath(requestId);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, JSON.stringify(job, null, 2), 'utf8');
    return target;
  }

  async getJob(requestId) {
    if (this.jobs.has(requestId)) return this.jobs.get(requestId);
    const job = await this.loadJobState(requestId);
    if (job) this.jobs.set(requestId, job);
    return job;
  }

  async setJobStatus(requestId, patch) {
    const prev = await this.getJob(requestId) || {
      ok: true,
      requestId,
      status: 'queued',
      percent: 0,
      message: 'Ожидание запуска',
      createdAt: new Date().toISOString(),
    };
    const next = { ...prev, ...patch, updatedAt: new Date().toISOString() };
    this.jobs.set(requestId, next);
    await this.saveJobState(requestId, next);
    return next;
  }

  queueIndexOf(requestId) {
    return this.queue.findIndex((item) => item.requestId === requestId);
  }

  async refreshQueueStatuses() {
    const updates = this.queue.map((job, index) => this.setJobStatus(job.requestId, {
      status: 'queued',
      stage: 'queued',
      percent: 0,
      queuePosition: index + 1,
      queuedJobsAhead: index,
      queueLength: this.queue.length,
      message: index === 0 && this.activeWorkers.size < this.workerConcurrency
        ? 'Ожидает запуска worker-процесса'
        : `Задача в очереди: позиция ${index + 1}`,
    }));
    await Promise.all(updates);
  }

  async submit(job) {
    await this.init();
    const userStats = this.getUserJobStats(job.userId || job?.identity?.userId || job?.options?.userId || '');
    enforceUserJobLimits(userStats, this.multiUser);
    const existing = await this.getJob(job.requestId);
    const alreadyQueued = this.queueIndexOf(job.requestId) >= 0;
    const alreadyActive = this.activeWorkers.has(job.requestId);
    if (alreadyQueued || alreadyActive) {
      throw new Error('Задача с таким requestId уже поставлена в очередь или выполняется.');
    }
    if (existing && !isTerminalStatus(existing.status) && existing.status !== 'queued') {
      throw new Error('Задача с таким requestId уже существует и не завершена.');
    }
    this.queue.push(job);
    await this.refreshQueueStatuses();
    this.drain().catch((error) => this.logger.error('job_queue_drain_failed', { error }));
  }

  buildTerminalPayload(result, topic, totalSlides, requestId, identity = {}) {
    const finalProgress = result.finalProgress || result.report?.progress || {};
    return {
      ok: true,
      status: 'completed',
      percent: 100,
      stage: 'done',
      message: 'Презентация успешно сформирована',
      topic,
      totalSlides,
      outputPath: result.outputPath,
      jsonPath: result.jsonPath,
      downloadUrl: buildOwnedApiUrl(`/api/download/${requestId}`, identity),
      report: {
        debugDir: result.debugDir,
        issues: result.report?.issues || [],
        slideValidation: result.report?.slideValidation || [],
        profile: result.report?.profile || {},
      },
      rag: {
        outline: result.report?.rag?.outline || null,
        perSlide: result.report?.rag?.perSlide || null,
      },
      queuePosition: 0,
      queuedJobsAhead: 0,
      completedUnits: typeof finalProgress.completedUnits === 'number' ? finalProgress.completedUnits : undefined,
      totalUnits: typeof finalProgress.totalUnits === 'number' ? finalProgress.totalUnits : undefined,
      progressMode: 'exact_units',
    };
  }

  async handleWorkerMessage(entry, message) {
    const requestId = entry.job.requestId;
    if (!message || message.requestId !== requestId) return;
    const reqLogger = entry.job.logger;

    if (message.type === 'started') {
      await this.setJobStatus(requestId, {
        status: 'running',
        stage: 'worker_started',
        message: 'Worker-процесс начал генерацию',
        percent: 0,
        queuePosition: 0,
        queuedJobsAhead: 0,
        workerPid: message.pid || entry.worker.pid,
      });
      return;
    }

    if (message.type === 'progress') {
      const progress = message.progress || {};
      reqLogger.info('generation_progress', { stage: progress.stage, percent: progress.percent, message: progress.message, completedUnits: progress.completedUnits, totalUnits: progress.totalUnits });
      await this.setJobStatus(requestId, {
        status: progress.stage === 'done' ? 'completed' : 'running',
        percent: typeof progress.percent === 'number' ? progress.percent : undefined,
        message: progress.message || 'Идёт генерация',
        stage: progress.stage,
        currentSlide: progress.currentSlide,
        totalSlidesToGenerate: progress.totalSlidesToGenerate,
        currentSlideTitle: progress.currentSlideTitle,
        generatedSlides: progress.generatedSlides,
        outlineSlides: progress.outlineSlides,
        completedUnits: progress.completedUnits,
        totalUnits: progress.totalUnits,
        queuePosition: 0,
        queuedJobsAhead: 0,
        progressMode: 'exact_units',
      });
      return;
    }

    if (message.type === 'completed') {
      reqLogger.info('generation_completed', { outputPath: message.result?.outputPath, jsonPath: message.result?.jsonPath });
      await this.setJobStatus(requestId, this.buildTerminalPayload(message.result || {}, entry.job.options.topic, entry.job.options.totalSlides, requestId, { userId: entry.job.userId, sessionId: entry.job.sessionId }));
      entry.finished = true;
      entry.worker.disconnect();
      return;
    }

    if (message.type === 'failed') {
      const errorMessage = message.error?.message || 'Неизвестная ошибка worker-процесса';
      reqLogger.error('generation_failed', { error: errorMessage, stack: message.error?.stack || '' });
      await this.setJobStatus(requestId, {
        ok: false,
        status: 'failed',
        percent: 100,
        stage: 'failed',
        message: errorMessage,
        error: errorMessage,
        queuePosition: 0,
        queuedJobsAhead: 0,
      });
      entry.finished = true;
      entry.worker.disconnect();
    }
  }

  armTimeout(entry) {
    if (entry.timeoutHandle) clearTimeout(entry.timeoutHandle);
    entry.timeoutHandle = setTimeout(async () => {
      if (entry.finished) return;
      entry.job.logger.error('generation_worker_timeout', { workerPid: entry.worker.pid, timeoutMs: this.workerTimeoutMs });
      await this.setJobStatus(entry.job.requestId, {
        ok: false,
        status: 'failed',
        percent: 100,
        stage: 'failed',
        message: `Worker превысил допустимое время выполнения (${this.workerTimeoutMs} мс).`,
        error: 'worker_timeout',
        queuePosition: 0,
        queuedJobsAhead: 0,
      });
      entry.finished = true;
      try { entry.worker.kill('SIGTERM'); } catch {}
    }, this.workerTimeoutMs);
    entry.timeoutHandle.unref?.();
  }

  async startWorker(job) {
    const worker = fork(this.workerScript, { stdio: ['inherit', 'inherit', 'inherit', 'ipc'] });
    const entry = { job, worker, finished: false, timeoutHandle: null };
    this.activeWorkers.set(job.requestId, entry);
    this.armTimeout(entry);

    await this.setJobStatus(job.requestId, {
      status: 'running',
      stage: 'worker_boot',
      percent: 0,
      message: 'Запускаем отдельный worker-процесс генерации',
      workerPid: worker.pid,
      queuePosition: 0,
      queuedJobsAhead: 0,
      progressMode: 'exact_units',
    });

    worker.on('message', (message) => {
      this.handleWorkerMessage(entry, message).catch((error) => this.logger.error('job_message_handling_failed', { requestId: job.requestId, error }));
    });

    worker.on('exit', (code, signal) => {
      this.activeWorkers.delete(job.requestId);
      if (entry.timeoutHandle) clearTimeout(entry.timeoutHandle);
      this.onWorkerExit(entry, code, signal).catch((error) => this.logger.error('job_worker_exit_failed', { requestId: job.requestId, error }));
    });

    worker.send({
      type: 'run',
      job: {
        requestId: job.requestId,
        outputPath: job.outputPath,
        documentPaths: job.documentPaths,
        options: job.options,
      },
    });
  }

  async onWorkerExit(entry, code, signal) {
    const state = await this.getJob(entry.job.requestId);
    if (!entry.finished && !isTerminalStatus(state?.status)) {
      const errorMessage = `Worker-процесс завершился неожиданно (code=${code ?? 'null'}, signal=${signal || 'none'}).`;
      entry.job.logger.error('generation_worker_exit_unexpected', { code, signal });
      await this.setJobStatus(entry.job.requestId, {
        ok: false,
        status: 'failed',
        percent: 100,
        stage: 'failed',
        message: errorMessage,
        error: errorMessage,
        queuePosition: 0,
        queuedJobsAhead: 0,
      });
    }
    await this.drain();
  }

  async drain() {
    if (this._draining) return;
    this._draining = true;
    try {
      while (this.activeWorkers.size < this.workerConcurrency && this.queue.length) {
        const job = this.queue.shift();
        await this.refreshQueueStatuses();
        await this.startWorker(job);
      }
    } finally {
      this._draining = false;
    }
  }

  async cancelJob(requestId) {
    const queuedIndex = this.queueIndexOf(requestId);
    if (queuedIndex >= 0) {
      this.queue.splice(queuedIndex, 1);
      await this.setJobStatus(requestId, {
        ok: false,
        status: 'cancelled',
        stage: 'cancelled',
        percent: 100,
        message: 'Задача отменена до запуска worker-процесса.',
        queuePosition: 0,
        queuedJobsAhead: 0,
      });
      await this.refreshQueueStatuses();
      return { cancelled: true, state: 'queued' };
    }

    const entry = this.activeWorkers.get(requestId);
    if (entry) {
      entry.finished = true;
      if (entry.timeoutHandle) clearTimeout(entry.timeoutHandle);
      await this.setJobStatus(requestId, {
        ok: false,
        status: 'cancelled',
        stage: 'cancelled',
        percent: 100,
        message: 'Задача отменена пользователем.',
        queuePosition: 0,
        queuedJobsAhead: 0,
      });
      try { entry.worker.kill('SIGTERM'); } catch {}
      this.activeWorkers.delete(requestId);
      await this.drain();
      return { cancelled: true, state: 'running' };
    }

    return { cancelled: false, state: 'missing' };
  }

  async cleanupOldArtifacts() {
    const now = Date.now();
    const uploadMaxAge = CONFIG.retention.uploadsHours * 60 * 60 * 1000;
    const outputMaxAge = CONFIG.retention.outputsHours * 60 * 60 * 1000;

    for (const [dir, maxAge, type] of [[this.uploadsDir, uploadMaxAge, 'uploads'], [this.outputsDir, outputMaxAge, 'outputs']]) {
      let names = [];
      try {
        names = await fsp.readdir(dir);
      } catch {
        continue;
      }
      for (const name of names) {
        const fullPath = path.join(dir, name);
        let stat;
        try { stat = await fsp.stat(fullPath); } catch { continue; }
        const age = now - stat.mtimeMs;
        const job = type === 'outputs' ? await this.loadJobState(name) : null;
        if (job?.status === 'running' || job?.status === 'queued') continue;
        if (age > maxAge) {
          await fsp.rm(fullPath, { recursive: true, force: true });
          this.jobs.delete(name);
        }
      }
    }
  }

  async restorePersistedJobs() {
    let entries = [];
    try {
      entries = await fsp.readdir(this.outputsDir);
    } catch {
      return;
    }
    for (const entry of entries) {
      const job = await this.loadJobState(entry);
      if (!job) continue;
      if (job.status === 'running' || job.status === 'queued') {
        job.status = 'interrupted';
        job.ok = false;
        job.stage = 'interrupted';
        job.message = 'Процесс сервера был перезапущен до завершения генерации.';
        job.queuePosition = 0;
        job.queuedJobsAhead = 0;
        job.updatedAt = new Date().toISOString();
        await this.saveJobState(entry, job);
      }
      this.jobs.set(entry, job);
    }
  }
}

module.exports = {
  JobManager,
  isTerminalStatus,
};
