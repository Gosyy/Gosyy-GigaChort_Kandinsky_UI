import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { selectInputFiles, applyDocumentTextPolicy, limitDocumentChunks } = require('../rag-policy.js');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gigaglavk-rag-policy-'));
const small = path.join(tempDir, 'small.txt');
const big = path.join(tempDir, 'big.txt');
fs.writeFileSync(small, 'ok', 'utf8');
fs.writeFileSync(big, 'x'.repeat(256), 'utf8');

const selected = await selectInputFiles([small, big], { maxDocuments: 5, maxFileBytes: 100 });
assert.strictEqual(selected.accepted.length, 1);
assert.strictEqual(selected.skipped.length, 1);
assert.strictEqual(selected.skipped[0].reasonCode, 'file_skipped_too_large');

const trimmed = applyDocumentTextPolicy('abcdef', { maxDocumentChars: 4 });
assert.strictEqual(trimmed.text, 'abcd');
assert.strictEqual(trimmed.reasonCode, 'document_trimmed_max_chars');

const limited = limitDocumentChunks(['a', 'b', 'c'], { maxChunksPerDocument: 2 });
assert.strictEqual(limited.chunks.length, 2);
assert.strictEqual(limited.trimmed, 1);

fs.rmSync(tempDir, { recursive: true, force: true });
console.log('test-rag-policy: ok');
