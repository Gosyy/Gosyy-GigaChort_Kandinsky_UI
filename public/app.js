// public/app.js
// ---------------------------------------------
// Chat-first client UI for АРМИЯ РОССИИ.
// Keeps the existing backend contract:
// - POST /api/rag/preview with FormData
// - POST /api/generate with FormData
// - polling statusUrl until completion

const form = document.getElementById('generatorForm');
const requestEl = document.getElementById('request');
const requestCounterEl = document.getElementById('requestCounter');
const topicEl = document.getElementById('topic');
const topicCounterEl = document.getElementById('topicCounter');
const useRagEl = document.getElementById('useRag');
const ragEmbeddingProviderEl = document.getElementById('ragEmbeddingProvider');
const ragEmbeddingModelEl = document.getElementById('ragEmbeddingModel');
const imageEnabledEl = document.getElementById('imageEnabled');
const imageStyleModeEl = document.getElementById('imageStyleMode');
const imageSelectionModeEl = document.getElementById('imageSelectionMode');
const filesEl = document.getElementById('documents');
const filesListEl = document.getElementById('filesList');
const previewRagBtn = document.getElementById('previewRagBtn');
const generateBtn = document.getElementById('generateBtn');
const ragResultsEl = document.getElementById('ragResults');
const generationResultEl = document.getElementById('generationResult');
const uploadBox = document.querySelector('.upload-box');
const formStatusChip = document.getElementById('formStatusChip');
const toastRoot = document.getElementById('toastRoot');
const chatMessagesEl = document.getElementById('chatMessages');
const settingsToggle = document.getElementById('settingsToggle');
const settingsClose = document.getElementById('settingsClose');
const settingsDrawer = document.getElementById('settingsDrawer');
const themeToggle = document.getElementById('themeToggle');
const artifactHistoryToggle = document.getElementById('artifactHistoryToggle');
const artifactHistoryClose = document.getElementById('artifactHistoryClose');
const artifactHistoryDrawer = document.getElementById('artifactHistoryDrawer');
const artifactHistoryList = document.getElementById('artifactHistoryList');
const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const presetRows = Array.from(document.querySelectorAll('.preset-row'));

let currentFiles = [];
let currentProgressMessageId = null;

const ICONS = {
  bot: '<svg viewBox="0 0 24 24"><path d="M12 8V4"/><rect x="5" y="8" width="14" height="11" rx="3"/><path d="M9 13h.01"/><path d="M15 13h.01"/><path d="M9 17h6"/></svg>',
  'chevron-down': '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
  'chevron-right': '<svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg>',
  doc: '<svg viewBox="0 0 24 24"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 13h8"/><path d="M8 17h5"/></svg>',
  history: '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v6h6"/><path d="M12 7v5l3 2"/></svg>',
  download: '<svg viewBox="0 0 24 24"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 16 5-5 4 4 2-2 7 7"/><path d="M15 9h.01"/></svg>',
  layers: '<svg viewBox="0 0 24 24"><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/></svg>',
  moon: '<svg viewBox="0 0 24 24"><path d="M21 12.8A8.5 8.5 0 1 1 11.2 3 6.5 6.5 0 0 0 21 12.8Z"/></svg>',
  paperclip: '<svg viewBox="0 0 24 24"><path d="m21.4 11.6-8.5 8.5a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 1 1-2.8-2.8l8.5-8.5"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  send: '<svg viewBox="0 0 24 24"><path d="m22 2-7 20-4-9-9-4 20-7Z"/><path d="M22 2 11 13"/></svg>',
  settings: '<svg viewBox="0 0 24 24"><path d="M12 15.5A3.5 3.5 0 1 0 12 8a3.5 3.5 0 0 0 0 7.5Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1A2 2 0 1 1 7.1 4l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.6V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1A2 2 0 1 1 20 7.1l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.6 1h.1a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.8.8Z"/></svg>',
  sparkle: '<svg viewBox="0 0 24 24"><path d="M12 2l1.4 6.1L20 10l-6.6 1.9L12 18l-1.4-6.1L4 10l6.6-1.9L12 2Z"/><path d="M19 15l.7 2.3L22 18l-2.3.7L19 22l-.7-3.3L16 18l2.3-.7L19 15Z"/></svg>',
  sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.9 4.9 1.4 1.4"/><path d="m17.7 17.7 1.4 1.4"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.3 17.7-1.4 1.4"/><path d="m19.1 4.9-1.4 1.4"/></svg>',
  upload: '<svg viewBox="0 0 24 24"><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M20 16.5V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3.5"/></svg>',
  wand: '<svg viewBox="0 0 24 24"><path d="M15 4V2"/><path d="M15 16v-2"/><path d="M8 9h2"/><path d="M20 9h2"/><path d="m17.8 6.2 1.4-1.4"/><path d="m10.8 13.2-1.4 1.4"/><path d="m17.8 11.8 1.4 1.4"/><path d="m12.2 6.2-1.4-1.4"/><path d="M5 21 19 7"/><path d="m2 18 4 4"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
  zap: '<svg viewBox="0 0 24 24"><path d="M13 2 3 14h8l-1 8 11-14h-8l1-6Z"/></svg>',
};

