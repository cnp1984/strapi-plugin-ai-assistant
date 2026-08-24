import paths from './paths';
import tiptap from './tiptap';

const {  getByPath  } = paths;
const {  tiptapToText  } = tiptap;

const TEXT_KEYS = new Set([
  'Title',
  'tittle',
  'title',
  'name',
  'headline',
  'Description',
  'description',
  'excerpt',
  'summary',
  'teaser',
  'eyebrow',
  'sub_title',
  'navigationTitle',
  'Paragraph',
  'body',
  'siteName',
]);

function isMedia(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const mime = typeof value.mime === 'string' ? value.mime : '';
  return mime.startsWith('image/') && Boolean(value.id || value.documentId);
}

function collectImages(value, found = [], seen = new Set()) {
  if (!value || typeof value !== 'object') return found;
  if (seen.has(value)) return found;
  seen.add(value);

  if (Array.isArray(value)) {
    for (const item of value) collectImages(item, found, seen);
    return found;
  }

  if (isMedia(value)) {
    const id = value.id ?? value.documentId;
    if (!found.some((item) => (item.id ?? item.documentId) === id)) {
      found.push(value);
    }
    return found;
  }

  for (const item of Object.values(value)) {
    collectImages(item, found, seen);
  }
  return found;
}

function collectText(value, parts = [], seen = new Set()) {
  if (!value || typeof value !== 'object') return parts;
  if (seen.has(value)) return parts;
  seen.add(value);

  if (Array.isArray(value)) {
    for (const item of value) collectText(item, parts, seen);
    return parts;
  }

  if (value.type === 'doc') {
    const text = tiptapToText(value);
    if (text) parts.push(text);
    return parts;
  }

  for (const [key, item] of Object.entries(value)) {
    if (!TEXT_KEYS.has(key)) {
      if (item && typeof item === 'object') collectText(item, parts, seen);
      continue;
    }
    if (typeof item === 'string' && item.trim()) {
      parts.push(item.trim());
    } else {
      const text = tiptapToText(item);
      if (text) parts.push(text);
    }
  }

  return parts;
}

function textAt(values, path) {
  if (!path) return '';
  const raw = getByPath(values, path);
  if (typeof raw === 'string') return raw.trim();
  return tiptapToText(raw);
}

function titleFromValues(values, mapping = {}) {
  const mapped = textAt(values, mapping.title);
  if (mapped) return mapped;
  const cardTitle = values?.card?.Title;
  const pageTitle = values?.Title;
  const siteName = values?.siteName;
  const raw = [cardTitle, pageTitle, siteName].find(
    (item) => typeof item === 'string' && item.trim(),
  );
  return raw?.trim() || '';
}

function teaserFromValues(values, mapping = {}) {
  const mapped = textAt(values, mapping.teaser);
  if (mapped) return mapped;
  const teaser = values?.card?.Description;
  return typeof teaser === 'string' ? teaser.trim() : '';
}

function bodyFromValues(values, mapping = {}) {
  const mapped = textAt(values, mapping.body);
  if (mapped) return mapped;
  return tiptapToText(values?.body || values?.card?.body);
}

function flattenContent(values, limit = 8000, fields = []) {
  const mapped = (Array.isArray(fields) ? fields : Object.values(fields || {}))
    .map((field) => textAt(values, field.path || field))
    .filter(Boolean);
  const parts = [...mapped, ...collectText(values)];
  const text = parts.filter(Boolean).join('\n\n');
  return text.length > limit ? `${text.slice(0, limit)}\n…` : text;
}

function imagesFromValues(values) {
  return collectImages(values).map((image) => ({
    id: image.id,
    documentId: image.documentId,
    name: image.name || image.hash || '',
    alternativeText: image.alternativeText || '',
    url: image.url || '',
  }));
}

export default {
  titleFromValues,
  teaserFromValues,
  bodyFromValues,
  flattenContent,
  imagesFromValues,
  textAt,
};
