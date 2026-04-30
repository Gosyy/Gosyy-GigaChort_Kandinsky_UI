#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_ALLOWED_INSTALL_SCRIPTS = new Set(['sharp']);
const PACKAGE_LOCK = 'package-lock.json';
const PACKAGE_JSON = 'package.json';
const PYTHON_REQUIREMENT_FILES = [
  'requirements-rag.txt',
  path.join('image_service', 'requirements.txt'),
  path.join('image_service', 'requirements-kandinsky.txt'),
];
const DOCKER_FILES = [
  'Dockerfile',
  path.join('image_service', 'Dockerfile'),
];

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function add(result, level, code, message, detail = {}) {
  result[level === 'error' ? 'errors' : 'warnings'].push({ code, message, ...detail });
}

function normalizeDependencyMap(value) {
  return value && typeof value === 'object' ? value : {};
}

function packageNameFromNodeModulesPath(packagePath) {
  const marker = 'node_modules/';
  const index = packagePath.lastIndexOf(marker);
  if (index === -1) return packagePath;
  const tail = packagePath.slice(index + marker.length);
  const parts = tail.split('/').filter(Boolean);
  if (!parts.length) return packagePath;
  if (parts[0].startsWith('@') && parts.length >= 2) return `${parts[0]}/${parts[1]}`;
  return parts[0];
}

function hasForbiddenDependencySpecifier(spec) {
  if (typeof spec !== 'string') return false;
  return /^(git\+|git:|ssh:|http:|https:|file:|link:)/i.test(spec) || /github\.com|gitlab\.com|bitbucket\.org/i.test(spec);
}

