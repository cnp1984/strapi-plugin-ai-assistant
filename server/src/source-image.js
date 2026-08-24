import fetchUrl from './fetch-url';
import paths from './paths';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const {  assertPublicUrl, USER_AGENT  } = fetchUrl;
const {  getByPath  } = paths;

const MIN_BYTES = 8_000;
const MAX_BYTES = 4_000_000;
const TIMEOUT_MS = 10_000;

function asString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function extFor(mime, name) {
  const type = String(mime || '').toLowerCase();
  const file = String(name || '').toLowerCase();
  if (type.includes('png') || file.endsWith('.png')) return { mime: 'image/png', ext: 'png' };
  if (type.includes('webp') || file.endsWith('.webp')) return { mime: 'image/webp', ext: 'webp' };
  if (type.includes('gif') || file.endsWith('.gif')) return { mime: 'image/gif', ext: 'gif' };
  return { mime: 'image/jpeg', ext: 'jpg' };
}

function isUsefulImage(buffer, name = '', size = {}) {
  if (!buffer || buffer.length < MIN_BYTES || buffer.length > MAX_BYTES) return false;
  const file = String(name || '').toLowerCase();
  if (/\.(svg|emf|wmf)$/i.test(file)) return false;
  if (/icon|logo|sprite|emoji|favicon|bullet/.test(file)) return false;
  if (size.width && size.height && (size.width < 160 || size.height < 160)) {
    return false;
  }
  return true;
}

function scanEmbeddedFiles(data, start, endMarker, mime, ext) {
  const found = [];
  let from = 0;
  while (from < data.length) {
    const begin = data.indexOf(start, from);
    if (begin < 0) break;
    const finish = data.indexOf(endMarker, begin + start.length);
    if (finish < 0) break;
    const slice = data.subarray(begin, finish + endMarker.length);
    if (isUsefulImage(slice, `document.${ext}`)) {
      found.push({
        buffer: Buffer.from(slice),
        mime,
        name: `document-${found.length + 1}.${ext}`,
      });
    }
    from = finish + endMarker.length;
  }
  return found;
}

function scanPdfBytes(buffer) {
  const data = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const jpeg = scanEmbeddedFiles(
    data,
    Buffer.from([0xff, 0xd8, 0xff]),
    Buffer.from([0xff, 0xd9]),
    'image/jpeg',
    'jpg',
  );
  const png = scanEmbeddedFiles(
    data,
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]),
    'image/png',
    'png',
  );
  return [...jpeg, ...png];
}

async function rasterToJpeg(image, index) {
  if (!image?.width || !image?.height || !image.data) return null;
  if (image.width < 160 || image.height < 160) return null;
  let sharp;
  try {
    sharp = require('sharp');
  } catch {
    return null;
  }
  try {
    const buffer = await sharp(image.data, {
      raw: {
        width: image.width,
        height: image.height,
        channels: image.channels || 3,
      },
    })
      .jpeg({ quality: 86 })
      .toBuffer();
    if (!isUsefulImage(buffer, `document-${index + 1}.jpg`, image)) return null;
    return {
      buffer,
      mime: 'image/jpeg',
      name: `document-${index + 1}.jpg`,
      width: image.width,
      height: image.height,
    };
  } catch {
    return null;
  }
}

async function imagesFromPdfjs(buffer) {
  let unpdf;
  try {
    unpdf = await import('unpdf');
  } catch {
    return [];
  }
  const data = new Uint8Array(buffer);
  const pdf = await unpdf.getDocumentProxy(data, {
    maxImageSize: 16_777_216,
    isOffscreenCanvasSupported: false,
    disableFontFace: true,
  });
  const pages = Math.min(Number(pdf.numPages) || 1, 8);
  const rasters = [];
  for (let page = 1; page <= pages; page += 1) {
    try {
      const extracted = await unpdf.extractImages(pdf, page);
      rasters.push(...extracted);
    } catch {
      // Some pages have image XObjects pdf.js cannot resolve yet.
    }
  }
  const images = [];
  for (const raster of rasters) {
    const encoded = await rasterToJpeg(raster, images.length);
    if (encoded) images.push(encoded);
  }
  return images.sort(
    (a, b) => (b.width * b.height || b.buffer.length) - (a.width * a.height || a.buffer.length),
  );
}