function mountInlineIcons(root = document) {
  root.querySelectorAll('.svg-icon[data-icon]').forEach((el) => {
    const key = el.dataset.icon;
    if (ICONS[key]) el.innerHTML = ICONS[key];
  });
}

function normalizeOwnedUrl(url) {
  const target = new URL(url, window.location.origin);
  return `${target.pathname}${target.search}`;
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, type = 'default') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  toastRoot.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(-4px)';
    setTimeout(() => el.remove(), 220);
  }, 2300);
}

function autoResize(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.max(el.scrollHeight, 88)}px`;
}

function syncCounter(el, counterEl) {
  if (!el || !counterEl) return;
  counterEl.textContent = String(el.value.trim().length);
  autoResize(el);
}

function collectImageOptionsFromUI() {
  return {
    imageEnabled: Boolean(imageEnabledEl?.checked),
    imageStyleMode: imageStyleModeEl?.value || 'editorial_realistic',
    imageSelectionMode: imageSelectionModeEl?.value || 'all_content',
  };
}

function syncImageUi() {
  const enabled = Boolean(imageEnabledEl?.checked);
  if (imageStyleModeEl) imageStyleModeEl.disabled = !enabled;
  if (imageSelectionModeEl) imageSelectionModeEl.disabled = !enabled;
}

function syncEmbeddingUi() {
  if (!ragEmbeddingModelEl || !ragEmbeddingProviderEl) return;
  ragEmbeddingModelEl.placeholder = ragEmbeddingProviderEl.value === 'gigachat'
    ? 'Например: Embeddings или имя модели, которое ждёт внутренний endpoint'
    : 'Оставьте пустым для локальной модели по умолчанию';
}

function updateFilesFromList(fileList) {
  currentFiles = Array.from(fileList || []);
  try {
    const dt = new DataTransfer();
    currentFiles.forEach((file) => dt.items.add(file));
    filesEl.files = dt.files;
  } catch {
    // DataTransfer can be unavailable in restricted browser contexts.
  }
  renderFiles();
}

function renderFiles() {
  const files = currentFiles.length ? currentFiles : Array.from(filesEl?.files || []);
  if (!files.length) {
    filesListEl.innerHTML = '<div class="empty-state">Файлы пока не выбраны.</div>';
    return;
  }
  filesListEl.innerHTML = files.map((file) => {
    const kb = Math.max(1, Math.round(file.size / 1024));
    return `<div class="file-chip"><span>${escapeHtml(file.name)}</span><span class="muted small">${kb} КБ</span></div>`;
  }).join('');
}

function appendCommonFields(fd) {
  fd.append('request', requestEl.value.trim());
  fd.append('topic', topicEl.value.trim());
  fd.append('useRag', useRagEl.checked ? 'true' : 'false');
  fd.append('ragEmbeddingProvider', ragEmbeddingProviderEl.value);
  fd.append('ragEmbeddingModel', ragEmbeddingModelEl.value.trim());
  fd.append('position', document.getElementById('position').value.trim());
  fd.append('author', document.getElementById('author').value.trim());
  fd.append('additionalInfo', document.getElementById('additionalInfo').value.trim());
  fd.append('goal', document.getElementById('goal').value.trim());
  fd.append('requiredSections', document.getElementById('requiredSections').value.trim());
  const imageOptions = collectImageOptionsFromUI();
  fd.append('imageEnabled', imageOptions.imageEnabled ? 'true' : 'false');
  fd.append('imageStyleMode', imageOptions.imageStyleMode);
  fd.append('imageSelectionMode', imageOptions.imageSelectionMode);
  (currentFiles.length ? currentFiles : Array.from(filesEl.files || [])).forEach((file) => fd.append('documents', file));
}

function setDrawerOpen(open) {
  settingsDrawer.classList.toggle('is-open', open);
  settingsDrawer.setAttribute('aria-hidden', open ? 'false' : 'true');
  settingsToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function setTheme(theme) {
  document.body.dataset.theme = theme;
  try { localStorage.setItem('gigachort_theme', theme); } catch {}
  const icon = themeToggle.querySelector('.theme-icon');
  if (icon) {
    icon.dataset.icon = theme === 'dark' ? 'sun' : 'moon';
    icon.innerHTML = ICONS[icon.dataset.icon];
  }
}

function setBusy(isBusy, mode = 'preview') {
  previewRagBtn.disabled = isBusy;
  generateBtn.disabled = isBusy;
  previewRagBtn.textContent = isBusy && mode === 'preview' ? 'Подбор контекста...' : 'Предпросмотр RAG';
  generateBtn.innerHTML = `<span class="svg-icon" data-icon="send" aria-hidden="true"></span>${isBusy && mode === 'generate' ? 'Формирование...' : 'Сгенерировать PPTX'}`;
  mountInlineIcons(generateBtn);
  if (formStatusChip) {
    formStatusChip.textContent = !isBusy
      ? 'Готово к запуску'
      : mode === 'generate' ? 'Идёт генерация' : 'Идёт подбор контекста';
    formStatusChip.classList.toggle('is-busy', isBusy);
  }
  if (statusDot) statusDot.classList.toggle('is-busy', isBusy);
  if (statusText) statusText.textContent = isBusy ? (mode === 'generate' ? 'идёт генерация' : 'подбор контекста') : 'готово';
}

function addMessage(role, html, { type = 'text', id = '' } = {}) {
  const messageId = id || `msg_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const article = document.createElement('article');
  article.className = `message ${role === 'user' ? 'user-message' : 'assistant-message'} ${type ? `message-${type}` : ''}`;
  article.dataset.messageId = messageId;
  article.innerHTML = role === 'user'
    ? `<div class="message-bubble">${html}</div>`
    : `<div class="message-avatar"><span class="svg-icon" data-icon="bot" aria-hidden="true"></span></div><div class="message-bubble">${html}</div>`;
  chatMessagesEl.appendChild(article);
  mountInlineIcons(article);
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  return messageId;
}

