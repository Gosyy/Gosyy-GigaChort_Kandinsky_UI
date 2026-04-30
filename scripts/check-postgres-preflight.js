#!/usr/bin/env node
const fs = require('fs');
const net = require('net');
const path = require('path');
const { CONFIG } = require('../config');

const VALID_MODES = new Set(['file', 'postgres']);
const REQUIRED_TABLES = ['app_meta', 'jobs', 'job_events', 'artifacts', 'artifact_sources'];
const REQUIRED_INDEXES = [
  'idx_jobs_owner_created_at',
  'idx_jobs_status_updated_at',
  'idx_job_events_job_created_at',
  'idx_artifacts_owner_created_at',
  'idx_artifacts_job_created_at',
  'idx_artifact_sources_artifact',
];

function redactUrl(rawUrl) {
  if (!rawUrl) return '(empty)';
  try {
    const url = new URL(rawUrl);
    if (url.password) url.password = '***';
    if (url.username) url.username = url.username ? '***' : '';
    return url.toString();
  } catch {
    return '(invalid-url)';
  }
}

function parseArgs(argv = process.argv.slice(2)) {
  return {
    strict: argv.includes('--strict'),
    stdout: argv.includes('--stdout'),
    requirePostgres: argv.includes('--require-postgres'),
    checkConnection: argv.includes('--check-connection'),
  };
}

function readSchema(schemaPath) {
  const absolutePath = path.resolve(schemaPath || path.join(CONFIG.projectDir, 'db', 'schema.sql'));
  if (!fs.existsSync(absolutePath)) {
    return { absolutePath, text: '', exists: false };
  }
  return { absolutePath, text: fs.readFileSync(absolutePath, 'utf8'), exists: true };
}

function inspectSchema(schemaText) {
  const normalized = String(schemaText || '').toLowerCase();
  const tables = REQUIRED_TABLES.map((name) => ({
    name,
    present: new RegExp(`create\\s+table\\s+(if\\s+not\\s+exists\\s+)?${name}\\b`, 'i').test(normalized),
  }));
  const indexes = REQUIRED_INDEXES.map((name) => ({
    name,
    present: new RegExp(`create\\s+index\\s+(if\\s+not\\s+exists\\s+)?${name}\\b`, 'i').test(normalized),
  }));
  return { tables, indexes };
}

function validatePostgresUrl(rawUrl) {
  if (!rawUrl) return { ok: false, reason: 'POSTGRES_URL or DATABASE_URL is required when PERSISTENCE_MODE=postgres.' };
  try {
    const url = new URL(rawUrl);
    if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
      return { ok: false, reason: `Unsupported Postgres URL protocol: ${url.protocol}` };
    }
    if (!url.hostname) return { ok: false, reason: 'Postgres URL hostname is empty.' };
    return { ok: true, url };
  } catch (error) {
    return { ok: false, reason: `Invalid Postgres URL: ${error.message}` };
  }
}

function checkTcpConnection(url, timeoutMs) {
  return new Promise((resolve) => {
    const port = Number(url.port || 5432);
    const socket = net.createConnection({ host: url.hostname, port });
    let settled = false;
    const finish = (ok, reason = '') => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ ok, reason });
    };
    socket.setTimeout(timeoutMs);
    socket.on('connect', () => finish(true));
    socket.on('timeout', () => finish(false, `Timed out connecting to ${url.hostname}:${port}`));
    socket.on('error', (error) => finish(false, error.message));
  });
}

async function runPostgresPreflight(options = {}) {
  const strict = !!options.strict;
  const mode = String(options.mode || CONFIG.persistence.mode || 'file').toLowerCase();
  const postgresUrl = options.postgresUrl !== undefined ? options.postgresUrl : CONFIG.persistence.postgresUrl;
  const schemaPath = options.schemaPath || CONFIG.persistence.postgresSchemaPath;
  const checkConnection = !!options.checkConnection;
  const requirePostgres = !!options.requirePostgres;
  const timeoutMs = Number(options.timeoutMs || CONFIG.persistence.postgresConnectTimeoutMs || 5000);
  const errors = [];
  const warnings = [];

  if (!VALID_MODES.has(mode)) {
    errors.push(`Unsupported PERSISTENCE_MODE=${mode}. Use file or postgres.`);
  }

  const schema = readSchema(schemaPath);
  if (!schema.exists) {
    errors.push(`Postgres schema file is missing: ${schema.absolutePath}`);
  }

  const schemaInspection = inspectSchema(schema.text);
  for (const table of schemaInspection.tables) {
    if (!table.present) errors.push(`Schema is missing required table: ${table.name}`);
  }
  for (const index of schemaInspection.indexes) {
    if (!index.present) errors.push(`Schema is missing required index: ${index.name}`);
  }

  const needsPostgres = mode === 'postgres' || requirePostgres;
  const urlValidation = validatePostgresUrl(postgresUrl);
  if (needsPostgres && !urlValidation.ok) {
    errors.push(urlValidation.reason);
  }
  if (!needsPostgres && postgresUrl && !urlValidation.ok) {
    warnings.push(`POSTGRES_URL is set but invalid and PERSISTENCE_MODE=${mode}: ${urlValidation.reason}`);
  }
  if (!needsPostgres && postgresUrl && urlValidation.ok) {
    warnings.push(`POSTGRES_URL is set but PERSISTENCE_MODE=${mode}; file-backed runtime remains active.`);
  }
  if (urlValidation.ok && urlValidation.url.password && ['postgres', 'password', 'changeme'].includes(urlValidation.url.password.toLowerCase())) {
    warnings.push('Postgres URL uses a weak/default password value. Rotate it before intranet deployment.');
  }

  let connection = { checked: false, ok: null, reason: '' };
  if (checkConnection) {
    if (!urlValidation.ok) {
      errors.push('Cannot run --check-connection without a valid Postgres URL.');
    } else {
      const result = await checkTcpConnection(urlValidation.url, timeoutMs);
      connection = { checked: true, ...result };
      if (!result.ok) {
        const message = `Postgres TCP connection failed: ${result.reason}`;
        if (needsPostgres || strict) errors.push(message);
        else warnings.push(message);
      }
    }
  }

  if (strict && warnings.length) {
    errors.push(...warnings.map((warning) => `strict warning: ${warning}`));
  }

  return {
    ok: errors.length === 0,
    mode,
    schemaPath: schema.absolutePath,
    postgresUrl: redactUrl(postgresUrl),
    postgresUrlSet: !!postgresUrl,
    schema: schemaInspection,
    connection,
    warnings,
    errors,
  };
}

async function main() {
  const args = parseArgs();
  const report = await runPostgresPreflight(args);
  if (args.stdout) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else if (report.ok) {
    console.log(report.warnings.length ? `postgres-preflight: ok with ${report.warnings.length} warning(s)` : 'postgres-preflight: ok');
    for (const warning of report.warnings) console.warn(`warning: ${warning}`);
  } else {
    console.error('postgres-preflight: failed');
    for (const error of report.errors) console.error(`error: ${error}`);
    for (const warning of report.warnings) console.warn(`warning: ${warning}`);
  }
  process.exit(report.ok ? 0 : 1);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`postgres-preflight: failed: ${error.stack || error.message}`);
    process.exit(1);
  });
}

module.exports = {
  REQUIRED_INDEXES,
  REQUIRED_TABLES,
  inspectSchema,
  parseArgs,
  redactUrl,
  runPostgresPreflight,
  validatePostgresUrl,
};
