const fs = require('fs/promises');
const path = require('path');
const { CONFIG } = require('./config');

async function selectInputFiles(filePaths = [], options = {}) {
  const maxDocuments = Number(options.maxDocuments || CONFIG.rag.maxDocuments || 20);
  const maxFileBytes = Number(options.maxFileBytes || CONFIG.rag.maxFileBytes || 15 * 1024 * 1024);
  const accepted = [];
  const skipped = [];

  for (const filePath of Array.isArray(filePaths) ? filePaths : []) {
    if (!filePath) continue;
    if (accepted.length >= maxDocuments) {
      skipped.push({ filePath, fileName: path.basename(filePath), reasonCode: 'file_skipped_max_documents' });
      continue;
    }
    let stat;
    try {
      stat = await fs.stat(filePath);
    } catch {
      skipped.push({ filePath, fileName: path.basename(filePath), reasonCode: 'file_skipped_missing' });
      continue;
    }
    if (stat.size > maxFileBytes) {
      skipped.push({ filePath, fileName: path.basename(filePath), size: stat.size, reasonCode: 'file_skipped_too_large' });
      continue;
    }
    accepted.push({ filePath, fileName: path.basename(filePath), size: stat.size });
  }

  return { accepted, skipped };
}

function applyDocumentTextPolicy(text, options = {}) {
  const maxDocumentChars = Number(options.maxDocumentChars || CONFIG.rag.maxDocumentChars || 120000);
  const normalized = String(text || '');
  if (normalized.length <= maxDocumentChars) {
    return { text: normalized, wasTrimmed: false, originalChars: normalized.length, finalChars: normalized.length, reasonCode: null };
  }
  return {
    text: normalized.slice(0, maxDocumentChars),
    wasTrimmed: true,
    originalChars: normalized.length,
    finalChars: maxDocumentChars,
    reasonCode: 'document_trimmed_max_chars',
  };
}

function limitDocumentChunks(chunks = [], options = {}) {
  const maxChunksPerDocument = Number(options.maxChunksPerDocument || CONFIG.rag.maxChunksPerDocument || 32);
  const source = Array.isArray(chunks) ? chunks : [];
  if (source.length <= maxChunksPerDocument) {
    return { chunks: source, trimmed: 0, reasonCode: null };
  }
  return {
    chunks: source.slice(0, maxChunksPerDocument),
    trimmed: source.length - maxChunksPerDocument,
    reasonCode: 'document_trimmed_max_chunks',
  };
}

function summarizeSelection(meta = {}) {
  return {
    acceptedDocuments: Number(meta.acceptedDocuments || 0),
    skippedDocuments: Number(meta.skippedDocuments || 0),
    trimmedDocuments: Number(meta.trimmedDocuments || 0),
    trimmedChunks: Number(meta.trimmedChunks || 0),
    reasonCodes: Array.isArray(meta.reasonCodes) ? meta.reasonCodes : [],
  };
}

module.exports = {
  selectInputFiles,
  applyDocumentTextPolicy,
  limitDocumentChunks,
  summarizeSelection,
};