function updateMessage(messageId, html) {
  const bubble = chatMessagesEl.querySelector(`[data-message-id="${CSS.escape(messageId)}"] .message-bubble`);
  if (!bubble) return;
  bubble.innerHTML = html;
  mountInlineIcons(bubble);
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
}

function progressHtml(percent, stage, hint = '') {
  const safePercent = Math.max(0, Math.min(100, Number(percent) || 0));
  return `
    <div class="chat-progress">
      <div class="chat-progress-head">
        <div class="progress-title"><span class="svg-icon spin" data-icon="sparkle" aria-hidden="true"></span>Генерация презентации</div>
        <div class="progress-percent">${safePercent.toFixed(0)}%</div>
      </div>
      <div class="progress-bar"><div class="progress-fill" style="width:${safePercent}%"></div></div>
      <div class="progress-stage">${escapeHtml(stage || 'Идёт генерация')}</div>
      ${hint ? `<div class="muted small">${escapeHtml(hint)}</div>` : ''}
    </div>`;
}

function showGenerationProgress(stage = 'Подготовка...', hint = 'Ожидаем ответ сервера...', percent = 0) {
  const numeric = Math.max(0, Math.min(100, Number(percent) || 0));
  if (currentProgressMessageId) updateMessage(currentProgressMessageId, progressHtml(numeric, stage, hint));
}