function checkPackageFiles(rootDir, result) {
  const packageJsonPath = path.join(rootDir, PACKAGE_JSON);
  const lockPath = path.join(rootDir, PACKAGE_LOCK);

  if (!fs.existsSync(packageJsonPath)) {
    add(result, 'error', 'package_json_missing', `${PACKAGE_JSON} is missing`);
    return;
  }
  if (!fs.existsSync(lockPath)) {
    add(result, 'error', 'package_lock_missing', `${PACKAGE_LOCK} is missing; use npm ci with a committed lockfile`);
    return;
  }

  const packageJson = readJson(packageJsonPath);
  const lock = readJson(lockPath);
  result.summary.packageName = packageJson.name || null;
  result.summary.lockfileVersion = lock.lockfileVersion || null;

  if (packageJson.packageManager && !/^npm@10(\.|$)/.test(packageJson.packageManager)) {
    add(result, 'warning', 'package_manager_mismatch', `packageManager is ${packageJson.packageManager}; expected npm@10.x`);
  }
  if (!lock.lockfileVersion || lock.lockfileVersion < 3) {
    add(result, 'error', 'lockfile_version_old', `${PACKAGE_LOCK} must use lockfileVersion >= 3 for npm 10 reproducibility`, {
      lockfileVersion: lock.lockfileVersion || null,
    });
  }
  if (!lock.packages || typeof lock.packages !== 'object') {
    add(result, 'error', 'lockfile_packages_missing', `${PACKAGE_LOCK} is missing packages metadata`);
    return;
  }

  const declared = normalizeDependencyMap(packageJson.dependencies);
  const lockRoot = lock.packages[''] || {};
  const lockedRootDeps = normalizeDependencyMap(lockRoot.dependencies);
  result.summary.nodeDirectDependencies = Object.keys(declared).sort();
  result.summary.nodePackageCount = Math.max(0, Object.keys(lock.packages).length - 1);

  for (const [name, spec] of Object.entries(declared)) {
    if (hasForbiddenDependencySpecifier(spec)) {
      add(result, 'error', 'forbidden_dependency_specifier', `dependency ${name} uses a non-registry specifier`, { dependency: name, spec });
    }
    if (!(name in lockedRootDeps)) {
      add(result, 'error', 'dependency_missing_from_lock_root', `dependency ${name} is missing from package-lock root dependencies`, { dependency: name });
    }
    if (!lock.packages[`node_modules/${name}`]) {
      add(result, 'error', 'dependency_missing_package_metadata', `dependency ${name} is missing node_modules metadata in package-lock`, { dependency: name });
    }
  }

  for (const name of Object.keys(lockedRootDeps)) {
    if (!(name in declared)) {
      add(result, 'warning', 'lock_root_extra_dependency', `package-lock root dependency ${name} is not declared in package.json`, { dependency: name });
    }
  }

  for (const [packagePath, metadata] of Object.entries(lock.packages)) {
    if (!packagePath) continue;
    const packageName = packageNameFromNodeModulesPath(packagePath);
    const resolved = metadata && metadata.resolved;

    if (resolved) {
      if (/^http:/i.test(resolved)) {
        add(result, 'error', 'insecure_resolved_url', `package ${packageName} resolves over plain HTTP`, { packagePath, resolved });
      }
      if (/^(git\+|git:|ssh:|file:|link:)/i.test(resolved) || /github\.com|gitlab\.com|bitbucket\.org/i.test(resolved)) {
        add(result, 'error', 'non_registry_resolved_url', `package ${packageName} resolves outside the npm tarball registry`, { packagePath, resolved });
      }
      if (/^https:/i.test(resolved) && !/^https:\/\/registry\.npmjs\.org\//i.test(resolved)) {
        add(result, 'warning', 'non_default_registry_url', `package ${packageName} resolves from a non-default registry`, { packagePath, resolved });
      }
      if (/\.tgz($|[?#])/i.test(resolved) && !metadata.integrity) {
        add(result, 'error', 'missing_integrity', `package ${packageName} is missing integrity metadata`, { packagePath, resolved });
      }
    }

    if (metadata && metadata.hasInstallScript && !DEFAULT_ALLOWED_INSTALL_SCRIPTS.has(packageName)) {
      add(result, 'error', 'unapproved_install_script', `package ${packageName} has an install script and is not allowlisted`, { packagePath, packageName });
    }
  }
}

function parseRequirementLine(line) {
  const cleaned = line.trim();
  if (!cleaned || cleaned.startsWith('#')) return null;
  const withoutComment = cleaned.split(/\s+#/)[0].trim();
  if (!withoutComment) return null;
  return withoutComment;
}

function requirementHasUpperBound(spec) {
  return /<\s*[^=]/.test(spec) || /~=/.test(spec) || /==/.test(spec) || /===/.test(spec);
}

function requirementHasLowerBound(spec) {
  return />=|==|===|~=/.test(spec);
}

function checkPythonRequirements(rootDir, result) {
  result.summary.pythonRequirementFiles = [];

  for (const relativePath of PYTHON_REQUIREMENT_FILES) {
    const filePath = path.join(rootDir, relativePath);
    if (!fs.existsSync(filePath)) continue;
    result.summary.pythonRequirementFiles.push(relativePath);
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);

    lines.forEach((line, index) => {
      const spec = parseRequirementLine(line);
      if (!spec) return;
      const detail = { file: relativePath, line: index + 1, spec };

      if (/^(-e\s+|--editable\s+)/i.test(spec)) {
        add(result, 'error', 'editable_python_requirement', `${relativePath}:${index + 1} uses editable install`, detail);
        return;
      }
      if (/^(git\+|http:|https:|ssh:|file:)/i.test(spec) || /github\.com|gitlab\.com|bitbucket\.org/i.test(spec)) {
        add(result, 'error', 'direct_python_requirement_url', `${relativePath}:${index + 1} uses a direct URL requirement`, detail);
        return;
      }
      if (/^[A-Za-z0-9_.-]+(\[[^\]]+\])?$/.test(spec)) {
        add(result, 'warning', 'unbounded_python_requirement', `${relativePath}:${index + 1} is unpinned and unbounded`, detail);
        return;
      }
      if (!requirementHasLowerBound(spec)) {
        add(result, 'warning', 'python_requirement_missing_lower_bound', `${relativePath}:${index + 1} has no lower bound`, detail);
      }
      if (!requirementHasUpperBound(spec)) {
        add(result, 'warning', 'python_requirement_missing_upper_bound', `${relativePath}:${index + 1} has no upper bound`, detail);
      }
    });
  }
}

function checkDockerBaseImages(rootDir, result) {
  result.summary.dockerFiles = [];

  for (const relativePath of DOCKER_FILES) {
    const filePath = path.join(rootDir, relativePath);
    if (!fs.existsSync(filePath)) continue;
    result.summary.dockerFiles.push(relativePath);
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    lines.forEach((line, index) => {
      const match = line.match(/^\s*FROM\s+([^\s]+)(?:\s+AS\s+\S+)?\s*$/i);
      if (!match) return;
      const image = match[1];
      if (/:latest(?:$|@)/i.test(image) || !/[:@]/.test(image)) {
        add(result, 'warning', 'floating_docker_base_image', `${relativePath}:${index + 1} uses a floating Docker base image`, {
          file: relativePath,
          line: index + 1,
          image,
        });
      }
    });
  }
}

function analyzeProject(rootDir, options = {}) {
  const result = {
    ok: true,
    rootDir: path.resolve(rootDir),
    strict: Boolean(options.strict),
    generatedAt: new Date().toISOString(),
    summary: {},
    warnings: [],
    errors: [],
  };

  checkPackageFiles(rootDir, result);
  checkPythonRequirements(rootDir, result);
  checkDockerBaseImages(rootDir, result);

  if (options.strict) {
    for (const warning of result.warnings) {
      result.errors.push({ ...warning, code: `strict_${warning.code}` });
    }
  }

  result.ok = result.errors.length === 0;
  return result;
}

function parseArgs(argv) {
  const args = new Set(argv);
  return {
    strict: args.has('--strict'),
    stdout: args.has('--stdout') || args.has('--json'),
  };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const result = analyzeProject(process.cwd(), options);

  if (options.stdout) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    for (const warning of result.warnings) {
      console.warn(`warning: ${warning.message}`);
    }
    for (const error of result.errors) {
      console.error(`error: ${error.message}`);
    }
    const suffix = result.warnings.length ? ` with ${result.warnings.length} warning(s)` : '';
    if (result.ok) console.log(`dependency-hygiene: ok${suffix}`);
  }

  if (!result.ok) process.exit(1);
}

if (require.main === module) {
  main();
}

module.exports = {
  analyzeProject,
  parseRequirementLine,
  packageNameFromNodeModulesPath,
};
