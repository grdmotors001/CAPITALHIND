import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

// Shared helper: turns the free-text "REPO FE" column of the REPO sheet into one canonical
// Field Executive name (or null when the cell is not a person: SELF, CUSTOMER, DEALER, "-" ...).
// Used by import-repo-cases.js (future imports) and repo-fe-sync.js (fix for rows already imported).

const NOT_A_PERSON = new Set([
  '', '-', 'SELF', 'CUSTOMER', 'DIRECT', 'ON', 'PORTER', 'DEALER', 'VEHICLE', 'RECOVER',
  'PUNJAB', 'ALIGARH', 'NA', 'N/A', 'NIL', 'NONE',
]);

// Spelling variants -> one canonical name (key = single word as written in the sheet).
const WORD_ALIAS = {
  CHANNA: 'JAIPAL CHANNA', JAIPAL: 'JAIPAL CHANNA', JAPAL: 'JAIPAL CHANNA',
  PRADEEP: 'PRADEEP', PARDEEP: 'PRADEEP', PEADEEP: 'PRADEEP',
  DHARMENDRA: 'DHARMENDRA', DHARMENDERA: 'DHARMENDRA', DMRMENDRA: 'DHARMENDRA',
  WASIM: 'WASIM', WASEEM: 'WASIM',
  SHANU: 'SHANU', SANU: 'SHANU',
  SAMEER: 'SAMEER', SAMER: 'SAMEER', SANMEER: 'SAMEER',
  ADIL: 'AADIL', AADIL: 'AADIL',
  KRISHNA: 'KRISHNA', KIRHNA: 'KRISHNA', KRISHANA: 'KRISHNA',
  GOURAV: 'GOURAV', GAURAV: 'GOURAV',
  AKASH: 'AAKASH', AAKASH: 'AAKASH',
  CHETAN: 'CHETAN', CHATEN: 'CHETAN', CHATAN: 'CHETAN',
  VINESH: 'VINESH', VINEESH: 'VINESH',
  QADIR: 'QADIR', RAVI: 'RAVI',
};

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().toUpperCase();

export function canonicalFeName(raw) {
  let s = clean(raw).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  // first person when several are listed: "RAHUL & UMESH", "VEER, CHANNA", "ANKUL/UMESH", "NANU+ RAVIKANT"
  s = s.split(/[/,&+]| AND /)[0].trim();
  if (!s) return null;
  const words = s.split(' ').filter(Boolean);
  if (NOT_A_PERSON.has(words[0]) || NOT_A_PERSON.has(s)) return null;

  // Pradeep has several people in the sheet (old / new / Loni / Suri) - keep them apart.
  if (words.some((w) => ['PRADEEP', 'PARDEEP', 'PEADEEP'].includes(w))) {
    if (words.includes('LONI')) return 'PRADEEP LONI';
    if (words.includes('SURI')) return 'PRADEEP SURI';
    if (words.includes('NEW') || words.includes('N')) return 'PRADEEP NEW';
    return 'PRADEEP';
  }
  if (words[0] === 'NEW' || words[0] === 'N' || words[0] === 'OLD') return null;
  if (words.includes('LONI') && words.some((w) => ['PRADEEP', 'PARDEEP'].includes(w))) return 'PRADEEP LONI';

  if (words[0] === 'MOHD' && words[1]) return `MOHD ${words[1]}`;
  const first = words[0];
  if (WORD_ALIAS[first]) return WORD_ALIAS[first];
  if (words[0] === 'GOURAV' || words[0] === 'GAURAV') return 'GOURAV';
  return first.length >= 3 ? first : null;
}

export const titleCase = (s) => String(s).toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

// Creates a Field Executive account for a name that exists only in the sheet.
// INACTIVE + placeholder phone + unusable password: it can be shown/assigned in the Repo register,
// but cannot log in or receive loan assignments until admin sets a real phone/password and activates it.
export async function createInactiveFe(supabase, canonName) {
  const password_hash = await bcrypt.hash(crypto.randomBytes(18).toString('hex'), 10);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const phone = `0000${String(crypto.randomInt(0, 1000000)).padStart(6, '0')}`;
    const { data, error } = await supabase.from('users')
      .insert({ full_name: titleCase(canonName), phone, password_hash, role: 'field_executive', is_active: false })
      .select('id,full_name,is_active').single();
    if (!error) return data;
    if (error.code !== '23505') throw new Error(error.message);
  }
  throw new Error(`Could not create Field Executive ${canonName}`);
}
