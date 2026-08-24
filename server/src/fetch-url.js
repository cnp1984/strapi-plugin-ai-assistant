import dns from 'node:dns/promises';
import net from 'node:net';

const MAX_BYTES = 1_500_000;
const TIMEOUT_MS = 12_000;
const USER_AGENT =
  'Mozilla/5.0 (compatible; StrapiAIAssistant/1.0)';

function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function ipv4ToInt(ip) {
  const parts = String(ip).split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = (value << 8) + octet;
  }
  return value >>> 0;
}

function inCidr(ip, base, bits) {
  const address = ipv4ToInt(ip);
  const network = ipv4ToInt(base);
  if (address == null || network == null) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (address & mask) === (network & mask);
}

function isPrivateIPv4(ip) {
  return (
    inCidr(ip, '0.0.0.0', 8) ||
    inCidr(ip, '10.0.0.0', 8) ||
    inCidr(ip, '100.64.0.0', 10) ||
    inCidr(ip, '127.0.0.0', 8) ||
    inCidr(ip, '169.254.0.0', 16) ||
    inCidr(ip, '172.16.0.0', 12) ||
    inCidr(ip, '192.0.0.0', 24) ||
    inCidr(ip, '192.0.2.0', 24) ||
    inCidr(ip, '192.168.0.0', 16) ||
    inCidr(ip, '198.18.0.0', 15) ||
    inCidr(ip, '198.51.100.0', 24) ||
    inCidr(ip, '203.0.113.0', 24) ||
    inCidr(ip, '224.0.0.0', 4) ||
    inCidr(ip, '240.0.0.0', 4)
  );
}

function dottedFromInt(value) {
  const n = value >>> 0;
  return `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
}

function decodeNumericHost(host) {
  if (/^\d+$/.test(host)) return dottedFromInt(Number(host));
  if (/^0x[0-9a-f]+$/i.test(host)) return dottedFromInt(parseInt(host, 16));
  return null;
}

function isPrivateIPv6(ip) {
  const host = String(ip || '').toLowerCase();
  if (host === '::1' || host === '::') return true;
  if (host.startsWith('fe8') || host.startsWith('fe9') || host.startsWith('fea') || host.startsWith('feb')) {
    return true;
  }
  if (host.startsWith('fc') || host.startsWith('fd')) return true;
  const mapped = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIPv4(mapped[1]);
  return false;
}

function isPrivateAddress(address) {
  const kind = net.isIP(address);
  if (kind === 4) return isPrivateIPv4(address);
  if (kind === 6) return isPrivateIPv6(address);
  return true;
}

function isPrivateHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local')
  ) {
    return true;
  }
  const numeric = decodeNumericHost(host);
  if (numeric && isPrivateIPv4(numeric)) return true;
  if (net.isIP(host) && isPrivateAddress(host)) return true;
  if (/^(127|10|0)\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;
  if (/^169\.254\./.test(host)) return true;
  if (host.includes(':') && (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd'))) {
    return true;
  }
  return false;
}

function parsePublicUrl(raw) {
  let url;
  try {
    url = new URL(String(raw || '').trim());
  } catch {
    throw fail('That URL is not valid.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw fail('Only http and https URLs are allowed.');
  }
  if (isPrivateHost(url.hostname)) {
    throw fail('That URL cannot be fetched.');
  }
  return url;
}

async function assertPublicUrl(raw) {
  const url = parsePublicUrl(raw);
  let records;
  try {
    records = await dns.lookup(url.hostname, { all: true, verbatim: true });
  } catch {
    throw fail('Could not resolve that URL.');
  }
  if (!records.length || records.some((item) => isPrivateAddress(item.address))) {
    throw fail('That URL cannot be fetched.');
  }
  return url;
}

function googleDocId(url) {
  if (!String(url.hostname || '').includes('docs.google.com')) return '';
  return url.pathname.match(/\/document\/d\/([a-zA-Z0-9_-]+)/)?.[1] || '';
}

function decode(value) {
  return String(value || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function meta(html, names) {
  for (const name of names) {
    const pattern = new RegExp(
      `<meta[^>]+(?:property|name)=["']${name}["'][^>]+content=["']([^"']+)["']`,
      'i',
    );
    const alt = new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${name}["']`,
      'i',
    );
    const match = html.match(pattern) || html.match(alt);
    if (match?.[1]) return decode(match[1]);
  }
  return '';
}

function strip(html) {
  return String(html || '')
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
    .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
}

