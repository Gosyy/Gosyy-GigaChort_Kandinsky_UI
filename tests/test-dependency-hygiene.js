'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { analyzeProject, packageNameFromNodeModulesPath } = require('../scripts/check-dependency-hygiene');

function copyFile(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function makeFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggc-deps-'));
  const root = path.resolve(__dirname, '..');
  copyFile(path.join(root, 'package.json'), path.join(dir, 'package.json'));
  copyFile(path.join(root, 'package-lock.json'), path.join(dir, 'package-lock.json'));
  copyFile(path.join(root, 'requirements-rag.txt'), path.join(dir, 'requirements-rag.txt'));
  copyFile(path.join(root, 'image_service', 'requirements.txt'), path.join(dir, 'image_service', 'requirements.txt'));
  copyFile(path.join(root, 'image_service', 'requirements-kandinsky.txt'), path.join(dir, 'image_service', 'requirements-kandinsky.txt'));
  copyFile(path.join(root, 'Dockerfile'), path.join(dir, 'Dockerfile'));
  copyFile(path.join(root, 'image_service', 'Dockerfile'), path.join(dir, 'image_service', 'Dockerfile'));
  return dir;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function assertHasCode(result, code) {
  const all = [...result.errors, ...result.warnings];
  assert(all.some((item) => item.code === code), `expected diagnostic code ${code}; got ${all.map((item) => item.code).join(', ')}`);
}

(function testCurrentProjectPasses() {
  const result = analyzeProject(path.resolve(__dirname, '..'));
  assert.strictEqual(result.ok, true, JSON.stringify(result, null, 2));
  assert.deepStrictEqual(result.errors, []);
  assert(result.summary.nodeDirectDependencies.includes('express'));
  assert(result.summary.pythonRequirementFiles.includes('image_service/requirements.txt'));
})();

(function testPackageNameFromNestedNodeModulesPath() {
  assert.strictEqual(packageNameFromNodeModulesPath('node_modules/express'), 'express');
  assert.strictEqual(packageNameFromNodeModulesPath('node_modules/@img/sharp-linux-x64'), '@img/sharp-linux-x64');
  assert.strictEqual(packageNameFromNodeModulesPath('node_modules/a/node_modules/@scope/pkg'), '@scope/pkg');
})();

(function testInsecureResolvedUrlFails() {
  const dir = makeFixture();
  const lockPath = path.join(dir, 'package-lock.json');
  const lock = readJson(lockPath);
  lock.packages['node_modules/express'].resolved = 'http://registry.npmjs.org/express/-/express-4.21.2.tgz';
  writeJson(lockPath, lock);

  const result = analyzeProject(dir);
  assert.strictEqual(result.ok, false);
  assertHasCode(result, 'insecure_resolved_url');
})();

(function testUnapprovedInstallScriptFails() {
  const dir = makeFixture();
  const lockPath = path.join(dir, 'package-lock.json');
  const lock = readJson(lockPath);
  lock.packages['node_modules/express'].hasInstallScript = true;
  writeJson(lockPath, lock);

  const result = analyzeProject(dir);
  assert.strictEqual(result.ok, false);
  assertHasCode(result, 'unapproved_install_script');
})();

(function testUnboundedPythonRequirementWarnsAndStrictFails() {
  const dir = makeFixture();
  fs.writeFileSync(path.join(dir, 'requirements-rag.txt'), 'numpy\n');

  const loose = analyzeProject(dir);
  assert.strictEqual(loose.ok, true);
  assertHasCode(loose, 'unbounded_python_requirement');

  const strict = analyzeProject(dir, { strict: true });
  assert.strictEqual(strict.ok, false);
  assertHasCode(strict, 'strict_unbounded_python_requirement');
})();

(function testFloatingDockerImageWarns() {
  const dir = makeFixture();
  fs.writeFileSync(path.join(dir, 'Dockerfile'), 'FROM node\n');

  const result = analyzeProject(dir);
  assert.strictEqual(result.ok, true);
  assertHasCode(result, 'floating_docker_base_image');
})();

console.log('test-dependency-hygiene: ok');
