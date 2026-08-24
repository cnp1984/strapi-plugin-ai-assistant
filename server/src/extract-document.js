import sourceImage from './source-image';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const MAX_BYTES = 6_000_000;
const MAX_CHARS = 12_000;

function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function asString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function decodeBase64(raw) {
  const value = asString(raw);
  const payload = value.includes(',') ? value.slice(value.indexOf(',') + 1) : value;
  if (!payload) throw fail('The document is empty.');
  return Buffer.from(payload, 'base64');
}

function firstTitle(text, fallback) {
  const line = String(text || '')
    .split('\n')
    .map((item) => item.replace(/^#+\s*/, '').trim())
    .find((item) => item.length > 3);
  return (line || fallback || 'Document').slice(0, 120);
}

function clipText(text) {
  const clean = String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (clean.length <= MAX_CHARS) return clean;
  return `${clean.slice(0, MAX_CHARS)}\n\n[Document truncated]`;
}

function kindOf(name, mime) {
  const file = String(name || '').toLowerCase();
  const type = String(mime || '').toLowerCase();
  if (file.endsWith('.docx') || type.includes('wordprocessingml')) return 'docx';
  if (file.endsWith('.pdf') || type === 'application/pdf') return 'pdf';
  if (file.endsWith('.txt') || file.endsWith('.md') || type.startsWith('text/')) {
    return 'text';
  }
  if (file.endsWith('.doc') && !file.endsWith('.docx')) return 'doc';
  return '';
}

async function extractPdf(buffer) {
  let pdfParse;
  try {
    pdfParse = require('pdf-parse');
  } catch {
    throw fail('PDF support is not installed on the server.');
  }
  const parsed = await pdfParse(buffer);
  return {
    title: asString(parsed.info?.Title),
    text: asString(parsed.text),
  };
}

async function extractDocx(buffer) {
  let mammoth;
  try {
    mammoth = require('mammoth');
  } catch {
    throw fail('Word support is not installed on the server.');
  }
  const parsed = await mammoth.convertToMarkdown({ buffer });
  return { title: '', text: asString(parsed.value) };
}

async function extractFromBuffer({ buffer, name, mime }) {
  if (!buffer?.length) throw fail('The document is empty.');
  if (buffer.length > MAX_BYTES) {
    throw fail('That file is too large. Use a document under 6 MB.');
  }

  const kind = kindOf(name, mime);
  if (kind === 'doc') {
    throw fail('Old .doc files are not supported. Save the file as .docx or PDF.');
  }

  let extracted;
  if (kind === 'pdf') extracted = await extractPdf(buffer);
  else if (kind === 'docx') extracted = await extractDocx(buffer);
  else if (kind === 'text') extracted = { title: '', text: buffer.toString('utf8') };
  else {
    throw fail(
      'Use a PDF, Word (.docx), or text file. In Google Docs: File → Download → .docx or .pdf.',
    );
  }

  const text = clipText(extracted.text);
  if (text.length < 40) {
    throw fail(
      'Could not read enough text from that file. If it is a scan, export a text PDF or copy the content into Brief.',
    );
  }

  let images = [];
  try {
    images = await sourceImage.imagesFromDocument(buffer, kind);
  } catch {
    images = [];
  }

  return {
    url: name || 'uploaded-document',
    title: extracted.title || firstTitle(text, name),
    text,
    kind,
    images,
  };
}

async function extractUploaded(input) {
  if (!input || typeof input !== 'object') return null;
  const name = asString(input.name);
  const mime = asString(input.type || input.mime);
  const buffer = Buffer.isBuffer(input.buffer)
    ? input.buffer
    : decodeBase64(input.content || input.data);
  return extractFromBuffer({ buffer, name, mime });
}

export default {
  extractUploaded,
  extractFromBuffer,
  MAX_BYTES,
  MAX_CHARS,
};