function extractText(html) {
  const cleaned = strip(html);
  const article =
    cleaned.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1] ||
    cleaned.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ||
    cleaned;
  return decode(article.replace(/<[^>]+>/g, ' ')).slice(0, 8000);
}

function resolveUrl(base, src) {
  try {
    const url = new URL(String(src || '').trim(), base);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return url.href;
  } catch {
    return '';
  }
}

function firstImage(html, pageUrl) {
  const og = meta(html, [
    'og:image',
    'og:image:url',
    'twitter:image',
    'twitter:image:src',
  ]);
  if (og) {
    const href = resolveUrl(pageUrl, og);
    if (href) return href;
  }
  const article = html.match(/<article\b[^>]*>[\s\S]*?<\/article>/i)?.[0] || html;
  for (const match of article.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
    const src = match[1];
    if (/svg|pixel|spacer|1x1|logo|icon|sprite|tracking|gravatar|emoji|badge/i.test(src)) {
      continue;
    }
    const href = resolveUrl(pageUrl, src);
    if (href) return href;
  }
  return '';
}

function looksLikeLoginWall(html, text) {
  const haystack = `${html.slice(0, 4000)} ${text}`.toLowerCase();
  return (
    text.length < 120 &&
    /sign in|log in|join now|authwall|login to continue|create an account/.test(
      haystack,
    )
  );
}

async function fetchPage(rawUrl) {
  const url = await assertPublicUrl(rawUrl);
  const docId = googleDocId(url);
  const href = docId
    ? `https://docs.google.com/document/d/${docId}/export?format=txt`
    : url.href;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let response;
  try {
    response = await fetch(href, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        Accept: docId
          ? 'text/plain,*/*;q=0.8'
          : 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'User-Agent': USER_AGENT,
      },
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw fail('The page took too long to respond.', 504);
    }
    throw fail('Could not fetch that URL.', 502);
  } finally {
    clearTimeout(timer);
  }

  if (response.url) {
    await assertPublicUrl(response.url);
  }

  if (!response.ok) {
    throw fail(
      docId
        ? 'Could not read that Google Doc. Share it with “Anyone with the link”, or download it as .docx/.pdf and upload the file.'
        : `The page returned ${response.status}.`,
      502,
    );
  }

  const type = String(response.headers.get('content-type') || '').toLowerCase();
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > MAX_BYTES) {
    throw fail('That page is too large to import.');
  }

  if (docId) {
    const raw = new TextDecoder('utf-8').decode(buffer).trim();
    const text = /<html[\s>]/i.test(raw) ? extractText(raw) : raw;
    if (text.length < 40 || looksLikeLoginWall(raw, text)) {
      throw fail(
        'Could not read that Google Doc. Share it with “Anyone with the link”, or download it as .docx/.pdf and upload the file.',
      );
    }
    const title =
      text
        .split('\n')
        .map((line) => line.trim())
        .find(Boolean) || 'Google Doc';
    return {
      url: url.href,
      title: title.slice(0, 120),
      description: '',
      text: text.slice(0, 8000),
      imageUrl: '',
    };
  }

  if (/text\/plain/.test(type)) {
    const text = new TextDecoder('utf-8').decode(buffer).trim();
    if (text.length < 40) {
      throw fail('Could not read enough text from that URL.');
    }
    const title =
      text
        .split('\n')
        .map((line) => line.trim())
        .find(Boolean) || url.href;
    return {
      url: url.href,
      title: title.slice(0, 120),
      description: '',
      text: text.slice(0, 8000),
      imageUrl: '',
    };
  }

  if (type && !/text\/html|application\/xhtml/.test(type)) {
    throw fail('That URL is not a web page.');
  }

  const html = new TextDecoder('utf-8').decode(buffer);
  const title =
    meta(html, ['og:title', 'twitter:title']) ||
    decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
  const description = meta(html, [
    'og:description',
    'twitter:description',
    'description',
  ]);
  const text = extractText(html);
  const combined = [title, description, text].filter(Boolean).join('\n\n');

  if (looksLikeLoginWall(html, combined) || combined.length < 40) {
    throw fail(
      url.hostname.includes('linkedin.')
        ? 'LinkedIn did not expose the post. Copy the text into Brief, or use a public article URL.'
        : 'Could not read enough text from that URL. Copy the content into Brief instead.',
    );
  }

  return {
    url: url.href,
    title,
    description,
    text: combined.slice(0, 8000),
    imageUrl: firstImage(html, url.href),
  };
}

export default {
  USER_AGENT,
  fetchPage,
  parsePublicUrl,
  assertPublicUrl,
};
