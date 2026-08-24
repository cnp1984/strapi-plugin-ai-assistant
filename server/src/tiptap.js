function asDoc(value) {
  if (!value) return null;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed?.type === 'doc' ? parsed : null;
    } catch {
      return null;
    }
  }
  if (typeof value === 'object' && value.type === 'doc') return value;
  return null;
}

function walkText(node) {
  if (!node) return '';
  if (typeof node.text === 'string') return node.text;
  const inner = Array.isArray(node.content)
    ? node.content.map(walkText).join('')
    : '';
  if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'blockquote') {
    return `${inner}\n\n`;
  }
  if (node.type === 'listItem') return `- ${inner}\n`;
  if (node.type === 'hardBreak') return '\n';
  return inner;
}

function tiptapToText(value) {
  const doc = asDoc(value);
  if (!doc) return typeof value === 'string' ? value.trim() : '';
  return walkText(doc).replace(/\n{3,}/g, '\n\n').trim();
}

function textNode(text, marks) {
  const node = { type: 'text', text };
  if (marks?.length) node.marks = marks;
  return node;
}

function parseInline(text) {
  const nodes = [];
  const pattern =
    /(\*\*[^*]+\*\*|\*[^*]+\*|_[^_]+_|\[([^\]]+)\]\(([^)]+)\))/g;
  let last = 0;
  let match;

  while ((match = pattern.exec(text))) {
    if (match.index > last) {
      nodes.push(textNode(text.slice(last, match.index)));
    }

    const token = match[0];
    if (token.startsWith('**')) {
      nodes.push(textNode(token.slice(2, -2), [{ type: 'bold' }]));
    } else if (token.startsWith('*') || token.startsWith('_')) {
      nodes.push(textNode(token.slice(1, -1), [{ type: 'italic' }]));
    } else if (match[2] && match[3]) {
      nodes.push(
        textNode(match[2], [{ type: 'link', attrs: { href: match[3] } }]),
      );
    }

    last = match.index + token.length;
  }

  if (last < text.length) nodes.push(textNode(text.slice(last)));
  return nodes.length ? nodes : [textNode(text)];
}

function markdownToTiptap(markdown) {
  const source = String(markdown || '').replace(/\r\n/g, '\n').trim();
  if (!source) {
    return { type: 'doc', content: [{ type: 'paragraph' }] };
  }

  const content = [];
  let listItems = [];
  let listType = null;

  const flushList = () => {
    if (!listItems.length || !listType) return;
    content.push({ type: listType, content: listItems });
    listItems = [];
    listType = null;
  };

  const pushParagraph = (text) => {
    content.push({ type: 'paragraph', content: parseInline(text) });
  };

  for (const raw of source.split('\n')) {
    const line = raw.trimEnd();
    const heading = /^(#{2,4})\s+(.+)$/.exec(line);
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    const ordered = /^\d+\.\s+(.+)$/.exec(line);
    const quote = /^>\s+(.+)$/.exec(line);

    if (!line.trim()) {
      flushList();
      continue;
    }

    if (heading) {
      flushList();
      content.push({
        type: 'heading',
        attrs: { level: Math.min(heading[1].length, 4) },
        content: parseInline(heading[2]),
      });
      continue;
    }

    if (bullet) {
      if (listType && listType !== 'bulletList') flushList();
      listType = 'bulletList';
      listItems.push({
        type: 'listItem',
        content: [{ type: 'paragraph', content: parseInline(bullet[1]) }],
      });
      continue;
    }

    if (ordered) {
      if (listType && listType !== 'orderedList') flushList();
      listType = 'orderedList';
      listItems.push({
        type: 'listItem',
        content: [{ type: 'paragraph', content: parseInline(ordered[1]) }],
      });
      continue;
    }

    if (quote) {
      flushList();
      content.push({
        type: 'blockquote',
        content: [{ type: 'paragraph', content: parseInline(quote[1]) }],
      });
      continue;
    }

    flushList();
    pushParagraph(line.trim());
  }

  flushList();
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function inlineHtml(text) {
  return escapeHtml(text)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
}

function markdownToHtml(markdown) {
  const source = String(markdown || '').replace(/\r\n/g, '\n').trim();
  if (!source) return '';

  const html = [];
  let listItems = [];
  let listTag = null;

  const flushList = () => {
    if (!listItems.length || !listTag) return;
    html.push(`<${listTag}>${listItems.join('')}</${listTag}>`);
    listItems = [];
    listTag = null;
  };

  for (const raw of source.split('\n')) {
    const line = raw.trimEnd();
    const heading = /^(#{2,4})\s+(.+)$/.exec(line);
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    const ordered = /^\d+\.\s+(.+)$/.exec(line);

    if (!line.trim()) {
      flushList();
      continue;
    }
    if (heading) {
      flushList();
      const level = Math.min(heading[1].length, 4);
      html.push(`<h${level}>${inlineHtml(heading[2])}</h${level}>`);
      continue;
    }
    if (bullet) {
      if (listTag && listTag !== 'ul') flushList();
      listTag = 'ul';
      listItems.push(`<li>${inlineHtml(bullet[1])}</li>`);
      continue;
    }
    if (ordered) {
      if (listTag && listTag !== 'ol') flushList();
      listTag = 'ol';
      listItems.push(`<li>${inlineHtml(ordered[1])}</li>`);
      continue;
    }
    flushList();
    html.push(`<p>${inlineHtml(line.trim())}</p>`);
  }

  flushList();
  return html.join('');
}

function textChild(text) {
  return { type: 'text', text: String(text || '') };
}

function markdownToBlocks(markdown) {
  const source = String(markdown || '').replace(/\r\n/g, '\n').trim();
  if (!source) {
    return [{ type: 'paragraph', children: [textChild('')] }];
  }

  const blocks = [];
  for (const raw of source.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const heading = /^(#{2,4})\s+(.+)$/.exec(line);
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    if (heading) {
      blocks.push({
        type: 'heading',
        level: Math.min(heading[1].length, 4),
        children: [textChild(heading[2])],
      });
      continue;
    }
    if (bullet) {
      blocks.push({
        type: 'list',
        format: 'unordered',
        children: [
          {
            type: 'list-item',
            children: [textChild(bullet[1])],
          },
        ],
      });
      continue;
    }
    blocks.push({
      type: 'paragraph',
      children: [textChild(line)],
    });
  }

  return blocks.length ? blocks : [{ type: 'paragraph', children: [textChild('')] }];
}

export default {
  asDoc,
  tiptapToText,
  markdownToTiptap,
  markdownToHtml,
  markdownToBlocks,
};
