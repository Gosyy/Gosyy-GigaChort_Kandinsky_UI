const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { CONFIG } = require('./config');

const LEVELS = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

function normalizeLevel(level) {
  const candidate = String(level || '').toLowerCase();
  return LEVELS[candidate] ? candidate : 'info';
}

const activeLevel = normalizeLevel(CONFIG.logLevel || process.env.LOG_LEVEL || 'info');

function shouldLog(level) {
  return LEVELS[normalizeLevel(level)] >= LEVELS[activeLevel];
}

function safeSerialize(value) {
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      stack: value.stack,
    };
  }
  if (Array.isArray(value)) return value.map(safeSerialize);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [key, val] of Object.entries(value)) out[key] = safeSerialize(val);
  return out;
}

function createLogger(defaultContext = {}) {
  const baseContext = safeSerialize(defaultContext || {});

  function log(level, message, extra = {}) {
    const normalizedLevel = normalizeLevel(level);
    if (!shouldLog(normalizedLevel)) return;
    const payload = {
      ts: new Date().toISOString(),
      level: normalizedLevel,
      message: String(message || ''),
      ...baseContext,
      ...safeSerialize(extra || {}),
    };
    const line = JSON.stringify(payload);
    if (normalizedLevel === 'error') console.error(line);
    else if (normalizedLevel === 'warn') console.warn(line);
    else console.log(line);
  }

  return {
    child(extra = {}) {
      return createLogger({ ...baseContext, ...safeSerialize(extra) });
    },
    debug(message, extra) { log('debug', message, extra); },
    info(message, extra) { log('info', message, extra); },
    warn(message, extra) { log('warn', message, extra); },
    error(message, extra) { log('error', message, extra); },
  };
}

async function writeJsonFile(filepath, data) {
  await fsp.mkdir(path.dirname(filepath), { recursive: true });
  await fsp.writeFile(filepath, JSON.stringify(safeSerialize(data), null, 2), 'utf8');
  return filepath;
}

async function appendTextFile(filepath, text) {
  await fsp.mkdir(path.dirname(filepath), { recursive: true });
  await fsp.appendFile(filepath, String(text || ''), 'utf8');
  return filepath;
}

module.exports = {
  createLogger,
  writeJsonFile,
  appendTextFile,
  normalizeLevel,
};
