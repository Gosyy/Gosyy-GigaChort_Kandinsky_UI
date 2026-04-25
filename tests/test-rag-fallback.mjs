import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { retrieveRelevantChunks } = require('../rag.js');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gigaglavk-rag-test-'));
const sourcePath = path.join(tempDir, 'doc.txt');
fs.writeFileSync(sourcePath, 'Риски проекта включают задержки поставок, нехватку бюджета и ограничения по ресурсам. Для снижения риска нужен контроль сроков и резерв по бюджету.', 'utf8');

const result = await retrieveRelevantChunks('риски проекта и ограничения', [sourcePath], {
  embeddingProvider: 'sentence_transformers',
  pythonBin: 'python3_missing_for_test',
  maxChunks: 4,
  mode: 'auto',
});

assert.strictEqual(result.backend, 'keyword-fallback');
assert.ok(result.context.includes('Риски проекта'));
assert.ok(result.fallbackReason);
assert.ok(result.totalChunks >= 1);
assert.ok(result.selectedChunks >= 1);
fs.rmSync(tempDir, { recursive: true, force: true });
console.log('test-rag-fallback: ok');
