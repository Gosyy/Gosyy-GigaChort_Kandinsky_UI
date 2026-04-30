#!/usr/bin/env node
'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const SENSITIVE_ENV_PATTERN = /(SECRET|TOKEN|PASSWORD|PASS|KEY|AUTH|COOKIE|CREDENTIAL)/i;
const DEFAULT_JOB_LIMIT = 12;

function isoForFilename(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, '-');
}

function toPosixRelative(baseDir, targetPath) {
  const rel = path.relative(baseDir, targetPath || '');
  return rel ? rel.split(path.sep).join('/') : '.';
}

function safeJsonParse(raw, fallback = null) {
  try {
    return JSON.parse(raw);
  } catch (_) {
    return fallback;
  }
}

function readJsonIfExists(filePath) {
  try {
    return safeJsonParse(fs.readFileSync(filePath, 'utf8'));
  } catch (_) {
    return null;
  }
}

function redactEnvPresence(env = process.env) {
  const interestingKeys = [
    'NODE_ENV',
    'PORT',
    'LLM_BASE_URL',
    'LLM_MODEL',
    'LLM_API_KEY',
    'RAG_PYTHON_BIN',
    'EMBED_BASE_URL',
    'IMAGE_PROVIDER',
    'IMAGE_SERVER_URL',
    'IMAGE_ENABLED_DEFAULT',
    'MULTI_USER_SESSION_SECRET',
    'MULTI_USER_TRUST_PROXY_HEADERS',
    'MULTI_USER_TRUST_QUERY_IDENTITY',
    'MULTI_USER_TRUST_BODY_IDENTITY',
    'ADMIN_ENDPOINTS_ENABLED',
    'ADMIN_ENDPOINTS_LOCAL_ONLY',
    'ADMIN_API_TOKEN',
    'DEBUG_SAVE_ARTIFACTS',
  ];

  const out = {};
  for (const key of interestingKeys) {
    if (!Object.prototype.hasOwnProperty.call(env, key)) continue;
    if (SENSITIVE_ENV_PATTERN.test(key)) {
      out[key] = env[key] ? '(set)' : '(empty)';
    } else {
      out[key] = String(env[key]);
    }
  }
  return out;
}

async function pathProbe(targetPath, { baseDir, writable = false } = {}) {
  const result = {
    path: baseDir ? toPosixRelative(baseDir, targetPath) : targetPath,
    absolutePath: targetPath,
    exists: false,
    type: 'missing',
    writable: null,
    error: null,
  };

  try {
    const stat = await fsp.stat(targetPath);
    result.exists = true;
    result.type = stat.isDirectory() ? 'directory' : stat.isFile() ? 'file' : 'other';
    result.sizeBytes = stat.isFile() ? stat.size : undefined;
    result.mtime = stat.mtime.toISOString();
  } catch (error) {
    result.error = error.code || error.message || String(error);
    return result;
  }

  if (writable && result.type === 'directory') {
    const probeFile = path.join(targetPath, `.diagnostics-write-probe-${process.pid}-${Date.now()}`);
    try {
      await fsp.writeFile(probeFile, 'ok');
      await fsp.unlink(probeFile);
      result.writable = true;
    } catch (error) {
      result.writable = false;
      result.error = error.code || error.message || String(error);
    }
  }

  return result;
}

async function collectFilesystem(config) {
  const baseDir = config.projectDir || process.cwd();
  const probes = [];
  const add = async (name, targetPath, writable = false) => {
    probes.push([name, await pathProbe(targetPath, { baseDir, writable })]);
  };

  await add('projectDir', baseDir);
  await add('publicDir', config.publicDir || path.join(baseDir, 'public'));
  await add('uploadsDir', config.uploadsDir || path.join(baseDir, 'uploads'), true);
  await add('outputsDir', config.outputsDir || path.join(baseDir, 'outputs'), true);
  await add('assetsDir', path.join(baseDir, 'assets'));
  await add('star2', path.join(baseDir, 'assets', 'star2.png'));
  await add('packageLock', path.join(baseDir, 'package-lock.json'));

  const dockerFiles = [
    'Dockerfile',
    'docker-compose.yml',
    'docker-compose.gpu.yml',
    'docker-compose.models.yml',
    'docker-compose.offline.yml',
  ];
  for (const file of dockerFiles) {
    await add(file, path.join(baseDir, file));
  }

  return Object.fromEntries(probes);
}