function updateGenerationProgressFromStatus(status) {
  if (!status) return;
  const parts = [];
  if (status.queuePosition && status.queuePosition > 0) parts.push(`Позиция в очереди: ${status.queuePosition}`);
  if (status.currentSlide && status.totalSlidesToGenerate) parts.push(`Слайд ${status.currentSlide} из ${status.totalSlidesToGenerate}`);
  if (status.currentSlideTitle) parts.push(status.currentSlideTitle);
  if (typeof status.completedUnits === 'number' && typeof status.totalUnits === 'number') parts.push(`${status.completedUnits} / ${status.totalUnits} шагов`);
  showGenerationProgress(status.message || 'Идёт генерация', parts.join(' • ') || `Этап: ${status.stage || 'running'}`, status.percent);
}

function hideGenerationProgress() {
  // Progress is rendered only inside the chat message stream.
}

function renderQueryBlock(queryItem) {
  const matches = queryItem?.matches || [];
  const heading = queryItem?.label && queryItem?.label !== 'topic'
    ? `<div class="muted small section-note">Запрос: <strong>${escapeHtml(queryItem.label)}</strong></div>`
    : '';
  if (!matches.length) return `<div class="rag-card">${heading}<div class="muted">По этому запросу релевантных фрагментов не найдено.</div></div>`;
  const cards = matches.map((item) => `
    <div class="rag-card">
      <div class="rag-card-head">
        <strong>${escapeHtml(item.fileName)}</strong>
        <span class="rag-score">${item.similarity != null ? `cosine ${escapeHtml(Number(item.similarity).toFixed(4))}` : `score ${escapeHtml(item.score)}`}</span>
      </div>
      <div class="muted small">Фрагмент ${escapeHtml((item.chunkIndex || 0) + 1)}</div>
      <div>${escapeHtml(item.content).slice(0, 900)}</div>
    </div>
  `).join('');
  return `<div>${heading}${cards}</div>`;
}

function renderRag(data) {
  const rag = data?.rag || data || {};
  const docs = rag.documents || [];
  const queries = rag.queries || [];
  const matches = rag.matches || [];
  const warning = rag.warning ? `<div class="muted small section-note">${escapeHtml(rag.warning)}</div>` : '';
  const backendLine = rag.backend ? ` Метод: <strong>${escapeHtml(rag.backend)}</strong>.` : '';
  const modelLine = rag.modelName ? ` Модель: <strong>${escapeHtml(rag.modelName)}</strong>.` : '';

  if (!queries.length && !matches.length) {
    const empty = '<div class="empty-state">Релевантные фрагменты не найдены. Проверьте запрос, тему, обязательные разделы и содержимое документов.</div>';
    ragResultsEl.innerHTML = empty;
    addMessage('assistant', `<div class="message-title"><span class="svg-icon" data-icon="search"></span>RAG-предпросмотр</div>${empty}`, { type: 'rag' });
    return;
  }

  const summary = `<div class="success-box">Проанализировано документов: <strong>${docs.length}</strong>.${backendLine}${modelLine}${warning}</div>`;
  const blocks = queries.length ? queries.map(renderQueryBlock).join('') : renderQueryBlock({ label: 'Общая тема', matches });
  ragResultsEl.innerHTML = summary + blocks;
  addMessage('assistant', `<div class="message-title"><span class="svg-icon" data-icon="search"></span>RAG-предпросмотр</div>${summary}${blocks}`, { type: 'rag' });
}

function renderError(target, message) {
  const html = `<div class="error-box">${escapeHtml(message)}</div>`;
  target.innerHTML = html;
  addMessage('assistant', html, { type: 'error' });
}

