function nestAt(object, keys, value) {
  const [head, ...tail] = keys;
  const child =
    object?.[head] && typeof object[head] === 'object' && !Array.isArray(object[head])
      ? object[head]
      : {};
  return {
    ...object,
    [head]: tail.length ? nestAt(child, tail, value) : value,
  };
}

function setAtPath(values, path, value) {
  const parts = String(path).split('.');
  const root = parts[0];
  if (parts.length === 1) return { root, next: value };
  const current =
    values?.[root] && typeof values[root] === 'object' && !Array.isArray(values[root])
      ? values[root]
      : {};
  return { root, next: nestAt(current, parts.slice(1), value) };
}

export function typeConfig(settings, uid) {
  return settings?.contentTypes?.find((item) => item.uid === uid) || null;
}

export function capabilities(type, values = {}) {
  const images = collectFormImages(values);
  const writing = Boolean(type?.capabilities?.writing);
  const titles = Boolean(type?.capabilities?.titles);
  const seo = Boolean(type?.capabilities?.seo);
  return {
    writing,
    titles,
    seo,
    compose: writing || titles || seo,
    alt: images.length > 0,
    images,
    any: writing || titles || seo || images.length > 0,
  };
}

export function collectFormImages(value, found = [], seen = new Set()) {
  if (!value || typeof value !== 'object') return found;
  if (seen.has(value)) return found;
  seen.add(value);

  if (Array.isArray(value)) {
    for (const item of value) collectFormImages(item, found, seen);
    return found;
  }

  const mime = typeof value.mime === 'string' ? value.mime : '';
  if (mime.startsWith('image/') && (value.id || value.documentId)) {
    const id = value.id ?? value.documentId;
    if (!found.some((item) => (item.id ?? item.documentId) === id)) {
      found.push(value);
    }
    return found;
  }

  for (const item of Object.values(value)) {
    collectFormImages(item, found, seen);
  }
  return found;
}

function patchMedia(value, updates, seen = new Set()) {
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value)) return value;
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => patchMedia(item, updates, seen));
  }

  const id = value.id ?? value.documentId;
  const next = updates.get(id);
  if (next && typeof value.mime === 'string' && value.mime.startsWith('image/')) {
    return { ...value, alternativeText: next };
  }

  const clone = { ...value };
  for (const [key, item] of Object.entries(clone)) {
    clone[key] = patchMedia(item, updates, seen);
  }
  return clone;
}

function asTiptapDoc(value) {
  if (!value) return null;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed?.type === 'doc' ? parsed : null;
    } catch {
      return null;
    }
  }
  return value.type === 'doc' ? value : null;
}

function slugify(text) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function syncTiptapEditor(fieldName, value) {
  if (typeof document === 'undefined') return;
  const doc = asTiptapDoc(value);
  if (!doc) return;

  const nodes = [
    ...document.querySelectorAll('.tiptap.ProseMirror, .ProseMirror'),
  ];
  const named = nodes.filter((node) => {
    if (!node.editor?.commands?.setContent) return false;
    const wrap = node.closest('[data-name], [name], [id]');
    const id = wrap?.getAttribute('data-name') || wrap?.getAttribute('name') || wrap?.id || '';
    return id === fieldName || id.endsWith(`.${fieldName}`);
  });
  const editors = named.length
    ? named.map((node) => node.editor)
    : nodes.filter((node) => node.editor).length === 1
      ? [nodes.find((node) => node.editor).editor]
      : [];

  for (const editor of editors) {
    try {
      editor.commands.setContent(doc, { emitUpdate: true });
    } catch {
      editor.commands.setContent(doc);
    }
  }
}

function applyMany(values, onChange, entries) {
  const nextValues = { ...values };
  const roots = new Set();
  for (const [path, value] of entries) {
    if (!path || value == null || value === '') continue;
    const { root, next } = setAtPath(nextValues, path, value);
    nextValues[root] = next;
    roots.add(root);
  }
  for (const root of roots) {
    onChange(root, nextValues[root]);
  }
  for (const [path, value] of entries) {
    if (!path || value == null || value === '') continue;
    if (path.includes('.')) onChange(path, value);
  }
  return nextValues;
}