async function collectJobs(config, limit = DEFAULT_JOB_LIMIT) {
  const outputsDir = config.outputsDir || path.join(config.projectDir || process.cwd(), 'outputs');
  const summary = {
    outputsDir,
    totalJobDirs: 0,
    statusCounts: {},
    recent: [],
    error: null,
  };

  let entries = [];
  try {
    entries = await fsp.readdir(outputsDir, { withFileTypes: true });
  } catch (error) {
    summary.error = error.code || error.message || String(error);
    return summary;
  }

  const jobs = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('_')) continue;
    const jobDir = path.join(outputsDir, entry.name);
    const jobPath = path.join(jobDir, 'job.json');
    const stat = await fsp.stat(jobDir).catch(() => null);
    const job = readJsonIfExists(jobPath) || {};
    const status = job.status || 'unknown';
    summary.statusCounts[status] = (summary.statusCounts[status] || 0) + 1;
    jobs.push({
      requestId: job.requestId || entry.name,
      status,
      stage: job.stage || null,
      percent: Number.isFinite(job.percent) ? job.percent : null,
      message: job.message || '',
      updatedAt: job.updatedAt || job.completedAt || job.startedAt || stat?.mtime?.toISOString() || null,
      hasOutputPath: Boolean(job.outputPath),
    });
  }

  summary.totalJobDirs = jobs.length;
  summary.recent = jobs
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    .slice(0, limit);
  return summary;
}

function collectPackage(baseDir) {
  const pkgPath = path.join(baseDir, 'package.json');
  const pkg = readJsonIfExists(pkgPath) || {};
  return {
    name: pkg.name || null,
    version: pkg.version || null,
    private: Boolean(pkg.private),
    engines: pkg.engines || {},
    packageManager: pkg.packageManager || null,
    dependencies: Object.keys(pkg.dependencies || {}).sort(),
    scripts: Object.keys(pkg.scripts || {}).sort(),
  };
}

function collectGit(baseDir) {
  const run = (args) => {
    const result = spawnSync('git', args, { cwd: baseDir, encoding: 'utf8', timeout: 1500 });
    if (result.status !== 0) return null;
    return String(result.stdout || '').trim() || null;
  };
  return {
    available: Boolean(run(['rev-parse', '--is-inside-work-tree'])),
    branch: run(['rev-parse', '--abbrev-ref', 'HEAD']),
    commit: run(['rev-parse', '--short', 'HEAD']),
    dirty: run(['status', '--porcelain']) ? true : false,
  };
}

function collectPythonVersion(pythonBin) {
  if (!pythonBin) return { configuredBin: '', available: false, version: null, error: 'not_configured' };
  const result = spawnSync(pythonBin, ['--version'], { encoding: 'utf8', timeout: 2000 });
  const version = String(result.stdout || result.stderr || '').trim();
  return {
    configuredBin: pythonBin,
    available: result.status === 0,
    version: result.status === 0 ? version : null,
    error: result.status === 0 ? null : (result.error?.code || result.stderr || result.stdout || `exit_${result.status}`),
  };
}

