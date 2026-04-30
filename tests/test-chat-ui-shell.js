const fs = require('fs');
const path = require('path');
const assert = require('assert');

const projectRoot = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(projectRoot, 'public', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(projectRoot, 'public', 'styles.css'), 'utf8');
const appJs = fs.readFileSync(path.join(projectRoot, 'public', 'app.js'), 'utf8');

assert(html.includes('id="chatMessages"'), 'index.html should contain chat message stream');
assert(html.includes('id="settingsDrawer"'), 'index.html should contain top-left settings drawer');
assert(html.includes('id="settingsToggle"'), 'index.html should contain settings toggle button');
assert(html.includes('form="generatorForm"'), 'generate button should submit the settings form from chat composer');
assert(!html.includes('class="summary-row"'), 'legacy summary cards should be removed from interface');
assert(!html.includes('UI contract'), 'prototype-only UI contract card should not be rendered in project UI');
assert(appJs.includes("addMessage('user'"), 'app.js should add user requests into chat');
assert(appJs.includes('currentProgressMessageId'), 'app.js should update generation progress in chat');

assert(html.includes('АРМИЯ РОССИИ'), 'top brand should use the requested АРМИЯ РОССИИ title');
assert(!html.includes('GIGACHORT KANDINSKY'), 'legacy GIGACHORT KANDINSKY title should be removed');
assert(!html.includes('Новая презентация'), 'legacy New presentation text should be removed');
assert(!/>\s*Чат генерации\s*</.test(html), 'visible Chat generation title should be removed');
assert(!html.includes('id="generationProgress"'), 'standalone progress/status bar above composer should be removed');
assert(!html.includes('generation-progress'), 'standalone progress/status bar markup should not be rendered');
assert(!appJs.includes("document.getElementById('generationProgress')"), 'app.js must not control a standalone progress/status bar');
assert(!appJs.includes("classList.remove('hidden')"), 'app.js must not show a standalone hidden progress/status bar');
assert(appJs.includes('progressHtml('), 'app.js should keep rendering progress inside chat messages');
assert(appJs.includes('renderGenerationResult'), 'app.js should render final generation result in chat');
assert(appJs.includes('const ICONS = {'), 'app.js should use offline inline SVG icons');
assert(!appJs.includes('lucide-react'), 'app.js must not depend on lucide-react CDN');
assert(css.includes('[data-theme="dark"]'), 'styles.css should define dark smart theme');
assert(css.includes('[data-theme="light"]'), 'styles.css should define light smart theme');
assert(css.includes('.settings-drawer.is-open'), 'styles.css should animate settings drawer');

console.log('test-chat-ui-shell: ok');
