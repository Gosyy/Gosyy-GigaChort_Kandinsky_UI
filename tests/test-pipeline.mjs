import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.cwd());
const nodeModulesRoot = path.join(root, 'node_modules');
const pptxModuleDir = path.join(nodeModulesRoot, 'pptxgenjs');
const hasInstalledPptx = fs.existsSync(path.join(pptxModuleDir, 'package.json'))
  || fs.existsSync(path.join(pptxModuleDir, 'dist'));
let createdStubModule = false;

if (!hasInstalledPptx) {
  fs.mkdirSync(pptxModuleDir, { recursive: true });
  fs.writeFileSync(path.join(pptxModuleDir, 'index.js'), `
const fs = require('fs');
module.exports = function PptxGenJS() {
  const deck = {
    defineLayout() {},
    addSlide() { return { addImage() {}, addText() {}, addShape() {} }; },
    writeFile({ fileName }) { fs.writeFileSync(fileName, 'stub-pptx'); return Promise.resolve(); },
  };
  return deck;
};
`, 'utf8');
  createdStubModule = true;
}

const responses = [
  { cover: { title: 'Тестовая тема', year: '2026', month: 'АПРЕЛЬ', additionalInfo: 'Поле', position: 'Должность', author: 'Автор' }, outline: [{ id: 'slide_1', type: 'content', header: 'Риски', title: 'Риски проекта', purpose: 'Показать риски', ragQuery: 'риски проекта', keyPoints: ['Риск 1', 'Риск 2', 'Риск 3'] }] },
  { type: 'content', header: 'Риски', title: 'Риски проекта', lead: 'Подробный разбор ключевых рисков проекта для принятия решений.', bullets: ['Вероятность', 'Влияние', 'Меры снижения'], note: 'Риски требуют постоянного контроля и корректирующих действий.' },
  { cover: { title: 'Тестовая тема', year: '2026', month: 'АПРЕЛЬ', additionalInfo: 'Поле', position: 'Должность', author: 'Автор' }, slides: [
    { type: 'content', header: 'Риски', title: 'Риски проекта', lead: 'Подробный разбор ключевых рисков проекта для принятия решений.', bullets: ['Вероятность', 'Влияние', 'Меры снижения'], note: 'Риски требуют постоянного контроля и корректирующих действий.' },
    { type: 'closing', title: 'ДОКЛАД ЗАКОНЧИЛ' },
  ] },
];
let idx = 0;
global.fetch = async () => ({
  ok: true,
  status: 200,
  text: async () => JSON.stringify({ choices: [{ message: { content: JSON.stringify(responses[idx++]) } }] }),
});

const progresses = [];
const mod = await import('../generate-from-topic.mjs');
const out = path.join(root, 'outputs', `pipeline-test-${Date.now()}.pptx`);
const result = await mod.generatePresentationFromTopic({
  topic: 'Тестовая тема',
  totalSlides: 3,
  useRag: false,
  outputPath: out,
  position: 'Должность',
  author: 'Автор',
  additionalInfo: 'Поле',
  requiredSections: ['риски и ограничения'],
  onProgress: (item) => progresses.push(item),
});

assert.ok(fs.existsSync(result.jsonPath));
assert.ok(fs.existsSync(result.outputPath));
assert.ok(progresses.some((item) => item.stage === 'outline_generation'));
assert.ok(progresses.some((item) => item.stage === 'slide_generation'));
assert.ok(progresses.some((item) => item.stage === 'done'));
fs.rmSync(path.dirname(result.outputPath), { recursive: true, force: true });
if (createdStubModule) {
  fs.rmSync(pptxModuleDir, { recursive: true, force: true });
  try {
    if (fs.existsSync(nodeModulesRoot) && fs.readdirSync(nodeModulesRoot).length === 0) {
      fs.rmSync(nodeModulesRoot, { recursive: true, force: true });
    }
  } catch {
    // noop cleanup guard
  }
}
assert.ok(fs.existsSync(nodeModulesRoot), 'node_modules should remain after pipeline test');
console.log('NODE_MODULES_PRESENT');
console.log('test-pipeline: ok');
