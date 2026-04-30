const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function loadDotEnv(filepath) {
  if (!filepath || !fs.existsSync(filepath)) return;
  const text = fs.readFileSync(filepath, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

function env(name, fallback = '') {
  return String(process.env[name] ?? fallback).trim();
}

function envNumber(name, fallback, { min = Number.NEGATIVE_INFINITY, max = Number.POSITIVE_INFINITY } = {}) {
  const raw = Number(env(name, String(fallback)));
  const normalized = Number.isFinite(raw) ? raw : Number(fallback);
  return Math.max(min, Math.min(max, normalized));
}

function envBool(name, fallback = false) {
  const raw = env(name, fallback ? 'true' : 'false').toLowerCase();
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return !!fallback;
}

const projectDir = __dirname;
const cwdEnvPath = path.resolve(process.cwd(), '.env');
const projectEnvPath = path.join(projectDir, '.env');
loadDotEnv(cwdEnvPath);
if (projectEnvPath !== cwdEnvPath) loadDotEnv(projectEnvPath);

const CONFIG = {
  projectDir,
  publicDir: path.join(projectDir, 'public'),
  uploadsDir: path.resolve(projectDir, env('UPLOAD_DIR', 'uploads')),
  outputsDir: path.resolve(projectDir, env('OUTPUT_DIR', 'outputs')),
  port: envNumber('PORT', 8081, { min: 1, max: 65535 }),
  maxUploadFiles: envNumber('MAX_UPLOAD_FILES', 20, { min: 1, max: 100 }),
  maxUploadFileSizeMb: envNumber('MAX_UPLOAD_FILE_SIZE_MB', 25, { min: 1, max: 512 }),
  llm: {
    baseUrl: env('LLM_BASE_URL', 'http://127.0.0.1:8080').replace(/\/+$/, ''),
    chatPath: env('LLM_CHAT_PATH', '/chat/completions'),
    chatUrl: env('LLM_CHAT_URL', ''),
    model: env('LLM_MODEL', ''),
    apiKey: env('LLM_API_KEY', ''),
    authHeaderName: env('LLM_AUTH_HEADER_NAME', 'Authorization'),
    authScheme: env('LLM_AUTH_SCHEME', 'Bearer'),
    hostHeader: env('LLM_HOST_HEADER', ''),
    extraHeadersJson: env('LLM_EXTRA_HEADERS_JSON', ''),
    timeoutMs: envNumber('LLM_TIMEOUT_MS', 90000, { min: 5000, max: 600000 }),
    maxRetries: envNumber('LLM_MAX_RETRIES', 4, { min: 1, max: 10 }),
    baseDelayMs: envNumber('LLM_RETRY_BASE_MS', 1200, { min: 250, max: 30000 }),
    verifySsl: envBool('LLM_VERIFY_SSL', true),
    forceNoTools: envBool('LLM_FORCE_NO_TOOLS', true),
    protocol: env('LLM_PROTOCOL', 'openai').toLowerCase(),
    modelsUrl: env('LLM_MODELS_URL', ''),
    modelsPath: env('LLM_MODELS_PATH', '/models'),
    warmup: {
      onStart: envBool('OLLAMA_WARMUP_ON_START', false),
      timeoutMs: envNumber('OLLAMA_WARMUP_TIMEOUT_MS', 120000, { min: 5000, max: 600000 }),
      model: env('OLLAMA_WARMUP_MODEL', '') || env('LLM_MODEL', ''),
      prompt: env('OLLAMA_WARMUP_PROMPT', 'Ответь одним словом: ok'),
      maxTokens: envNumber('OLLAMA_WARMUP_MAX_TOKENS', 8, { min: 1, max: 64 }),
    },
  },
  rag: {
    backend: env('RAG_BACKEND', ''),
    pythonBin: env('RAG_PYTHON_BIN', 'python3'),
    topK: envNumber('RAG_TOP_K', 6, { min: 1, max: 50 }),
    chunkSize: envNumber('RAG_CHUNK_SIZE', 1200, { min: 200, max: 8000 }),
    chunkOverlap: envNumber('RAG_CHUNK_OVERLAP', 180, { min: 0, max: 2000 }),
    embedBaseUrl: env('EMBED_BASE_URL', ''),
    embedModel: env('EMBED_MODEL', ''),
    mode: env('RAG_MODE', 'auto').toLowerCase(),
    fallbackKeyword: envBool('RAG_FALLBACK_KEYWORD', true),
    maxContextChars: envNumber('RAG_MAX_CONTEXT_CHARS', 6000, { min: 1000, max: 50000 }),
    maxContextChunks: envNumber('RAG_MAX_CONTEXT_CHUNKS', 8, { min: 1, max: 50 }),
    maxDocuments: envNumber('RAG_MAX_DOCUMENTS', 20, { min: 1, max: 500 }),
    commandTimeoutMs: envNumber('RAG_COMMAND_TIMEOUT_MS', 120000, { min: 5000, max: 900000 }),
    maxFileBytes: envNumber('RAG_MAX_FILE_BYTES', 15 * 1024 * 1024, { min: 1024, max: 1024 * 1024 * 1024 }),
    maxDocumentChars: envNumber('RAG_MAX_DOCUMENT_CHARS', 120000, { min: 1000, max: 2000000 }),
    maxChunksPerDocument: envNumber('RAG_MAX_CHUNKS_PER_DOCUMENT', 32, { min: 1, max: 1000 }),
  },
  logLevel: env('LOG_LEVEL', 'info').toLowerCase(),
  debugSaveArtifacts: envBool('DEBUG_SAVE_ARTIFACTS', true),
  retention: {
    uploadsHours: envNumber('UPLOAD_RETENTION_HOURS', 24, { min: 1, max: 24 * 365 }),
    outputsHours: envNumber('OUTPUT_RETENTION_HOURS', 24 * 7, { min: 1, max: 24 * 365 }),
    debugHours: envNumber('DEBUG_RETENTION_HOURS', 24 * 3, { min: 1, max: 24 * 365 }),
  },
  generation: {
    workerConcurrency: envNumber('GENERATION_WORKER_CONCURRENCY', 1, { min: 1, max: 4 }),
    workerTimeoutMs: envNumber('GENERATION_WORKER_TIMEOUT_MS', 15 * 60 * 1000, { min: 10000, max: 24 * 60 * 60 * 1000 }),
  },
  persistence: {
    mode: env('PERSISTENCE_MODE', 'file').toLowerCase(),
    postgresUrl: env('POSTGRES_URL', '') || env('DATABASE_URL', ''),
    postgresSsl: envBool('POSTGRES_SSL', false),
    postgresConnectTimeoutMs: envNumber('POSTGRES_CONNECT_TIMEOUT_MS', 5000, { min: 250, max: 60000 }),
    postgresSchemaPath: env('POSTGRES_SCHEMA_PATH', path.join(projectDir, 'db', 'schema.sql')),
  },
  adminEndpoints: {
    enabled: envBool('ADMIN_ENDPOINTS_ENABLED', true),
    localOnly: envBool('ADMIN_ENDPOINTS_LOCAL_ONLY', true),
    apiToken: env('ADMIN_API_TOKEN', ''),
    trustProxyHeaders: envBool('ADMIN_ENDPOINTS_TRUST_PROXY_HEADERS', false),
    rateLimitWindowMs: envNumber('ADMIN_ENDPOINTS_RATE_LIMIT_WINDOW_MS', 60 * 1000, { min: 1000, max: 24 * 60 * 60 * 1000 }),
    rateLimitMax: envNumber('ADMIN_ENDPOINTS_RATE_LIMIT_MAX', 10, { min: 1, max: 1000 }),
  },
  multiUser: {
    enabled: envBool('MULTI_USER_ENABLED', true),
    allowAnonymous: envBool('MULTI_USER_ALLOW_ANONYMOUS', true),
    requireOwnership: envBool('MULTI_USER_REQUIRE_OWNERSHIP', true),
    trustProxyHeaders: envBool('MULTI_USER_TRUST_PROXY_HEADERS', false),
    trustQueryIdentity: envBool('MULTI_USER_TRUST_QUERY_IDENTITY', false),
    trustBodyIdentity: envBool('MULTI_USER_TRUST_BODY_IDENTITY', false),
    sessionCookieName: env('MULTI_USER_SESSION_COOKIE_NAME', 'ggc_session'),
    sessionCookieSecure: envBool('MULTI_USER_SESSION_COOKIE_SECURE', false),
    sessionCookieSameSite: env('MULTI_USER_SESSION_COOKIE_SAMESITE', 'Lax'),
    sessionSecret: env('MULTI_USER_SESSION_SECRET', '') || crypto
      .createHash('sha256')
      .update('gigaglavk:' + projectDir)
      .digest('hex'),
    maxActiveJobsPerUser: envNumber('MAX_ACTIVE_JOBS_PER_USER', 1, { min: 1, max: 20 }),
    maxQueuedJobsPerUser: envNumber('MAX_QUEUED_JOBS_PER_USER', 2, { min: 1, max: 50 }),
    maxTotalJobsPerUser: envNumber('MAX_TOTAL_JOBS_PER_USER', 3, { min: 1, max: 100 }),
  },
  image: {
    enabledDefault: envBool('IMAGE_ENABLED_DEFAULT', false),
    provider: env('IMAGE_PROVIDER', 'kandinsky').toLowerCase(),
    serverUrl: env('IMAGE_SERVER_URL', 'http://127.0.0.1:8091').replace(/\/+$/, ''),
    timeoutMs: envNumber('IMAGE_TIMEOUT_MS', 180000, { min: 5000, max: 1800000 }),
    maxConcurrency: envNumber('IMAGE_MAX_CONCURRENCY', 2, { min: 1, max: 16 }),
    styleDefault: env('IMAGE_STYLE_DEFAULT', 'editorial_realistic').toLowerCase(),
    selectionDefault: env('IMAGE_SELECTION_DEFAULT', 'all_content').toLowerCase(),
    outputFormat: env('IMAGE_OUTPUT_FORMAT', 'png').toLowerCase(),
    width: envNumber('IMAGE_WIDTH', 1280, { min: 256, max: 4096 }),
    height: envNumber('IMAGE_HEIGHT', 768, { min: 256, max: 4096 }),
    targetPpi: envNumber('IMAGE_TARGET_PPI', 400, { min: 72, max: 600 }),
    minSidePx: envNumber('IMAGE_MIN_SIDE_PX', 512, { min: 128, max: 2048 }),
    maxLongSidePx: envNumber('IMAGE_MAX_LONG_SIDE_PX', 2048, { min: 512, max: 4096 }),
    warmupOnStart: envBool('IMAGE_WARMUP_ON_START', false),
    warmupTimeoutMs: envNumber('IMAGE_WARMUP_TIMEOUT_MS', 30000, { min: 1000, max: 600000 }),
    cacheEnabled: envBool('IMAGE_CACHE_ENABLED', true),
    cacheDir: env('IMAGE_CACHE_DIR', path.join(projectDir, env('OUTPUT_DIR', 'outputs'), '_image_cache')),
    semaphoreDir: env('IMAGE_SEMAPHORE_DIR', path.join(projectDir, env('OUTPUT_DIR', 'outputs'), '_image_slots')),
    semaphoreWaitMs: envNumber('IMAGE_SEMAPHORE_WAIT_MS', 60000, { min: 100, max: 1800000 }),
    semaphoreStaleMs: envNumber('IMAGE_SEMAPHORE_STALE_MS', 30 * 60 * 1000, { min: 1000, max: 24 * 60 * 60 * 1000 }),
  },
  pptx: {
    author: env('PPTX_AUTHOR', 'GigaGlavk'),
    company: env('PPTX_COMPANY', 'GigaGlavk'),
    subject: env('PPTX_SUBJECT', 'Автоматически сформированная презентация'),
    title: env('PPTX_TITLE', 'GigaGlavk presentation'),
  },
};

function getSafeRuntimeConfig() {
  return {
    port: CONFIG.port,
    uploadsDir: CONFIG.uploadsDir,
    outputsDir: CONFIG.outputsDir,
    maxUploadFiles: CONFIG.maxUploadFiles,
    maxUploadFileSizeMb: CONFIG.maxUploadFileSizeMb,
    llm: {
      baseUrl: CONFIG.llm.baseUrl,
      chatUrl: CONFIG.llm.chatUrl || `${CONFIG.llm.baseUrl}${CONFIG.llm.chatPath.startsWith('/') ? CONFIG.llm.chatPath : `/${CONFIG.llm.chatPath}`}`,
      model: CONFIG.llm.model || '(auto)',
      protocol: CONFIG.llm.protocol,
      verifySsl: CONFIG.llm.verifySsl,
      modelsUrl: CONFIG.llm.modelsUrl || '(auto)',
      modelsPath: CONFIG.llm.modelsPath,
      warmup: {
        onStart: CONFIG.llm.warmup.onStart,
        timeoutMs: CONFIG.llm.warmup.timeoutMs,
        model: CONFIG.llm.warmup.model || CONFIG.llm.model || '(auto)',
        maxTokens: CONFIG.llm.warmup.maxTokens,
      },
    },
    rag: {
      backend: CONFIG.rag.backend || 'auto',
      pythonBin: CONFIG.rag.pythonBin,
      topK: CONFIG.rag.topK,
      chunkSize: CONFIG.rag.chunkSize,
      chunkOverlap: CONFIG.rag.chunkOverlap,
      embedBaseUrl: CONFIG.rag.embedBaseUrl || '(none)',
      embedModel: CONFIG.rag.embedModel || '(default)',
      mode: CONFIG.rag.mode,
      fallbackKeyword: CONFIG.rag.fallbackKeyword,
      maxContextChars: CONFIG.rag.maxContextChars,
      maxContextChunks: CONFIG.rag.maxContextChunks,
      maxDocuments: CONFIG.rag.maxDocuments,
      commandTimeoutMs: CONFIG.rag.commandTimeoutMs,
      maxFileBytes: CONFIG.rag.maxFileBytes,
      maxDocumentChars: CONFIG.rag.maxDocumentChars,
      maxChunksPerDocument: CONFIG.rag.maxChunksPerDocument,
    },
    retention: CONFIG.retention,
    generation: CONFIG.generation,
    persistence: {
      mode: CONFIG.persistence.mode,
      postgresUrl: CONFIG.persistence.postgresUrl ? '(set)' : '(empty)',
      postgresSsl: CONFIG.persistence.postgresSsl,
      postgresConnectTimeoutMs: CONFIG.persistence.postgresConnectTimeoutMs,
      postgresSchemaPath: CONFIG.persistence.postgresSchemaPath,
    },
    image: {
      enabledDefault: CONFIG.image.enabledDefault,
      provider: CONFIG.image.provider,
      serverUrl: CONFIG.image.serverUrl,
      timeoutMs: CONFIG.image.timeoutMs,
      maxConcurrency: CONFIG.image.maxConcurrency,
      styleDefault: CONFIG.image.styleDefault,
      selectionDefault: CONFIG.image.selectionDefault,
      outputFormat: CONFIG.image.outputFormat,
      width: CONFIG.image.width,
      height: CONFIG.image.height,
      targetPpi: CONFIG.image.targetPpi,
      minSidePx: CONFIG.image.minSidePx,
      maxLongSidePx: CONFIG.image.maxLongSidePx,
      warmupOnStart: CONFIG.image.warmupOnStart,
      warmupTimeoutMs: CONFIG.image.warmupTimeoutMs,
      cacheEnabled: CONFIG.image.cacheEnabled,
      cacheDir: CONFIG.image.cacheDir,
      semaphoreDir: CONFIG.image.semaphoreDir,
      semaphoreWaitMs: CONFIG.image.semaphoreWaitMs,
      semaphoreStaleMs: CONFIG.image.semaphoreStaleMs,
    },
    adminEndpoints: {
      ...CONFIG.adminEndpoints,
      apiToken: CONFIG.adminEndpoints.apiToken ? '(set)' : '(empty)',
    },
    multiUser: {
      ...CONFIG.multiUser,
      sessionSecret: CONFIG.multiUser.sessionSecret ? '(set)' : '(empty)',
    },
    logLevel: CONFIG.logLevel,
    debugSaveArtifacts: CONFIG.debugSaveArtifacts,
  };
}

module.exports = {
  CONFIG,
  env,
  envBool,
  envNumber,
  loadDotEnv,
  getSafeRuntimeConfig,
};
