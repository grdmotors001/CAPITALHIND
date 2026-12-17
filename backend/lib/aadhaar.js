import crypto from 'crypto';

// IMPORTANT: customer_profiles / co_borrower_details / guarantor_details me pehle se
// aadhaar_enc hai. Wo kis format/key se bana hai, wo aapke existing backend code me hai.
// encrypt/decrypt ke liye WAHI existing helper use karo (naya format mat banao), warna purana
// data padha nahi jayega. Sirf aadhaarHash() naya hai (matching ke liye).

// Dono secrets sirf Vercel env variables me rakho, GitHub me kabhi nahi.
const encKey = () => Buffer.from(process.env.AADHAAR_ENC_KEY, 'hex'); // 32 bytes hex
const pepper = () => process.env.AADHAAR_HASH_PEPPER;

export const cleanAadhaar = (v) => String(v || '').replace(/\D/g, '');
export const isValidAadhaar = (v) => /^\d{12}$/.test(cleanAadhaar(v));

// Matching/search ke liye (plain SHA-256 nahi, kyunki 12 digit aasani se tod diye jate hain)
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

// Sirf CIBIL export function me use karo
export function decryptAadhaar(s) {
  const [iv, tag, enc] = s.split('.').map((x) => Buffer.from(x, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', encKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}
