import crypto from 'node:crypto';

const PREFIX = 'enc:';

function secret() {
  const value =
    process.env.ENCRYPTION_KEY ||
    String(process.env.APP_KEYS || '')
      .split(',')
      .map((item) => item.trim())
      .find(Boolean);
  if (!value) {
    throw new Error(
      'AI Assistant needs ENCRYPTION_KEY or APP_KEYS to store provider API keys.',
    );
  }
  return crypto.createHash('sha256').update(value).digest();
}

function encrypt(plain) {
  const text = typeof plain === 'string' ? plain.trim() : '';
  if (!text) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', secret(), iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

function decrypt(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '';
  if (!raw.startsWith(PREFIX)) return raw;

  try {
    const [, ivB64, tagB64, dataB64] = raw.split(':');
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      secret(),
      Buffer.from(ivB64, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return '';
  }
}

export default {
  encrypt,
  decrypt,
};
