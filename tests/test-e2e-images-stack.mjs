import assert from 'node:assert';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const appPort = 8098;
const llmPort = 18098;
const imagePort = 18091;
const baseUrl = `http://127.0.0.1:${appPort}`;
const outputsRoot = path.join(root, 'outputs', 'e2e-images-stack');
const uploadsRoot = path.join(root, 'uploads', 'e2e-images-stack');
const imageOutputDir = path.join(root, 'image_service_output', 'e2e-images-stack');
const serverLogPath = path.join(root, 'tests', 'e2e-app.log');
const imageLogPath = path.join(root, 'tests', 'e2e-image-service.log');

fs.rmSync(outputsRoot, { recursive: true, force: true });
fs.rmSync(uploadsRoot, { recursive: true, force: true });
fs.rmSync(imageOutputDir, { recursive: true, force: true });
fs.mkdirSync(outputsRoot, { recursive: true });
fs.mkdirSync(uploadsRoot, { recursive: true });
fs.mkdirSync(imageOutputDir, { recursive: true });

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHttp(url, timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return response;
    } catch {}
    await sleep(250);
  }
  throw new Error(`HTTP timeout: ${url}`);
}

const outlinePayload = {
  cover: {
    title: 'Маринованные комары',
    year: '2026',
    month: 'АПРЕЛЬ',
    additionalInfo: 'Демонстрационный материал',
    position: 'Аналитик',
    author: 'ГигаГлавк',
  },
  outline: [
    { id: 'slide_1', type: 'content', header: 'Обзор', title: 'Что такое маринованные комары', purpose: 'Дать определение', ragQuery: 'маринованные комары', keyPoints: ['Определение', 'Контекст', 'Пример визуала'] },
    { id: 'slide_2', type: 'content', header: 'Процесс', title: 'Как выглядит процесс подготовки', purpose: 'Показать этапы', ragQuery: 'процесс подготовки', keyPoints: ['Сбор', 'Маринад', 'Выдержка'] },
  ],
};

const slidePayloads = [
  { type: 'content', header: 'Обзор', title: 'Что такое маринованные комары', lead: 'Маринованные комары в этой демонстрации рассматриваются как вымышленный объект для проверки сложного пайплайна генерации презентаций.', bullets: ['Используется как тестовый сюжет', 'Нужны и текст, и изображения', 'Подходит для проверки компоновки'], note: 'Демонстрационный слайд для end-to-end теста.' },
  { type: 'content', header: 'Процесс', title: 'Как выглядит процесс подготовки', lead: 'Процесс описывается как последовательность гипотетических этапов, которые помогают проверить выбор изображений и их встраивание в слайды.', bullets: ['Подготовка исходного материала', 'Смешивание маринада', 'Выдержка и подача'], note: 'Тестовый визуальный слайд для проверки image pipeline.' },
];

const editorialPayload = {
  cover: outlinePayload.cover,
  slides: [
    ...slidePayloads,
    { type: 'closing', title: 'ДОКЛАД ЗАКОНЧИЛ' },
  ],
};

let llmCalls = 0;
const llmServer = createServer(async (req, res) => {
  for await (const _chunk of req) {
    // drain body
  }
  llmCalls += 1;
  let payload;
  if (llmCalls === 1) payload = outlinePayload;
  else if (llmCalls === 2) payload = slidePayloads[0];
  else if (llmCalls === 3) payload = slidePayloads[1];
  else payload = editorialPayload;
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }));
});
llmServer.listen(llmPort);
await once(llmServer, 'listening');

