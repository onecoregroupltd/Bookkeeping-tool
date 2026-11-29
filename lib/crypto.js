import 'server-only';
import crypto from 'node:crypto';

// AES-256-GCM. BKI_ENCRYPTION_KEY = 32 random bytes, base64.
function key() {
  const k = process.env.BKI_ENCRYPTION_KEY;
  if (!k) throw new Error('BKI_ENCRYPTION_KEY is not set in Vercel');
  const buf = Buffer.from(k, 'base64');
  if (buf.length !== 32) throw new Error('BKI_ENCRYPTION_KEY must be 32 bytes (base64)');
  return buf;
}

export function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const ct = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, ct].map((b) => b.toString('base64')).join('.');
}

export function decrypt(payload) {
  const [iv, tag, ct] = payload.split('.').map((s) => Buffer.from(s, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}