async function imagesFromDocx(buffer) {
  let JSZip;
  try {
    JSZip = require('jszip');
  } catch {
    return [];
  }
  const zip = await JSZip.loadAsync(buffer);
  const files = Object.keys(zip.files)
    .filter((name) => /^word\/media\//i.test(name) && !zip.files[name].dir)
    .sort();
  const images = [];
  for (const name of files) {
    const bytes = await zip.files[name].async('nodebuffer');
    if (!isUsefulImage(bytes, name)) continue;
    const meta = extFor('', name);
    images.push({
      buffer: bytes,
      mime: meta.mime,
      name: path.basename(name) || `document.${meta.ext}`,
    });
  }
  return images;
}

async function imagesFromPdf(buffer) {
  try {
    const decoded = await imagesFromPdfjs(buffer);
    if (decoded.length) return decoded;
  } catch {
    // Fall through to a raw JPEG/PNG scan.
  }
  return scanPdfBytes(buffer);
}

async function imagesFromDocument(buffer, kind) {
  if (kind === 'docx') return imagesFromDocx(buffer);
  if (kind === 'pdf') return imagesFromPdf(buffer);
  return [];
}

async function fetchRemoteImage(rawUrl) {
  const href = asString(rawUrl);
  if (!href) return null;
  let url;
  try {
    url = await assertPublicUrl(href);
  } catch {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url.href, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        'User-Agent': USER_AGENT,
      },
    });
    if (!response.ok) return null;
    if (response.url) {
      try {
        await assertPublicUrl(response.url);
      } catch {
        return null;
      }
    }
    const type = String(response.headers.get('content-type') || '').toLowerCase();
    if (type && !type.startsWith('image/')) return null;
    if (type.includes('svg')) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!isUsefulImage(bytes, url.pathname)) return null;
    const meta = extFor(type, url.pathname);
    return {
      buffer: bytes,
      mime: meta.mime,
      name: path.basename(url.pathname) || `article.${meta.ext}`,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function uploadImage(strapi, image, alt) {
  if (!image?.buffer?.length) return null;
  const meta = extFor(image.mime, image.name);
  const filename = (image.name || `source.${meta.ext}`).replace(/[^\w.-]+/g, '-');
  const tmp = path.join(os.tmpdir(), `ai-img-${Date.now()}-${filename}`);
  await fs.promises.writeFile(tmp, image.buffer);
  try {
    const uploaded = await strapi.plugin('upload').service('upload').upload({
      data: {
        fileInfo: {
          name: filename,
          alternativeText: asString(alt) || filename,
        },
      },
      files: {
        filepath: tmp,
        path: tmp,
        originalFilename: filename,
        mimetype: meta.mime,
        size: image.buffer.length,
      },
    });
    const record = Array.isArray(uploaded) ? uploaded[0] : uploaded;
    return record || null;
  } finally {
    await fs.promises.unlink(tmp).catch(() => {});
  }
}

function includedImageFields(typeConfig) {
  return (typeConfig?.fields || []).filter(
    (field) => field.included && field.kind === 'media',
  );
}

function hasMediaValue(value) {
  if (value == null || value === '') return false;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object') return false;
  return Boolean(value.id || value.documentId);
}

function publicFile(file) {
  if (!file || typeof file !== 'object') return null;
  const record = file.data && typeof file.data === 'object' ? file.data : file;
  try {
    return JSON.parse(JSON.stringify(record));
  } catch {
    return {
      id: record.id,
      documentId: record.documentId,
      name: record.name,
      alternativeText: record.alternativeText,
      caption: record.caption,
      width: record.width,
      height: record.height,
      formats: record.formats,
      hash: record.hash,
      ext: record.ext,
      mime: record.mime,
      size: record.size,
      url: record.url,
      previewUrl: record.previewUrl,
      provider: record.provider,
    };
  }
}

async function attachSourceImages(strapi, source, typeConfig, alt, values) {
  let fields = includedImageFields(typeConfig);
  if (values && typeof values === 'object') {
    fields = fields.filter((field) => !hasMediaValue(getByPath(values, field.path)));
  }
  if (!fields.length) return [];

  let image = Array.isArray(source?.images) ? source.images[0] : null;
  if (!image && source?.imageUrl) {
    image = await fetchRemoteImage(source.imageUrl);
  }
  if (!image) return [];

  const uploaded = await uploadImage(strapi, image, alt);
  if (!uploaded?.id) return [];
  const file = publicFile(uploaded);
  return fields.map((field) => ({
    path: field.path,
    id: uploaded.id,
    file,
  }));
}

function publicSource(source) {
  if (!source || typeof source !== 'object') return null;
  return {
    url: source.url || '',
    title: source.title || '',
    description: source.description || '',
    kind: source.kind || '',
    imageUrl: source.imageUrl || '',
    imageCount: Array.isArray(source.images)
      ? source.images.length
      : Number(source.imageCount) || (source.imageUrl ? 1 : 0),
  };
}

export default {
  imagesFromDocument,
  fetchRemoteImage,
  uploadImage,
  includedImageFields,
  attachSourceImages,
  publicFile,
  publicSource,
};
