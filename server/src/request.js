import fs from 'node:fs';

function asObject(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed
        : {};
    } catch {
      return {};
    }
  }
  return {};
}

function firstFile(files) {
  if (!files || typeof files !== 'object') return null;
  const raw = files.document || files.file || files.files;
  const item = Array.isArray(raw) ? raw[0] : raw;
  return item || null;
}

function readUploadedFile(file) {
  const filepath = file?.filepath || file?.path;
  if (!filepath) return null;
  try {
    const buffer = fs.readFileSync(filepath);
    return {
      name: file.originalFilename || file.name || '',
      type: file.mimetype || file.type || '',
      buffer,
    };
  } finally {
    fs.unlink(filepath, () => {});
  }
}

function parseAssistantBody(ctx) {
  const body = ctx.request.body || {};
  const merged = body.payload ? asObject(body.payload) : asObject(body);
  const uploaded = readUploadedFile(firstFile(ctx.request.files));
  if (uploaded) merged.document = uploaded;
  return merged;
}

export default {
  parseAssistantBody,
};
