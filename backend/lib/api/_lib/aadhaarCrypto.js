// Aadhaar number protection.
//  - UI / list APIs only ever see `aadhaar_masked` (XXXX-XXXX-1234).
//  - The full number is stored ONLY encrypted (AES-256-GCM) in `aadhaar_enc`, and is decrypted
//    only inside the CIBIL export.
// Env (Vercel): AADHAAR_ENC_KEY = 32 random bytes as 64 hex chars (or base64).
//   generate:  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
// NEVER change/lose this key once data is saved, or old Aadhaar numbers cannot be decrypted.
import crypto from 'node:crypto';

function getKey() {
  const raw = String(process.env.AADHAAR_ENC_KEY || '').trim();
  if (!raw) return null;
  const buf = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (buf.length !== 32) throw new Error('AADHAAR_ENC_KEY must be 32 bytes (64 hex chars or base64)');
  return buf;
}

export const digits = (v) => String(v || '').replace(/\D/g, '');

export function maskAadhaar(value) {
  const s = digits(value);
  return s.length >= 4 ? `XXXX-XXXX-${s.slice(-4)}` : null;
}

export function encryptAadhaar(value) {
  const plain = digits(value);
  if (plain.length !== 12) return null;
  const key = getKey();
  if (!key) return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${ct.toString('base64')}`;
}

export function decryptAadhaar(token) {
  if (!token) return null;
  const key = getKey();
  if (!key) return null;
  try {
    const [v, iv, tag, ct] = String(token).split(':');
    if (v !== 'v1') return null;
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

// Columns to write for a person: { aadhaar_masked, aadhaar_enc }.
// If AADHAAR_ENC_KEY is missing we still save the masked value (loan creation never breaks) and warn.
export function aadhaarColumns(value) {
  const masked = maskAadhaar(value);
  const enc = encryptAadhaar(value);
  if (digits(value).length === 12 && !enc) console.warn('[aadhaar] AADHAAR_ENC_KEY not set - full Aadhaar NOT stored');
  return { aadhaar_masked: masked, aadhaar_enc: enc };
}