function renderGenerationResult(data) {
  const report = data.report || {};
  const options = data.resolvedOptions || {};
  const issues = report.issues || [];
  const badSlides = (report.slideValidation || []).filter((item) => (item.issues || []).length);
  const issueLine = issues.length
    ? `<div class="muted small section-note">Предупреждения валидатора: ${escapeHtml(issues.join(', '))}</div>`
    : '<div class="muted small section-note">Финальный валидатор не выявил критических замечаний.</div>';
  const badSlidesLine = badSlides.length
    ? `<div class="muted small section-note">Слайды, потребовавшие повторную генерацию: <strong>${badSlides.length}</strong>.</div>`
    : '<div class="muted small section-note">Повторная генерация отдельных слайдов не потребовалась.</div>';
  const downloadUrl = data.downloadUrl ? normalizeOwnedUrl(data.downloadUrl) : '#';

  const html = `
    <div class="result-card">
      <div class="result-card-preview">
        <div class="deck-miniature">
          <div class="deck-miniature-chip"></div>
          <div class="deck-miniature-title"></div>
          <div class="deck-miniature-line"></div>
        </div>
      </div>
      <div class="result-card-body">
        <div class="message-title"><span class="svg-icon" data-icon="zap"></span>Презентация готова</div>
        <div class="section-note">Тема: <strong>${escapeHtml(data.topic || options.topic || '—')}</strong></div>
        <div class="section-note">Слайдов: <strong>${escapeHtml(data.totalSlides || options.totalSlides || '—')}</strong></div>
        <div class="section-note">Аудитория: <strong>${escapeHtml(options.audience || '—')}</strong>; цель: <strong>${escapeHtml(options.goal || '—')}</strong>; режим: <strong>${escapeHtml(options.contentMode || '—')}</strong>.</div>
        <div class="section-note">RAG: <strong>${options.useRag ? 'вкл.' : 'выкл.'}</strong>; изображения: <strong>${options.imageOptions?.enabled ? 'вкл.' : 'выкл.'}</strong>.</div>
        ${options.requiredSections?.length ? `<div class="section-note">Обязательные разделы: <strong>${escapeHtml(options.requiredSections.join(', '))}</strong></div>` : ''}
        ${issueLine}
        ${badSlidesLine}
        <a class="download-link" href="${escapeHtml(downloadUrl)}" download><span class="svg-icon" data-icon="download"></span>Скачать PPTX</a>
      </div>
    </div>`;

  generationResultEl.innerHTML = html;
  if (currentProgressMessageId) updateMessage(currentProgressMessageId, html);
  else addMessage('assistant', html, { type: 'result' });
}

async function parseApiResponse(response, fallbackMessage = 'Не удалось выполнить запрос.') {
  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('application/json')) {
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.message || data.error || fallbackMessage);
    return data;
  }
  const text = await response.text();
  if (!response.ok) throw new Error(text || fallbackMessage);
  throw new Error(text || fallbackMessage);
}

async function postForm(url) {
  const fd = new FormData();
  appendCommonFields(fd);
  const response = await fetch(url, { method: 'POST', body: fd, credentials: 'same-origin' });
  return parseApiResponse(response);
}

async function pollGenerationStatus(statusUrl, timeoutMs = 1000 * 60 * 15) {
  const startedAt = Date.now();
  while (true) {
    const response = await fetch(normalizeOwnedUrl(statusUrl), { cache: 'no-store', credentials: 'same-origin' });
    const data = await parseApiResponse(response, 'Не удалось получить статус генерации.');
    updateGenerationProgressFromStatus(data);
    if (data.status === 'completed') return data;
    if (data.status === 'failed') throw new Error(data.error || data.message || 'Генерация завершилась ошибкой.');
    if (data.status === 'cancelled') throw new Error(data.message || 'Генерация отменена.');
    if (Date.now() - startedAt > timeoutMs) throw new Error('Превышено время ожидания генерации.');
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }
}

function setArtifactHistoryOpen(open) {
  if (!artifactHistoryDrawer || !artifactHistoryToggle) return;
  artifactHistoryDrawer.classList.toggle('is-open', open);
  artifactHistoryDrawer.setAttribute('aria-hidden', String(!open));
  artifactHistoryToggle.setAttribute('aria-expanded', String(open));
  if (open) loadArtifactHistory().catch((error) => {
    artifactHistoryList.innerHTML = `<div class="error-box">${escapeHtml(error.message || String(error))}</div>`;
  });
}

function formatArtifactDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
}

