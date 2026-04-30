const fs = require('fs');
const path = require('path');
const assert = require('assert');

const projectRoot = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(projectRoot, 'public', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(projectRoot, 'public', 'styles.css'), 'utf8');
const appJs = fs.readFileSync(path.join(projectRoot, 'public', 'app.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));

function visibleTextFromHtml(markup) {
  return markup
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&mdash;/g, '\u2014')
    .replace(/&laquo;/g, '\u00ab')
    .replace(/&raquo;/g, '\u00bb')
    .replace(/\s+/g, ' ')
    .trim();
}

function functionBody(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert(start >= 0, `${name} should exist`);
  const braceStart = source.indexOf('{', start);
  assert(braceStart >= 0, `${name} should have a function body`);
  let depth = 0;
  for (let index = braceStart; index < source.length; index += 1) {
    const char = source[index];
    if (char === '{') depth += 1;
    if (char === '}') depth -= 1;
    if (depth === 0) return source.slice(braceStart + 1, index);
  }
  throw new Error(`${name} body should close with }`);
}

const visibleText = visibleTextFromHtml(html);

assert(visibleText.includes('\u0410\u0420\u041c\u0418\u042f \u0420\u041e\u0421\u0421\u0418\u0418'), 'visible UI should contain only the requested top brand title');
assert(!visibleText.includes('GIGACHORT KANDINSKY'), 'legacy GIGACHORT KANDINSKY brand must not be visible');
assert(!visibleText.includes('\u041d\u043e\u0432\u0430\u044f \u043f\u0440\u0435\u0437\u0435\u043d\u0442\u0430\u0446\u0438\u044f'), 'legacy New presentation title must not be visible');
assert(!/(^|\s)\u0427\u0430\u0442 \u0433\u0435\u043d\u0435\u0440\u0430\u0446\u0438\u0438(\s|$)/.test(visibleText), 'visible Chat generation heading must not return');

const composerIndex = html.indexOf('class="chat-composer-wrap"');
assert(composerIndex >= 0, 'chat composer should be present');
const beforeComposer = html.slice(0, composerIndex);
assert(!beforeComposer.includes('id="generationProgress"'), 'standalone generationProgress block must not be above composer');
assert(!beforeComposer.includes('class="generation-progress'), 'standalone generation-progress block must not be above composer');
assert(!html.includes('id="generationProgress"'), 'standalone generationProgress block must not exist anywhere in index.html');
assert(!html.includes('class="generation-progress'), 'standalone generation-progress markup must not exist anywhere in index.html');

const showProgressBody = functionBody(appJs, 'showGenerationProgress');
assert(showProgressBody.includes('currentProgressMessageId'), 'showGenerationProgress should target the current chat progress message');
assert(showProgressBody.includes('updateMessage('), 'showGenerationProgress should update chat message content');
assert(!showProgressBody.includes('getElementById'), 'showGenerationProgress must not look up standalone DOM status blocks');
assert(!showProgressBody.includes('classList.remove'), 'showGenerationProgress must not unhide standalone status blocks');
assert(!showProgressBody.includes('generationProgress'), 'showGenerationProgress must not reference removed generationProgress element');

assert(/currentProgressMessageId\s*=\s*addMessage\(\s*'assistant'\s*,\s*progressHtml\(/.test(appJs), 'submit flow should create an assistant progress message in chat');
assert(!appJs.includes("document.getElementById('generationProgress')"), 'client code must not query removed generationProgress element');
assert(!appJs.includes('document.getElementById("generationProgress")'), 'client code must not query removed generationProgress element');
assert(!css.includes('.generation-progress'), 'standalone generation-progress CSS selectors should not return');

assert(!appJs.includes("fd.append('userId'"), 'client must not submit userId through FormData');
assert(!appJs.includes('gigaglavk_user_id'), 'client must not store user identity in localStorage');
assert(!appJs.includes('gigaglavk_session_id'), 'client must not store session identity in localStorage');
assert(!appJs.includes('appendIdentityToUrl'), 'client must not append identity into URLs');
assert(appJs.includes("credentials: 'same-origin'"), 'client requests should keep same-origin session cookies');
assert.ok(html.includes('id="artifactHistoryToggle"'), 'artifact history button should be present');
assert.ok(html.includes('id="artifactHistoryDrawer"'), 'artifact history drawer should be present');
assert.ok(appJs.includes('/api/artifacts/history?limit=20'), 'UI should load artifact history through session-bound API');

assert(pkg.scripts['test:ui'] === 'node tests/test-chat-ui-shell.js && node tests/test-ui-regression-contract.js', 'package.json should expose a focused UI regression test script');
assert(pkg.scripts['test:smoke'].includes('npm run test:ui'), 'smoke test should include focused UI regression tests');

console.log('test-ui-regression-contract: ok');
