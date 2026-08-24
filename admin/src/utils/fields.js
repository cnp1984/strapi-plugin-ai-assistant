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

function cssEscape(value) {
  const text = String(value || '');
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(text);
  }
  return text.replace(/["\\]/g, '\\$&');
}

function ancestorFieldIds(node) {
  const ids = [];
  let el = node;
  for (let depth = 0; depth < 14 && el; depth += 1) {
    if (el.getAttribute) {
      for (const attr of ['data-name', 'name', 'data-field-name', 'data-strapi-field', 'id']) {
        const value = el.getAttribute(attr);
        if (value) ids.push(value);
      }
    }
    const labelled = el.querySelector?.(':scope > label, :scope legend');
    if (labelled?.textContent) ids.push(labelled.textContent.trim());
    el = el.parentElement;
  }
  return ids;
}

function normalizeName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\(default\)/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

function matchesField(ids, fieldName) {
  if (!fieldName) return false;
  const wanted = [fieldName, String(fieldName).split('.').pop()]
    .filter(Boolean)
    .map(normalizeName);
  const list = Array.isArray(ids) ? ids : [ids];
  return list.some((id) => {
    const current = normalizeName(id);
    return wanted.some(
      (name) => current === name || current.endsWith(name) || name.endsWith(current),
    );
  });
}

function setEditorContent(editor, doc) {
  if (!editor?.commands?.setContent) return false;
  try {
    editor.commands.setContent(doc, { emitUpdate: true });
    return true;
  } catch {
    try {
      editor.commands.setContent(doc);
      return true;
    } catch {
      return false;
    }
  }
}

function editorFromNode(node) {
  if (node?.editor?.commands?.setContent) return node.editor;
  if (node?.parentElement?.editor?.commands?.setContent) {
    return node.parentElement.editor;
  }
  return null;
}

function proseMirrorNodes() {
  if (typeof document === 'undefined') return [];
  return [
    ...document.querySelectorAll(
      '.tiptap.ProseMirror, .ProseMirror, .tiptap [contenteditable="true"], [contenteditable="true"].ProseMirror',
    ),
  ];
}

function isEmptyEditor(editor) {
  try {
    return !String(editor.getText?.() || '').trim();
  } catch {
    return true;
  }
}

export function syncTiptapEditor(fieldName, value) {
  const doc = asTiptapDoc(value);
  if (!doc) return;
  const nodes = proseMirrorNodes();
  const named = nodes.filter((node) => {
    const editor = editorFromNode(node);
    if (!editor) return false;
    return matchesField(ancestorFieldIds(node), fieldName);
  });
  const targets = named.length
    ? named
    : nodes.filter((node) => editorFromNode(node)).length === 1
      ? nodes.filter((node) => editorFromNode(node))
      : [];
  for (const node of targets) {
    setEditorContent(editorFromNode(node), doc);
  }
}

export function syncAppliedFields(entries = []) {
  const rich = [];
  for (const [path, value] of entries) {
    if (!path || value == null || value === '') continue;
    const doc = asTiptapDoc(value);
    if (doc) rich.push({ path, doc });
    else syncTextInput(path, value);
  }

  const nodes = proseMirrorNodes();
  const used = new Set();
  for (const item of rich) {
    const match = nodes.find((node) => {
      if (used.has(node)) return false;
      if (!editorFromNode(node)) return false;
      return matchesField(ancestorFieldIds(node), item.path);
    });
    if (match) {
      setEditorContent(editorFromNode(match), item.doc);
      used.add(match);
      item.applied = true;
    }
  }

  const leftover = rich.filter((item) => !item.applied);
  const free = nodes.filter((node) => !used.has(node) && editorFromNode(node));
  leftover.forEach((item, index) => {
    const node =
      free.filter((candidate) => isEmptyEditor(editorFromNode(candidate)))[index] ||
      free[index];
    if (!node) return;
    setEditorContent(editorFromNode(node), item.doc);
    used.add(node);
  });
}

function setNativeValue(element, value) {
  const proto = Object.getPrototypeOf(element);
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(element, value);
  else element.value = value;
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

function syncTextInput(path, value) {
  if (typeof document === 'undefined') return;
  if (typeof value !== 'string' && typeof value !== 'number') return;
  const text = String(value);
  const escaped = cssEscape(path);
  const last = cssEscape(String(path).split('.').pop());
  const selectors = [
    `input[name="${escaped}"]`,
    `textarea[name="${escaped}"]`,
    `[name="${escaped}"] input`,
    `[name="${escaped}"] textarea`,
    `[data-name="${escaped}"] input`,
    `[data-name="${escaped}"] textarea`,
    `input[name="${last}"]`,
    `textarea[name="${last}"]`,
  ];
  const seen = new Set();
  for (const selector of selectors) {
    let nodes = [];
    try {
      nodes = [...document.querySelectorAll(selector)];
    } catch {
      continue;
    }
    for (const node of nodes) {
      if (seen.has(node) || node.disabled) continue;
      seen.add(node);
      if (node.value === text) continue;
      setNativeValue(node, text);
    }
  }
}

function notifyChange(onChange, name, value) {
  if (typeof onChange !== 'function' || !name) return;
  try {
    onChange({
      target: {
        name,
        value,
        type: value && typeof value === 'object' ? 'json' : 'string',
      },
    });
  } catch {
    /* some form handlers only accept (name, value) */
  }
  try {
    onChange(name, value);
  } catch {
    /* some form handlers only accept an event */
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
    notifyChange(onChange, root, nextValues[root]);
  }
  for (const [path, value] of entries) {
    if (!path || value == null || value === '') continue;
    if (path.includes('.')) notifyChange(onChange, path, value);
  }
  return nextValues;
}

function markdownToTiptapDoc(markdown) {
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
  return {
    type: 'doc',
    content: content.length ? content : [{ type: 'paragraph' }],
  };
}

function encodeClientValue(field, value) {
  if (field?.kind !== 'richtext') return value;
  if (field.type === 'richtext' && !field.customField) {
    return typeof value === 'string' ? value : '';
  }
  if (field.type === 'blocks') {
    return typeof value === 'string' ? value : '';
  }
  const doc =
    asTiptapDoc(value) ||
    (typeof value === 'string' ? markdownToTiptapDoc(value) : null);
  if (!doc) return typeof value === 'string' ? value : '';
  return JSON.stringify(doc);
}

export function applyResult(action, result, values, onChange, _mapping, fields = []) {
  if (!result || typeof onChange !== 'function') return { values, entries: [] };

  const setField = (name, value) => {
    notifyChange(onChange, name, value);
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
    return { values, entries: [] };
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
  syncAppliedFields(entries);
  for (const [path, encoded] of richtextPaths) {
    syncTiptapEditor(path.split('.').pop(), encoded);
  }

  if (action === 'all' || action === 'fromUrl') {
    applyAlt();
  }

  return { values: nextValues, entries };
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