function artifactStatusLabel(status) {
  const labels = {
    completed: 'готово',
    running: 'идёт генерация',
    queued: 'в очереди',
    failed: 'ошибка',
    interrupted: 'прервано',
    cancelled: 'отменено',
  };
  return labels[status] || status || 'unknown';
}

function renderArtifactHistory(items = []) {
  if (!artifactHistoryList) return;
  if (!items.length) {
    artifactHistoryList.innerHTML = '<div class="empty-state">Для текущей сессии пока нет сохранённых артефактов.</div>';
    return;
  }
  artifactHistoryList.innerHTML = items.map((item) => {
    const status = escapeHtml(artifactStatusLabel(item.status));
    const title = escapeHtml(item.topic || item.requestId || 'Без темы');
    const updated = escapeHtml(formatArtifactDate(item.updatedAt || item.createdAt));
    const slides = item.totalSlides ? `<span>${escapeHtml(item.totalSlides)} слайдов</span>` : '';
    const issues = item.report?.issueCount || item.report?.slideIssueCount
      ? `<span>замечания: ${escapeHtml((item.report.issueCount || 0) + (item.report.slideIssueCount || 0))}</span>`
      : '';
    const download = item.downloadUrl
      ? `<a class="artifact-history-download" href="${escapeHtml(normalizeOwnedUrl(item.downloadUrl))}" download><span class="svg-icon" data-icon="download"></span>Скачать</a>`
      : '<span class="muted small">PPTX недоступен</span>';
    return `
      <article class="artifact-history-item" data-status="${escapeHtml(item.status || 'unknown')}">
        <div class="artifact-history-main">
          <div class="artifact-history-title">${title}</div>
          <div class="artifact-history-meta">
            <span>${status}</span>
            <span>${updated}</span>
            ${slides}
            ${issues}
          </div>
        </div>
        ${download}
      </article>`;
  }).join('');
  mountInlineIcons(artifactHistoryList);
}

async function loadArtifactHistory() {
  if (!artifactHistoryList) return;
  artifactHistoryList.innerHTML = '<div class="empty-state">Загружаем историю артефактов...</div>';
  const response = await fetch('/api/artifacts/history?limit=20', { cache: 'no-store', credentials: 'same-origin' });
  const data = await parseApiResponse(response, 'Не удалось загрузить историю артефактов.');
  renderArtifactHistory(data.artifacts || []);
}

function initDragAndDrop() {
  ['dragenter', 'dragover'].forEach((eventName) => {
    uploadBox.addEventListener(eventName, (event) => {
      event.preventDefault();
      uploadBox.classList.add('is-dragover');
    });
  });
  ['dragleave', 'dragend', 'drop'].forEach((eventName) => {
    uploadBox.addEventListener(eventName, (event) => {
      event.preventDefault();
      if (eventName !== 'drop') uploadBox.classList.remove('is-dragover');
    });
  });
  uploadBox.addEventListener('drop', (event) => {
    const dropped = Array.from(event.dataTransfer?.files || []);
    uploadBox.classList.remove('is-dragover');
    if (dropped.length) {
      updateFilesFromList(dropped);
      showToast(`Добавлено файлов: ${dropped.length}`, 'success');
    }
  });
}

