#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const args = new Set(process.argv.slice(2));
const nodeOnly = args.has('--node-only');
const skipPython = args.has('--skip-python') || nodeOnly;
const allowUnsupportedNode = process.env.GIGACHORT_ALLOW_UNSUPPORTED_NODE === '1';

function fail(message) {
  console.error(`runtime-check: ${message}`);
  process.exit(1);
}

function readText(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8').trim();
}

function parseMajor(versionText) {
  const match = String(versionText).match(/v?(\d+)/);
  return match ? Number(match[1]) : NaN;
}

function parsePythonVersion(output) {
  const match = String(output).match(/Python\s+(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    text: match[0],
  };
}

function commandOutput(command, commandArgs) {
  return execFileSync(command, commandArgs, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function requireFileValue(relativePath, expected) {
  const actual = readText(relativePath);
  if (actual !== expected) {
    fail(`${relativePath} must be ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function checkVersionContractFiles() {
  requireFileValue('.nvmrc', '20');
  requireFileValue('.node-version', '20');
  requireFileValue('.python-version', '3.10');

  const pkg = JSON.parse(readText('package.json'));
  if (!pkg.engines || pkg.engines.node !== '>=20 <21') {
    fail('package.json engines.node must be ">=20 <21"');
  }
  if (pkg.packageManager !== 'npm@10') {
    fail('package.json packageManager must be "npm@10"');
  }
}

function checkNodeRuntime() {
  const nodeMajor = parseMajor(process.version);
  if (nodeMajor !== 20) {
    const hint = 'Run: nvm install 20 && nvm use 20 && npm ci';
    if (allowUnsupportedNode) {
      console.warn(`runtime-check: warning: unsupported Node ${process.version}; expected Node 20.x. ${hint}`);
    } else {
      fail(`unsupported Node ${process.version}; expected Node 20.x. ${hint}`);
    }
  }

  let npmVersion;
  try {
    npmVersion = commandOutput('npm', ['--version']);
  } catch (error) {
    fail(`npm is unavailable: ${error.message}`);
  }
  if (parseMajor(npmVersion) !== 10) {
    fail(`unsupported npm ${npmVersion}; expected npm 10.x bundled with Node 20.x`);
  }
}

function findPythonCommand() {
  const candidates = [];
  if (process.env.PYTHON_BIN) candidates.push(process.env.PYTHON_BIN);
  if (process.env.VIRTUAL_ENV) candidates.push('python');
  candidates.push('python3.10', 'python3', 'python');

  for (const command of candidates) {
    try {
      const output = commandOutput(command, ['--version']);
      const parsed = parsePythonVersion(output);
      if (parsed) return { command, parsed };
    } catch (_error) {
      // Try the next candidate.
    }
  }
  return null;
}

function checkPythonRuntime() {
  const found = findPythonCommand();
  if (!found) {
    fail('Python is unavailable. Create and activate Python 3.10 venv: python3.10 -m venv .venv && source .venv/bin/activate');
  }
  const { command, parsed } = found;
  if (parsed.major !== 3 || parsed.minor !== 10) {
    fail(`unsupported ${parsed.text} from ${command}; expected Python 3.10.x`);
  }
}

checkVersionContractFiles();
checkNodeRuntime();
if (!skipPython) {
  checkPythonRuntime();
}
console.log(skipPython ? 'runtime-check: node ok' : 'runtime-check: node and python ok');
