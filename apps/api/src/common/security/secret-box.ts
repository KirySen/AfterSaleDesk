import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const VERSION = 'v1';

function deriveKey(secret: string): Buffer {
  return createHash('sha256').update(secret).digest();
}

export function encryptSecret(plainText: string, secret: string): string {
  if (!secret) {
    throw new Error('Secret encryption key is not configured');
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, deriveKey(secret), iv);
  const encrypted = Buffer.concat([
    cipher.update(plainText, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    VERSION,
    iv.toString('base64url'),
    tag.toString('base64url'),
    encrypted.toString('base64url'),
  ].join(':');
}

function decodeBase64Url(text: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) {
    throw new Error('Unsupported secret payload');
  }
  const buffer = Buffer.from(text, 'base64url');
  if (buffer.toString('base64url') !== text) {
    throw new Error('Unsupported secret payload');
  }
  return buffer;
}

export function decryptSecret(payload: string, secret: string): string {
  if (!secret) {
    throw new Error('Secret encryption key is not configured');
  }
  const parts = payload.split(':');
  if (parts.length !== 4) {
    throw new Error('Unsupported secret payload');
  }
  const [version, ivText, tagText, cipherText] = parts;
  if (version !== VERSION || !ivText || !tagText || !cipherText) {
    throw new Error('Unsupported secret payload');
  }
  const iv = decodeBase64Url(ivText);
  const tag = decodeBase64Url(tagText);
  const encrypted = decodeBase64Url(cipherText);
  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error('Unsupported secret payload');
  }
  const decipher = createDecipheriv(ALGORITHM, deriveKey(secret), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]).toString('utf8');
}
