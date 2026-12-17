import crypto from 'crypto';

// IMPORTANT: customer_profiles / co_borrower_details / guarantor_details already have
// aadhaar_enc. The format/key it was made with is in your existing backend code.
// Use the SAME existing helper for encrypt/decrypt (do not invent a new format), otherwise old
// data cannot be read. Only aadhaarHash() is new (for matching).

// Keep both secrets only in Vercel env variables, never in GitHub.
const encKey = () => Buffer.from(process.env.AADHAAR_ENC_KEY, 'hex'); // 32 bytes hex
const pepper = () => process.env.AADHAAR_HASH_PEPPER;

export const cleanAadhaar = (v) => String(v || '').replace(/\D/g, '');
export const isValidAadhaar = (v) => /^\d{12}$/.test(cleanAadhaar(v));

// For matching/search (not plain SHA-256, because 12 digits are easily brute-forced)
export const aadhaarHash = (v) =>
  crypto.createHmac('sha256', pepper()).update(cleanAadhaar(v)).digest('hex');

export const aadhaarLast4 = (v) => cleanAadhaar(v).slice(-4);
export const maskAadhaar = (last4) => (last4 ? `XXXX XXXX ${last4}` : null);

export function encryptAadhaar(v) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const enc = Buffer.concat([c.update(cleanAadhaar(v), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}

// Use only in the CIBIL export function
export function decryptAadhaar(s) {
  const [iv, tag, enc] = s.split('.').map((x) => Buffer.from(x, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', encKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}
