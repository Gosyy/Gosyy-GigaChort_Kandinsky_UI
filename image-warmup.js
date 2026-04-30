const { CONFIG } = require('./config');
const { warmupImageProvider, getImageProviderHealth } = require('./image-provider');

function ensureLogger(logger) {
  if (logger && typeof logger.info === 'function' && typeof logger.warn === 'function' && typeof logger.error === 'function') {
    return logger;
  }
  return {
    debug() {},
    info() {},
    warn() {},
    error() {},
  };
}

function createImageWarmupManager({
  config = CONFIG,
  logger,
  providerWarmup = warmupImageProvider,
  providerHealth = getImageProviderHealth,
} = {}) {
  const activeLogger = ensureLogger(logger);
  const state = {
    configured: Boolean(config?.image?.warmupOnStart),
    startupAttempted: false,
    inProgress: false,
    warmupDone: false,
    lastMode: null,
    lastStartedAt: null,
    lastCompletedAt: null,
    lastDurationMs: null,
    lastError: null,
    providerHealth: null,
    providerReady: null,
  };

  let activePromise = null;

  async function checkProviderHealth() {
    if (typeof providerHealth !== 'function') return null;
    try {
      const health = await providerHealth({ config, logger: activeLogger });
      state.providerHealth = health && typeof health === 'object' ? { ...health } : null;
      state.providerReady = Boolean(health?.ready ?? health?.ok);
      return state.providerHealth;
    } catch (error) {
      state.providerHealth = {
        ok: false,
        ready: false,
        error: error?.message || String(error),
      };
      state.providerReady = false;
      activeLogger.warn('image_warmup_health_check_failed', { error: error?.message || String(error) });
      return state.providerHealth;
    }
  }

  async function runWarmup({ mode = 'manual', width, height, force = false } = {}) {
    if (activePromise && !force) return activePromise;
    if (typeof providerWarmup !== 'function') throw new Error('providerWarmup is not available');

    activePromise = (async () => {
      state.inProgress = true;
      state.lastMode = String(mode || 'manual');
      state.lastStartedAt = new Date().toISOString();
      state.lastError = null;

      await checkProviderHealth();

      try {
        const result = await providerWarmup({
          config,
          logger: activeLogger,
          mode: state.lastMode,
          width,
          height,
        });
        state.warmupDone = Boolean(result?.warmed ?? result?.ok);
        state.lastCompletedAt = new Date().toISOString();
        state.lastDurationMs = Number(result?.durationMs || 0) || null;
        state.lastError = null;
        activeLogger.info('image_warmup_completed', {
          mode: state.lastMode,
          durationMs: state.lastDurationMs,
          providerReady: state.providerReady,
        });
        return {
          ok: true,
          ...getState(),
          response: result,
        };
      } catch (error) {
        state.warmupDone = false;
        state.lastCompletedAt = new Date().toISOString();
        state.lastDurationMs = null;
        state.lastError = error?.message || String(error);
        activeLogger.warn('image_warmup_failed', {
          mode: state.lastMode,
          error: state.lastError,
        });
        return {
          ok: false,
          ...getState(),
          error: state.lastError,
        };
      } finally {
        state.inProgress = false;
        activePromise = null;
      }
    })();

    return activePromise;
  }

  async function startStartupWarmup() {
    state.startupAttempted = true;
    if (!config?.image?.warmupOnStart) {
      activeLogger.info('image_warmup_skipped', { reason: 'disabled_by_config' });
      return {
        ok: true,
        skipped: true,
        reason: 'disabled_by_config',
        ...getState(),
      };
    }
    return runWarmup({ mode: 'startup' });
  }

  function getState() {
    return {
      configured: state.configured,
      startupAttempted: state.startupAttempted,
      inProgress: state.inProgress,
      warmupDone: state.warmupDone,
      lastMode: state.lastMode,
      lastStartedAt: state.lastStartedAt,
      lastCompletedAt: state.lastCompletedAt,
      lastDurationMs: state.lastDurationMs,
      lastError: state.lastError,
      providerReady: state.providerReady,
      providerHealth: state.providerHealth,
    };
  }

  return {
    checkProviderHealth,
    runWarmup,
    startStartupWarmup,
    getState,
  };
}

module.exports = {
  createImageWarmupManager,
};
