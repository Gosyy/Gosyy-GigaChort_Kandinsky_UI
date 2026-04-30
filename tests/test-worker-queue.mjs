import assert from 'node:assert';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const appPort = 8095;
const llmPort = 18095;
const baseUrl = `http://127.0.0.1:${appPort}`;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const outlinePayload = {
  cover: { title: 'Тест очереди', year: '2026', month: 'АПРЕЛЬ', additionalInfo: 'Экз. №1', position: 'Руководитель', author: 'Иванов И.И.' },
  outline: [{ id: 'slide_1', type: 'content', header: 'Риски', title: 'Риски проекта', purpose: 'Показать риски', ragQuery: 'риски проекта', keyPoints: ['Сроки', 'Бюджет', 'Ресурсы'] }],
};
const slidePayload = { type: 'content', header: 'Риски', title: 'Риски проекта', lead: 'Подробный разбор ключевых рисков проекта для принятия управленческих решений.', bullets: ['Задержка сроков', 'Ограничения бюджета', 'Дефицит ресурсов'], note: 'Требуется еженедельный мониторинг рисков и план корректирующих действий.' };
const editorialPayload = { cover: outlinePayload.cover, slides: [slidePayload, { type: 'closing', title: 'ДОКЛАД ЗАКОНЧИЛ' }] };
let callCount = 0;

const llmServer = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  callCount += 1;
  const phase = ((callCount - 1) % 3) + 1;
  const payload = phase === 1 ? outlinePayload : phase === 2 ? slidePayload : editorialPayload;
  const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] });
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(body);
});
llmServer.listen(llmPort);
await once(llmServer, 'listening');

const serverLog = path.join(root, 'tests', 'worker-queue-server.log');
const appProc = spawn(process.execPath, ['server.js'], {
  cwd: root,
  env: {
    ...process.env,
    PORT: String(appPort),
    LLM_BASE_URL: `http://127.0.0.1:${llmPort}`,
    LLM_CHAT_PATH: '/chat/completions',
    LLM_PROTOCOL: 'openai',
    LLM_VERIFY_SSL: 'true',
    OUTPUT_DIR: path.join(root, 'outputs', 'queue-test-outputs'),
    UPLOAD_DIR: path.join(root, 'uploads', 'queue-test-uploads'),
    GENERATION_WORKER_CONCURRENCY: '1',
    DEBUG_SAVE_ARTIFACTS: 'false',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const logStream = fs.createWriteStream(serverLog, { flags: 'w' });
appProc.stdout.pipe(logStream);
appProc.stderr.pipe(logStream);

async function waitForHealth() {
  const started = Date.now();
  while (Date.now() - started < 15000) {
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch {}
    await sleep(200);
  }
  throw new Error('server health timeout');
}

async function startJob(topic, userId) {
  const form = new FormData();
  form.set('topic', topic);
  form.set('request', topic);
  form.set('useRag', 'false');
  form.set('requiredSections', 'риски и ограничения');
  form.set('position', 'Руководитель');
  form.set('author', 'Иванов И.И.');
  form.set('additionalInfo', 'Экз. №1');
  const response = await fetch(`${baseUrl}/api/generate`, { method: 'POST', body: form });
  const cookie = response.headers.get('set-cookie')?.split(';')[0] || '';
  const data = await response.json();
  assert.ok(data.ok, JSON.stringify(data));
  assert.ok(cookie, 'server should issue a signed session cookie for the job owner');
  return { ...data, cookie };
}

async function getStatus(statusUrl, cookie) {
  const response = await fetch(`${baseUrl}${statusUrl}`, { headers: { cookie } });
  return response.json();
}

async function waitForDone(statusUrl, cookie, seen = []) {
  const started = Date.now();
  while (Date.now() - started < 30000) {
    const data = await getStatus(statusUrl, cookie);
    seen.push(data);
    if (data.status === 'completed') return data;
    if (data.status === 'failed') throw new Error(data.message || data.error || 'job failed');
    await sleep(250);
  }
  throw new Error('job timeout');
}

try {
  await waitForHealth();
  const first = await startJob('Первая тестовая презентация', 'queue-user-1');
  const second = await startJob('Вторая тестовая презентация', 'queue-user-2');

  const secondSeen = [];
  const [firstDone, secondDone] = await Promise.all([
    waitForDone(first.statusUrl, first.cookie),
    waitForDone(second.statusUrl, second.cookie, secondSeen),
  ]);

  assert.strictEqual(firstDone.status, 'completed');
  assert.strictEqual(secondDone.status, 'completed');
  assert.ok(secondSeen.some((item) => item.status === 'queued' || item.queuePosition >= 1), 'second job should be queued at least once');
  assert.strictEqual(firstDone.progressMode, 'exact_units');
  assert.ok(typeof firstDone.completedUnits === 'number');
  assert.ok(typeof firstDone.totalUnits === 'number');
  assert.ok(firstDone.completedUnits === firstDone.totalUnits);
  assert.ok(fs.existsSync(firstDone.outputPath));
  assert.ok(fs.existsSync(secondDone.outputPath));
  console.log('test-worker-queue: ok');
} finally {
  appProc.kill('SIGTERM');
  llmServer.close();
  await Promise.race([once(appProc, 'exit').catch(() => {}), sleep(2000)]);
}
