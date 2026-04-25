import assert from 'node:assert';
const mod = await import('../generate-from-topic.mjs');
const { extractLlmText, buildLlmRequestPayload, validateOutline, validateDeck, normalizeCover, isMarketAnalysisRequested, hasUnrequestedMarketText } = mod.__test;

assert.strictEqual(extractLlmText({ choices: [{ message: { content: 'hello' } }] }), 'hello');
assert.strictEqual(extractLlmText({ result: 'world' }), 'world');
assert.strictEqual(extractLlmText({ response: 'alt' }), 'alt');

const payload = buildLlmRequestPayload('', { messages: [] }, { protocol: 'legacy-openai', forceNoTools: true, model: '', baseUrl: '', chatPath: '/chat/completions' });
assert.strictEqual(payload.function_call, 'none');

const outlineIssues = validateOutline([
  { id: 'slide_1', type: 'content', header: 'Риски', title: 'Риски проекта', purpose: 'Показать риски', ragQuery: 'риски проекта' },
], { totalSlides: 3, requiredSections: ['риски и ограничения'] });
assert.deepStrictEqual(outlineIssues, []);

const deckIssues = validateDeck([
  { type: 'content', header: 'Риски', title: 'Риски проекта', lead: 'Подробный разбор рисков проекта для принятия решений.', bullets: ['Вероятность', 'Влияние', 'Меры снижения'], note: 'Риски требуют отдельного контроля и плана реагирования.' },
  { type: 'closing', title: 'ДОКЛАД ЗАКОНЧИЛ' },
], { totalSlides: 3, requiredSections: ['риски и ограничения'] });
assert.deepStrictEqual(deckIssues, []);

const coffeeOptions = { topic: 'Кофе Раф', totalSlides: 4, requiredSections: [] };
assert.strictEqual(isMarketAnalysisRequested(coffeeOptions), false);
assert.strictEqual(hasUnrequestedMarketText('Анализ рынка и конкурентов', coffeeOptions), true);
assert.deepStrictEqual(validateOutline([
  { id: 'slide_1', type: 'content', header: 'Основная часть', title: 'Анализ рынка и конкурентов', purpose: 'Показать рынок', ragQuery: 'рынок кофе раф', keyPoints: ['игроки рынка'] },
  { id: 'slide_2', type: 'content', header: 'Основная часть', title: 'Ключевые особенности', purpose: 'Показать особенности', ragQuery: 'особенности кофе раф', keyPoints: ['вкус', 'состав', 'подача'] },
], coffeeOptions), ['outline_1_unrequested_market_analysis']);
assert.strictEqual(normalizeCover({ title: 'Анализ рынка кофе' }, coffeeOptions).title, 'Кофе Раф');

const marketOptions = { topic: 'Анализ рынка кофе', request: 'Сделай анализ рынка кофе', totalSlides: 3, requiredSections: [] };
assert.strictEqual(isMarketAnalysisRequested(marketOptions), true);
assert.strictEqual(hasUnrequestedMarketText('Анализ рынка и конкурентов', marketOptions), false);

console.log('test-generate-helpers: ok');

import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { __test: ragTest } = require('../rag.js');
assert.strictEqual(ragTest.resolveRagMode({ mode: 'keyword' }), 'keyword');
const trimmed = ragTest.trimMatchesForContext([
  { fileName: 'a.txt', chunkIndex: 0, content: 'Первый полезный фрагмент с рисками проекта и ограничениями по бюджету.', score: 10 },
  { fileName: 'a.txt', chunkIndex: 1, content: 'Второй фрагмент о сроках, ресурсах и корректирующих действиях.', score: 8 },
], { maxContextChars: 90, maxContextChunks: 1 });
assert.strictEqual(trimmed.length, 1);