function initPresets() {
  presetRows.forEach((row) => {
    const target = row.dataset.target;
    const mode = row.dataset.mode || 'replace';
    const input = document.getElementById(target);
    if (!input) return;
    row.addEventListener('click', (event) => {
      const chip = event.target.closest('.preset-chip');
      if (!chip) return;
      const value = chip.dataset.value || '';
      if (mode === 'append') {
        const current = input.value.trim();
        const lines = current ? current.split('\n').map((item) => item.trim()).filter(Boolean) : [];
        if (!lines.includes(value)) lines.push(value);
        input.value = lines.join('\n');
      } else {
        input.value = value;
        row.querySelectorAll('.preset-chip').forEach((item) => item.classList.remove('active'));
        chip.classList.add('active');
      }
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });
}

function initComposer() {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const requestText = requestEl.value.trim();
    if (!requestText && !topicEl.value.trim()) {
      showToast('Введите запрос или тему презентации', 'warning');
      requestEl.focus();
      return;
    }

    addMessage('user', escapeHtml(requestText || topicEl.value.trim()), { type: 'request' });
    currentProgressMessageId = addMessage('assistant', progressHtml(2, 'Запуск генерации', 'Подготавливаем запрос'), { type: 'progress' });
    generationResultEl.textContent = '';
    setBusy(true, 'generate');
    showGenerationProgress('Запуск генерации', 'Подготавливаем запрос', 2);

    try {
      const startData = await postForm('/api/generate');
      const finalData = startData.statusUrl ? await pollGenerationStatus(startData.statusUrl) : startData;
      if (finalData.rag?.outline) renderRag(finalData.rag.outline);
      renderGenerationResult(finalData);
      if (artifactHistoryDrawer?.classList.contains('is-open')) loadArtifactHistory().catch(() => {});
      showToast('Презентация успешно сформирована', 'success');
      setTimeout(() => hideGenerationProgress(), 1200);
    } catch (error) {
      const html = `<div class="error-box">${escapeHtml(error.message || String(error))}</div>`;
      generationResultEl.innerHTML = html;
      if (currentProgressMessageId) updateMessage(currentProgressMessageId, html);
      else addMessage('assistant', html, { type: 'error' });
      showToast('Генерация завершилась ошибкой', 'warning');
    } finally {
      setBusy(false);
      currentProgressMessageId = null;
    }
  });

  requestEl.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
}

previewRagBtn.addEventListener('click', async () => {
  addMessage('user', 'Предпросмотр RAG по текущему запросу и документам', { type: 'request' });
  const loadingId = addMessage('assistant', progressHtml(12, 'Подбор контекста', 'Анализируем документы и запросы'), { type: 'progress' });
  setBusy(true, 'preview');
  try {
    const data = await postForm('/api/rag/preview');
    updateMessage(loadingId, '<div class="success-box">RAG-предпросмотр готов. Результаты добавлены ниже.</div>');
    renderRag(data);
    showToast('RAG-предпросмотр обновлён', 'success');
  } catch (error) {
    const html = `<div class="error-box">${escapeHtml(error.message || String(error))}</div>`;
    ragResultsEl.innerHTML = html;
    updateMessage(loadingId, html);
    showToast('Не удалось выполнить RAG-предпросмотр', 'warning');
  } finally {
    setBusy(false);
  }
});

settingsToggle.addEventListener('click', () => setDrawerOpen(!settingsDrawer.classList.contains('is-open')));
settingsClose.addEventListener('click', () => setDrawerOpen(false));
artifactHistoryToggle?.addEventListener('click', () => setArtifactHistoryOpen(!artifactHistoryDrawer.classList.contains('is-open')));
artifactHistoryClose?.addEventListener('click', () => setArtifactHistoryOpen(false));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    setDrawerOpen(false);
    setArtifactHistoryOpen(false);
  }
});

themeToggle.addEventListener('click', () => setTheme(document.body.dataset.theme === 'dark' ? 'light' : 'dark'));
useRagEl.addEventListener('change', () => {});
ragEmbeddingProviderEl.addEventListener('change', syncEmbeddingUi);
imageEnabledEl?.addEventListener('change', syncImageUi);
filesEl.addEventListener('change', () => {
  updateFilesFromList(filesEl.files || []);
  if ((filesEl.files || []).length) showToast(`Файлов выбрано: ${(filesEl.files || []).length}`, 'success');
});
uploadBox.addEventListener('click', () => filesEl.click());
uploadBox.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    filesEl.click();
  }
});
requestEl.addEventListener('input', () => syncCounter(requestEl, requestCounterEl));
topicEl.addEventListener('input', () => syncCounter(topicEl, topicCounterEl));
document.getElementById('requiredSections').addEventListener('input', (event) => autoResize(event.target));

document.querySelectorAll('textarea').forEach((item) => {
  item.addEventListener('input', () => autoResize(item));
  autoResize(item);
});

mountInlineIcons();
setTheme(localStorage.getItem('gigachort_theme') || 'dark');
syncEmbeddingUi();
syncImageUi();
syncCounter(requestEl, requestCounterEl);
syncCounter(topicEl, topicCounterEl);
renderFiles();
initDragAndDrop();
initPresets();
initComposer();