const imagePython = process.env.E2E_IMAGE_SERVICE_PYTHON || path.join(root, '.venv-e2e', 'bin', 'python');
const imageProc = spawn(imagePython, ['-m', 'uvicorn', 'image_service.app:create_app', '--factory', '--host', '127.0.0.1', '--port', String(imagePort)], {
  cwd: root,
  env: {
    ...process.env,
    KANDINSKY_PROVIDER_MODE: 'mock',
    KANDINSKY_OUTPUT_DIR: imageOutputDir,
    KANDINSKY_HOST: '127.0.0.1',
    KANDINSKY_PORT: String(imagePort),
    KANDINSKY_AUTO_WARMUP: 'true',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const imageLog = fs.createWriteStream(imageLogPath, { flags: 'w' });
imageProc.stdout.pipe(imageLog);
imageProc.stderr.pipe(imageLog);

const appProc = spawn(process.execPath, ['server.js'], {
  cwd: root,
  env: {
    ...process.env,
    PORT: String(appPort),
    LLM_BASE_URL: `http://127.0.0.1:${llmPort}`,
    LLM_CHAT_PATH: '/chat/completions',
    LLM_PROTOCOL: 'openai',
    LLM_VERIFY_SSL: 'true',
    IMAGE_SERVER_URL: `http://127.0.0.1:${imagePort}`,
    IMAGE_PROVIDER: 'kandinsky',
    IMAGE_WARMUP_ON_START: 'true',
    OUTPUT_DIR: outputsRoot,
    UPLOAD_DIR: uploadsRoot,
    DEBUG_SAVE_ARTIFACTS: 'false',
    GENERATION_WORKER_CONCURRENCY: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const appLog = fs.createWriteStream(serverLogPath, { flags: 'w' });
appProc.stdout.pipe(appLog);
appProc.stderr.pipe(appLog);

async function waitForCompleted(statusUrl, cookie) {
  const started = Date.now();
  while (Date.now() - started < 90000) {
    const response = await fetch(`${baseUrl}${statusUrl}`, { headers: { cookie } });
    const data = await response.json();
    if (data.status === 'completed') return data;
    if (data.status === 'failed') {
      throw new Error(data.message || data.error || 'generation failed');
    }
    await sleep(500);
  }
  throw new Error('generation timeout');
}

function listZipEntries(filePath) {
  const res = spawnSync('unzip', ['-Z1', filePath], { encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`unzip failed: ${res.stderr || res.stdout}`);
  }
  return res.stdout.split(/\r?\n/).filter(Boolean);
}

try {
  await waitForHttp(`http://127.0.0.1:${imagePort}/readyz`, 30000);
  const healthRes = await waitForHttp(`${baseUrl}/api/health`, 30000);
  const health = await healthRes.json();
  assert.ok(health.ok);

  const form = new FormData();
  form.set('topic', 'Маринованные комары');
  form.set('request', 'Сделай презентацию о маринованных комарах с картинками');
  form.set('slideCount', '4');
  form.set('useRag', 'false');
  form.set('position', 'Аналитик');
  form.set('author', 'ГигаГлавк');
  form.set('additionalInfo', 'E2E test');
  form.set('imageEnabled', 'true');
  form.set('imageStyleMode', 'editorial_realistic');
  form.set('imageSelectionMode', 'all_content');
  const startResp = await fetch(`${baseUrl}/api/generate`, { method: 'POST', body: form });
  const startCookie = startResp.headers.get('set-cookie')?.split(';')[0] || '';
  const startData = await startResp.json();
  assert.ok(startData.ok, JSON.stringify(startData));
  assert.ok(startData.statusUrl);
  assert.ok(startCookie, 'server should issue a signed session cookie for the job owner');

  const done = await waitForCompleted(startData.statusUrl, startCookie);
  assert.strictEqual(done.status, 'completed');
  assert.ok(done.outputPath && fs.existsSync(done.outputPath));
  assert.ok(done.completedUnits === done.totalUnits);

  const entries = listZipEntries(done.outputPath);
  const mediaEntries = entries.filter((item) => item.startsWith('ppt/media/'));
  assert.ok(mediaEntries.length >= 1, 'pptx should contain embedded images');

  const diagnosticsDir = path.dirname(done.outputPath);
  assert.ok(fs.existsSync(path.join(diagnosticsDir, 'images-summary.json')));
  assert.ok(fs.existsSync(path.join(diagnosticsDir, 'image-diagnostics.json')));
  assert.ok(fs.existsSync(path.join(diagnosticsDir, 'image-selection-diagnostics.json')));

  console.log(JSON.stringify({
    ok: true,
    outputPath: done.outputPath,
    mediaEntries,
    diagnosticsDir,
    llmCalls,
  }, null, 2));
  console.log('test-e2e-images-stack: ok');
} finally {
  appProc.kill('SIGTERM');
  imageProc.kill('SIGTERM');
  llmServer.close();
  await Promise.race([once(appProc, 'exit').catch(() => {}), sleep(2000)]);
  await Promise.race([once(imageProc, 'exit').catch(() => {}), sleep(2000)]);
}
