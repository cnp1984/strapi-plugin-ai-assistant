import tiptap from './tiptap';

const { tiptapToText, asDoc } = tiptap;

function blocksToText(value) {
  if (!Array.isArray(value)) return '';
  const parts = [];
  for (const block of value) {
    if (!block || typeof block !== 'object') continue;
    if (Array.isArray(block.children)) {
      const line = childrenText(block.children).trim();
      if (line) parts.push(line);
    } else if (typeof block.text === 'string' && block.text.trim()) {
      parts.push(block.text.trim());
    }
  }
  return parts.join('\n\n');
}

function childrenText(children) {
  if (!Array.isArray(children)) return '';
  return children
    .map((child) => {
      if (!child) return '';
      if (typeof child.text === 'string') return child.text;
      if (Array.isArray(child.children)) return childrenText(child.children);
      return '';
    })
    .join('');
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function toPlainText(value) {
  if (value == null) return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '';
    if (/^\s*[[{]/.test(trimmed)) {
      const doc = asDoc(trimmed);
      if (doc) return tiptapToText(doc);
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return blocksToText(parsed);
        if (parsed?.type === 'doc') return tiptapToText(parsed);
      } catch {
        /* not JSON */
      }
    }
    if (/<[a-z][^>]*>/i.test(trimmed)) return stripHtml(trimmed);
    return trimmed;
  }
  if (Array.isArray(value)) return blocksToText(value);
  if (typeof value === 'object') {
    if (value.type === 'doc') return tiptapToText(value);
    if (Array.isArray(value.children)) return blocksToText([value]);
    return '';
  }
  return '';
}

function chunkText(text, options = {}) {
  const size = Math.max(200, Number(options.size) || 1800);
  const overlap = Math.max(0, Math.min(size - 100, Number(options.overlap) || 200));
  const source = String(text || '').replace(/\s+/g, ' ').trim();
  if (!source) return [];
  if (source.length <= size) return [source];

  const chunks = [];
  let index = 0;
  while (index < source.length) {
    const end = Math.min(source.length, index + size);
    let cut = end;
    if (end < source.length) {
      const window = source.slice(index, end);
      const lastSpace = Math.max(window.lastIndexOf('. '), window.lastIndexOf('\n'));
      if (lastSpace > size * 0.6) cut = index + lastSpace + 1;
    }
    const slice = source.slice(index, cut).trim();
    if (slice) chunks.push(slice);
    if (cut >= source.length) break;
    index = cut - overlap;
    if (index < 0) index = 0;
    if (index >= source.length) break;
  }
  return chunks;
}

const SEARCH_INTENT_PREFIXES = [
  /^(quiero|quisiera|necesito)\s+(buscar|encontrar|ver)\s+/i,
  /^(puedes|podrias|podrías)\s+(buscar|encontrar)\s+/i,
  /^busca(me|r)?\s+/i,
  /^encuentra(me)?\s+/i,
  /^(please\s+)?(search\s+for|look(?:ing)?\s+for|find(?:\s+me)?)\s+/i,
  /^find\s+/i,
];

function stripSearchIntent(query) {
  let text = String(query || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  let previous = '';
  while (text !== previous) {
    previous = text;
    for (const pattern of SEARCH_INTENT_PREFIXES) {
      text = text.replace(pattern, '').trim();
    }
  }
  return text || String(query || '').trim();
}

function foldText(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenInText(token, text) {
  if (text.includes(token)) return true;
  const words = text.split(/[^a-z0-9]+/).filter(Boolean);
  return words.some(
    (word) =>
      word.length >= 4 && (word.startsWith(token) || token.startsWith(word)),
  );
}

const SEARCH_STOPWORDS = new Set([
  'a',
  'an',
  'and',
  'del',
  'de',
  'el',
  'en',
  'for',
  'from',
  'la',
  'las',
  'los',
  'of',
  'on',
  'or',
  'the',
  'to',
  'un',
  'una',
  'con',
  'por',
  'que',
  'donde',
  'veo',
  'ver',
  'como',
  'what',
  'where',
  'how',
  'see',
]);

function lexicalOverlap(query, text) {
  const q = foldText(query);
  const t = foldText(text);
  if (!q || !t) return 0;
  if (t.includes(q)) return 1;
  const tokens = [
    ...new Set(
      q
        .split(' ')
        .filter((token) => token.length >= 4 && !SEARCH_STOPWORDS.has(token)),
    ),
  ];
  if (!tokens.length) return 0;
  let hits = 0;
  for (const token of tokens) {
    if (tokenInText(token, t)) hits += 1;
  }
  return hits / tokens.length;
}

function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (!normA || !normB) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export default {
  toPlainText,
  blocksToText,
  chunkText,
  cosine,
  lexicalOverlap,
  stripSearchIntent,
};