function markdownToTiptapJson(markdown) {
  const content = [];
  for (const line of String(markdown || '').split('\n')) {
    if (!line.trim()) continue;
    const heading = /^(#{2,4})\s+(.+)$/.exec(line.trim());
    if (heading) {
      content.push({
        type: 'heading',
        attrs: { level: Math.min(heading[1].length, 4) },
        content: [{ type: 'text', text: heading[2] }],
      });
      continue;
    }
    content.push({
      type: 'paragraph',
      content: [{ type: 'text', text: line.trim() }],
    });
  }
  return JSON.stringify({
    type: 'doc',
    content: content.length ? content : [{ type: 'paragraph' }],
  });
}

function encodeClientValue(field, value) {
  if (field?.kind !== 'richtext') return value;
  if (typeof value === 'string' && !value.trim().startsWith('{')) {
    return markdownToTiptapJson(value);
  }
  return typeof value === 'string' ? value : JSON.stringify(value);
}

export function applyResult(action, result, values, onChange, _mapping, fields = []) {
  if (!result || typeof onChange !== 'function') return values;

  const setField = (name, value) => {
    onChange(name, value);
  };

  const applyAlt = () => {
    if (!result.items?.length) return;
    const updates = new Map(
      result.items.map((item) => [item.id, item.alternativeText]),
    );
    for (const [key, value] of Object.entries(values || {})) {
      if (value && typeof value === 'object') {
        setField(key, patchMedia(value, updates));
      }
    }
  };

  if (action === 'alt') {
    applyAlt();
    return;
  }

  const generated = result.fields || {};
  const inventory = fields.length
    ? fields.filter((field) => field.included !== false)
    : Object.keys(generated).map((path) => ({ path, kind: 'text' }));
  const known = new Set(inventory.map((field) => field.path));
  for (const path of Object.keys(generated)) {
    if (!known.has(path)) {
      inventory.push({
        path,
        kind:
          generated[path] && typeof generated[path] === 'object'
            ? 'media'
            : 'text',
      });
      known.add(path);
    }
  }
  const entries = [];
  const richtextPaths = [];

  for (const field of inventory) {
    const value = generated[field.path];
    if (value == null || value === '') continue;
    const encoded = encodeClientValue(field, value);
    entries.push([field.path, encoded]);
    if (field.kind === 'richtext') richtextPaths.push([field.path, encoded]);
  }

  const titleText = inventory.find(
    (field) => field.kind === 'text' && generated[field.path],
  );
  if (
    titleText &&
    'slug' in (values || {}) &&
    !String(values.slug || '').trim()
  ) {
    const slug = slugify(generated[titleText.path]);
    if (slug) entries.push(['slug', slug]);
  }

  const nextValues = applyMany(values, onChange, entries);
  for (const [path, encoded] of richtextPaths) {
    syncTiptapEditor(path.split('.').pop(), encoded);
  }

  if (action === 'all' || action === 'fromUrl') {
    applyAlt();
  }

  return nextValues;
}

function previewValue(value) {
  if (value && typeof value === 'object') {
    return value.name || value.url || 'Image ready — click Apply to insert it.';
  }
  return String(value);
}

export function previewLines(action, result, source, fields = []) {
  if (!result) return [];
  if (action === 'alt') {
    return (result.items || []).map((item) => [
      item.name || `Image ${item.id}`,
      item.alternativeText,
    ]);
  }
  const lines = [];
  if (source?.url) lines.push(['Source', source.url]);
  const generated = result.fields || {};
  const labels = new Map(
    (fields || []).map((field) => [field.path, field.label || field.path]),
  );
  for (const [path, value] of Object.entries(generated)) {
    if (!value) continue;
    lines.push([labels.get(path) || path, previewValue(value)]);
  }
  if (result.items?.length) {
    lines.push([
      'Alt text',
      result.items
        .map((item) => `${item.name || item.id}: ${item.alternativeText}`)
        .join('\n'),
    ]);
  }
  if (result.imageNote) {
    lines.push(['Image', result.imageNote]);
  }
  return lines;
}

export function mediaPreviews(result) {
  return Object.entries(result?.fields || {})
    .filter(([, value]) => value && typeof value === 'object' && value.url)
    .map(([path, file]) => ({ path, file }));
}
