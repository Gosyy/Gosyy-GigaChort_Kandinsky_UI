import assert from 'node:assert';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const appPort = 8096;
const llmPort = 18096;
const baseUrl = `http://127.0.0.1:${appPort}`;

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

const delayedPayload = { choices: [{ message: { content: JSON.stringify({ cover: { title: 'Отмена', year: '2026', month: 'АПРЕЛЬ' }, outline: [{ id: 'slide_1', type: 'content', header: 'Тест', title: 'Тест', purpose: 'Тест', ragQuery: 'тест', keyPoints: ['a', 'b', 'c'] }] }) } }] };
const llmServer = createServer(async (req, res) => {
  await sleep(1000);
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(delayedPayload));
});
llmServer.listen(llmPort);
await once(llmServer, 'listening');

const serverLog = path.join(root, 'tests', 'worker-cancel-server.log');
const appProc = spawn(process.execPath, ['server.js'], {
  cwd: root,
  env: {
    ...process.env,
    PORT: String(appPort),
    LLM_BASE_URL: `http://127.0.0.1:${llmPort}`,
    LLM_CHAT_PATH: '/chat/completions',
    LLM_PROTOCOL: 'openai',
    LLM_VERIFY_SSL: 'true',
    OUTPUT_DIR: path.join(root, 'outputs', 'queue-cancel-test-outputs'),
    UPLOAD_DIR: path.join(root, 'uploads', 'queue-cancel-test-uploads'),
    GENERATION_WORKER_CONCURRENCY: '1',
    GENERATION_WORKER_TIMEOUT_MS: '30000',
    DEBUG_SAVE_ARTIFACTS: 'false',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const logStream = fs.createWriteStream(serverLog, { flags: 'w' });
appProc.stdout.pipe(logStream);
appProc.stderr.pipe(logStream);

async function waitForHealth() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch {}
    await sleep(200);
  }
  throw new Error('server did not start');
}

async function waitForTerminal(statusUrl, cookie) {
  for (let i = 0; i < 80; i += 1) {
    const response = await fetch(`${baseUrl}${statusUrl}`, { headers: { cookie } });
    const json = await response.json();
    if (json.status === 'cancelled' || json.status === 'failed' || json.status === 'completed') return json;
    await sleep(200);
  }
  throw new Error('terminal status not reached');
}

try {
  await waitForHealth();
  const form = new FormData();
  form.set('topic', 'Тест отмены');
  form.set('useRag', 'false');
  form.set('totalSlides', '3');
  const startResponse = await fetch(`${baseUrl}/api/generate`, { method: 'POST', body: form });
  const startCookie = startResponse.headers.get('set-cookie')?.split(';')[0] || '';
  const startJson = await startResponse.json();
  assert.ok(startJson.requestId);
  assert.ok(startCookie, 'server should issue a signed session cookie for the job owner');
  const cancelResponse = await fetch(`${baseUrl}${startJson.cancelUrl}`, { method: 'POST', headers: { cookie: startCookie } });
  const cancelJson = await cancelResponse.json();
  assert.strictEqual(cancelJson.ok, true);
  const finalState = await waitForTerminal(startJson.statusUrl, startCookie);
  assert.strictEqual(finalState.status, 'cancelled');
  console.log('test-worker-cancel: ok');
} finally {
  appProc.kill('SIGTERM');
  llmServer.close();
}
