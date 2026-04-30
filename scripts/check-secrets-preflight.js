#!/usr/bin/env node
const { CONFIG } = require('../config');

const args = new Set(process.argv.slice(2));
const strict = args.has('--strict')
  || String(process.env.PREFLIGHT_STRICT || '').toLowerCase() === 'true'
  || String(process.env.NODE_ENV || '').toLowerCase() === 'production';
const json = args.has('--json');

function rawEnv(name) {
  return String(process.env[name] || '').trim();
}

function isTruthyEnv(name) {
  return ['1', 'true', 'yes', 'on'].includes(rawEnv(name).toLowerCase());
}

function isPlaceholderSecret(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized) return true;
  return [
    'change-me',
    'changeme',
    'secret',
    'admin',
    'password',
    'token',
    'test',
    'dev',
    'default',
    'replace-me',
    'replace_me',
  ].includes(normalized) || normalized.includes('changeme') || normalized.includes('change_me');
}

function validateSecret(name, value, { minLength = 32 } = {}) {
  const issues = [];
  if (!value) {
    issues.push(`${name} is not set`);
    return issues;
  }
  if (value.length < minLength) issues.push(`${name} must be at least ${minLength} characters long`);
  if (isPlaceholderSecret(value)) issues.push(`${name} looks like a placeholder`);
  return issues;
}

function buildReport() {
  const errors = [];
  const warnings = [];

  const sessionSecret = rawEnv('MULTI_USER_SESSION_SECRET');
  const adminToken = rawEnv('ADMIN_API_TOKEN');
  const multiUserEnabled = CONFIG.multiUser.enabled !== false;
  const ownershipEnabled = CONFIG.multiUser.requireOwnership !== false;
  const adminEndpointsEnabled = CONFIG.adminEndpoints.enabled !== false;
  const adminLocalOnly = CONFIG.adminEndpoints.localOnly !== false;

  if (multiUserEnabled && ownershipEnabled) {
    const sessionIssues = validateSecret('MULTI_USER_SESSION_SECRET', sessionSecret, { minLength: 32 });
    if (sessionIssues.length) {
      const message = `${sessionIssues.join('; ')}. Generate one with: openssl rand -hex 32`;
      if (strict) errors.push(message);
      else warnings.push(message);
    }
  }

  if (adminEndpointsEnabled && !adminLocalOnly) {
    const adminIssues = validateSecret('ADMIN_API_TOKEN', adminToken, { minLength: 32 });
    if (adminIssues.length) {
      const message = `${adminIssues.join('; ')}. Non-local admin endpoints require a strong token.`;
      if (strict) errors.push(message);
      else warnings.push(message);
    }
  } else if (adminEndpointsEnabled && adminLocalOnly && !adminToken) {
    warnings.push('ADMIN_API_TOKEN is not set; manual warmup remains loopback-only. Set it for intranet/reverse-proxy access.');
  }

  if (isTruthyEnv('MULTI_USER_TRUST_QUERY_IDENTITY')) {
    const message = 'MULTI_USER_TRUST_QUERY_IDENTITY=true allows user identity override via URL query and should stay false.';
    if (strict) errors.push(message);
    else warnings.push(message);
  }

  if (isTruthyEnv('MULTI_USER_TRUST_BODY_IDENTITY')) {
    const message = 'MULTI_USER_TRUST_BODY_IDENTITY=true allows user identity override via request body and should stay false.';
    if (strict) errors.push(message);
    else warnings.push(message);
  }

  if (isTruthyEnv('MULTI_USER_TRUST_PROXY_HEADERS') && !rawEnv('MULTI_USER_SESSION_SECRET')) {
    warnings.push('MULTI_USER_TRUST_PROXY_HEADERS=true is enabled without explicit MULTI_USER_SESSION_SECRET. Set a persistent secret.');
  }

  if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
    if (!CONFIG.multiUser.sessionCookieSecure) {
      warnings.push('MULTI_USER_SESSION_COOKIE_SECURE=false in production. Use true when serving over HTTPS.');
    }
    if (CONFIG.debugSaveArtifacts) {
      warnings.push('DEBUG_SAVE_ARTIFACTS=true in production may retain extra debug artifacts.');
    }
  }

  return {
    ok: errors.length === 0,
    strict,
    errors,
    warnings,
    checked: {
      multiUserEnabled,
      ownershipEnabled,
      adminEndpointsEnabled,
      adminLocalOnly,
      sessionSecretSet: Boolean(sessionSecret),
      adminTokenSet: Boolean(adminToken),
    },
  };
}

function printReport(report) {
  if (json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (report.errors.length) {
    console.error('secrets-preflight: failed');
    for (const error of report.errors) console.error(`error: ${error}`);
  }
  if (report.warnings.length) {
    for (const warning of report.warnings) console.warn(`warning: ${warning}`);
  }
  if (report.ok) {
    const suffix = report.warnings.length ? ` with ${report.warnings.length} warning(s)` : '';
    console.log(`secrets-preflight: ok${suffix}`);
  }
}

if (require.main === module) {
  const report = buildReport();
  printReport(report);
  if (!report.ok) process.exit(1);
}

module.exports = {
  buildReport,
  isPlaceholderSecret,
  validateSecret,
};
