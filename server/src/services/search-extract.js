import paths from '../paths';
import searchInventoryMod from '../search-inventory';
import searchTextMod from '../search-text';

const { getByPath } = paths;
const { indexableInventory } = searchInventoryMod;
const { toPlainText } = searchTextMod;

function humanize(name) {
  return String(name || '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
    .trim();
}

function componentAllText(strapi, componentUid, values, out = []) {
  const component = strapi.components[componentUid];
  const attrs = component?.attributes || {};
  for (const [name, attr] of Object.entries(attrs)) {
    if (!attr) continue;
    if (attr.type === 'relation' || attr.type === 'media' || attr.type === 'password') continue;
    const raw = values?.[name];
    if (attr.type === 'component' && attr.repeatable && Array.isArray(raw)) {
      for (const item of raw) componentAllText(strapi, attr.component, item, out);
      continue;
    }
    if (attr.type === 'component' && !attr.repeatable && raw && typeof raw === 'object') {
      componentAllText(strapi, attr.component, raw, out);
      continue;
    }
    if (attr.type === 'dynamiczone' && Array.isArray(raw)) {
      for (const block of raw) {
        if (block?.__component) componentAllText(strapi, block.__component, block, out);
      }
      continue;
    }
    const text = toPlainText(raw);
    if (text) out.push(text);
  }
  return out;
}

function extractDynamicZone(strapi, blocks) {
  if (!Array.isArray(blocks)) return '';
  const parts = [];
  for (const block of blocks) {
    if (!block || typeof block !== 'object' || !block.__component) continue;
    const inner = componentAllText(strapi, block.__component, block);
    if (inner.length) parts.push(inner.join('\n'));
  }
  return parts.join('\n\n');
}

function extractRepeatable(strapi, componentUid, items) {
  if (!Array.isArray(items)) return '';
  const parts = [];
  for (const item of items) {
    const inner = componentAllText(strapi, componentUid, item || {});
    if (inner.length) parts.push(inner.join('\n'));
  }
  return parts.join('\n\n');
}

function extractEntryText({ strapi, contentType, entry, searchExcluded }) {
  const inventory = indexableInventory(strapi, contentType);
  const excluded = new Set(Array.isArray(searchExcluded) ? searchExcluded : []);
  const sections = [];
  for (const field of inventory) {
    if (excluded.has(field.path)) continue;
    const raw = getByPath(entry, field.path);
    let text = '';
    if (field.kind === 'zone') {
      text = extractDynamicZone(strapi, raw);
    } else if (field.kind === 'repeatable') {
      text = extractRepeatable(strapi, field.component, raw);
    } else {
      text = toPlainText(raw);
    }
    if (text && text.trim()) {
      const label = humanize(field.name);
      sections.push(`${label}: ${text.trim()}`);
    }
  }
  return sections.join('\n\n');
}

function pickTitle(entry) {
  const candidates = ['title', 'name', 'headline', 'Title', 'Name'];
  for (const key of candidates) {
    const value = entry?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function pickSlug(strapi, contentType, entry) {
  const attributes = contentType?.attributes || {};
  for (const [name, attr] of Object.entries(attributes)) {
    if (attr?.type === 'uid') {
      const value = entry?.[name];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
  }
  return '';
}

export default () => ({
  extractEntryText,
  pickTitle,
  pickSlug,
});