function buildWarnings({ safeConfig, filesystem, jobs, runtime, envPresence }) {
  const warnings = [];
  const multiUser = safeConfig?.multiUser || {};
  const admin = safeConfig?.adminEndpoints || {};

  if (envPresence.MULTI_USER_SESSION_SECRET !== '(set)') {
    warnings.push('MULTI_USER_SESSION_SECRET is not explicitly set; set a stable secret for local/intranet deployments.');
  }
  if (admin.enabled !== false && admin.localOnly === false && admin.apiToken !== '(set)') {
    warnings.push('Admin endpoints are not local-only and ADMIN_API_TOKEN is not set.');
  }
  if (multiUser.trustQueryIdentity === true || multiUser.trustBodyIdentity === true) {
    warnings.push('Query/body identity trust is enabled; keep it disabled outside controlled legacy tests.');
  }
  if (safeConfig?.debugSaveArtifacts === true && process.env.NODE_ENV === 'production') {
    warnings.push('DEBUG_SAVE_ARTIFACTS is enabled in production mode.');
  }
  if (!String(runtime.node || '').startsWith('v20.')) {
    warnings.push(`Current Node runtime is ${runtime.node}; project contract requires Node 20.x.`);
  }

  for (const [name, probe] of Object.entries(filesystem || {})) {
    if (!probe.exists) warnings.push(`Required path is missing: ${name} (${probe.path}).`);
    if (probe.writable === false) warnings.push(`Directory is not writable: ${name} (${probe.path}).`);
  }

  if (jobs?.statusCounts?.failed) {
    warnings.push(`There are ${jobs.statusCounts.failed} failed job(s) in outputs.`);
  }

  return warnings;
}

async function collectDiagnostics(options = {}) {
  const loaded = options.config && options.safeConfig ? null : require('../config');
  const config = options.config || loaded.CONFIG;
  const safeConfig = options.safeConfig || loaded.getSafeRuntimeConfig();
  const baseDir = config.projectDir || process.cwd();
  const envPresence = redactEnvPresence(options.env || process.env);
  const runtime = {
    node: process.version,
    npmUserAgent: process.env.npm_config_user_agent || null,
    platform: process.platform,
    arch: process.arch,
    pid: process.pid,
    hostname: os.hostname(),
    cpus: os.cpus()?.length || null,
    memoryTotalBytes: os.totalmem(),
    memoryFreeBytes: os.freemem(),
    python: options.checkPython === false ? null : collectPythonVersion(config.rag?.pythonBin),
  };

  const filesystem = await collectFilesystem(config);
  const jobs = await collectJobs(config, options.jobLimit || DEFAULT_JOB_LIMIT);
  const packageInfo = collectPackage(baseDir);
  const git = collectGit(baseDir);

  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    project: {
      baseDir,
      package: packageInfo,
      git,
    },
    runtime,
    config: safeConfig,
    envPresence,
    filesystem,
    jobs,
  };
  report.warnings = buildWarnings({ safeConfig, filesystem, jobs, runtime, envPresence });
  return report;
}

async function writeDiagnosticsReport(report, outputDir) {
  const diagnosticsDir = outputDir || path.join(report.project.baseDir, 'outputs', '_diagnostics');
  await fsp.mkdir(diagnosticsDir, { recursive: true });
  const filePath = path.join(diagnosticsDir, `diagnostics-${isoForFilename(new Date(report.generatedAt))}.json`);
  await fsp.writeFile(filePath, JSON.stringify(report, null, 2) + '\n');
  return filePath;
}

async function main(argv = process.argv.slice(2)) {
  const stdoutOnly = argv.includes('--stdout');
  const noWrite = argv.includes('--no-write');
  const report = await collectDiagnostics();

  if (stdoutOnly) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    return;
  }

  let filePath = null;
  if (!noWrite) {
    filePath = await writeDiagnosticsReport(report);
  }

  const summary = {
    ok: true,
    file: filePath,
    warnings: report.warnings.length,
    node: report.runtime.node,
    jobs: report.jobs.statusCounts,
  };
  console.log(`diagnostics: ok${filePath ? ` -> ${filePath}` : ''}`);
  if (summary.warnings) {
    console.log(`diagnostics: ${summary.warnings} warning(s)`);
    for (const warning of report.warnings) console.log(`warning: ${warning}`);
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`diagnostics: failed: ${error?.message || error}`);
    process.exit(1);
  });
}

module.exports = {
  collectDiagnostics,
  writeDiagnosticsReport,
  redactEnvPresence,
  buildWarnings,
  collectJobs,
  pathProbe,
};
