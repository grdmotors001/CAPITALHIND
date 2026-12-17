// Backfill matching: purane teeno tables ke records ko "unique insaan" clusters me todta hai.
// Ye file pure logic hai (database ya Excel se koi lena-dena nahi), isliye test ho sakti hai.

const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const TITLES = new Set(['MR', 'MRS', 'MS', 'MISS', 'SHRI', 'SMT', 'SRI', 'SHREE', 'DR', 'MD', 'MOHD', 'MOHAMMAD', 'MOHAMMED']);

export const normPan = (v) => String(v || '').replace(/\s+/g, '').toUpperCase();
export const normMobile = (v) => String(v || '').replace(/\D/g, '').slice(-10);
export const normAddr = (v) =>
  String(v || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

export function nameTokens(v) {
  return new Set(
    String(v || '').toUpperCase().replace(/[^A-Z ]/g, ' ').split(/\s+/)
      .filter((t) => t && !TITLES.has(t)),
  );
}

// 0..1. Naam khali ho to 1 (flag nahi karte). Initials wali naam ("R KUMAR") ko bhi bardasht karta hai.
export function nameOverlap(a, b) {
  const A = nameTokens(a);
  const B = nameTokens(b);
  if (!A.size || !B.size) return 1;
  let hit = 0;
  for (const t of A) if (B.has(t)) hit += 1;
  return hit / Math.min(A.size, B.size);
}

/**
 * raw: { key, role: 'B'|'C'|'G', src_table, src_id, name, pan, aadhaar (poora, decrypt hua, ya null),
 *        aadhaar_masked, mobile, address, pincode, dob, applications: [{id, application_no}] }
 */
export function prepare(raw) {
  const panRaw = normPan(raw.pan);
  const pan = PAN_RE.test(panRaw) ? panRaw : null;
  const digits = String(raw.aadhaar || '').replace(/\D/g, '');
  const aadhaar = digits.length === 12 ? digits : null;
  const maskedDigits = String(raw.aadhaar_masked || '').replace(/\D/g, '');
  const last4 = aadhaar ? aadhaar.slice(-4) : (maskedDigits.length >= 4 ? maskedDigits.slice(-4) : null);
  return {
    ...raw,
    pan,
    panRaw,
    invalidPan: !!panRaw && !pan,
    aadhaar,
    last4,
    mobile10: normMobile(raw.mobile),
    addrNorm: normAddr(raw.address),
    applications: raw.applications || [],
  };
}

class UF {
  constructor(n) { this.p = Array.from({ length: n }, (_, i) => i); }
  find(x) { while (this.p[x] !== x) { this.p[x] = this.p[this.p[x]]; x = this.p[x]; } return x; }
  union(a, b) { this.p[this.find(a)] = this.find(b); }
}

const mode = (arr) => {
  const c = new Map();
  arr.forEach((x) => x && c.set(x, (c.get(x) || 0) + 1));
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
};

export function buildReport(rawRecords) {
  const recs = rawRecords.map(prepare);
  const uf = new UF(recs.length);

  // PAN ya (poora) Aadhaar same => same cluster
  const byPan = new Map();
  const byAad = new Map();
  recs.forEach((r, i) => {
    if (r.pan) { if (byPan.has(r.pan)) uf.union(i, byPan.get(r.pan)); else byPan.set(r.pan, i); }
    if (r.aadhaar) { if (byAad.has(r.aadhaar)) uf.union(i, byAad.get(r.aadhaar)); else byAad.set(r.aadhaar, i); }
  });

  const groups = new Map();
  const noId = [];
  recs.forEach((r, i) => {
    if (!r.pan && !r.aadhaar) { noId.push(r); return; }
    const root = uf.find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(r);
  });

  const clusters = [];
  for (const members of groups.values()) {
    const pans = new Set(members.map((m) => m.pan).filter(Boolean));
    const aads = new Set(members.map((m) => m.aadhaar).filter(Boolean));
    const last4s = new Set(members.map((m) => m.last4).filter(Boolean));
    const reasons = [];
    let status = members.length === 1 ? 'SINGLE' : 'AUTO_MERGE';

    if (pans.size > 1) reasons.push(`Ek se zyada PAN: ${[...pans].join(', ')}`);
    if (aads.size > 1 || last4s.size > 1) reasons.push(`Ek se zyada Aadhaar (last 4): ${[...last4s].join(', ')}`);
    if (reasons.length) status = 'CONFLICT';

    const topName = mode(members.map((m) => m.name));
    if (status !== 'CONFLICT') {
      const odd = members.filter((m) => nameOverlap(topName, m.name) < 0.5);
      if (odd.length) {
        status = 'REVIEW_NAME';
        reasons.push(`Naam match nahi: ${topName} vs ${odd.map((o) => o.name).join(', ')}`);
      }
    }

    const roles = {};
    const links = new Map(); // application_id|role => 1  (ye hi future application_parties rows hain)
    members.forEach((m) => {
      m.applications.forEach((a) => links.set(`${a.id}|${m.role}`, a.application_no));
      roles[m.role] = (roles[m.role] || 0) + 1;
    });
    const kyc = new Set(members.map((m) => `${m.mobile10}|${m.addrNorm}`).filter((k) => k !== '|'));

    clusters.push({
      status,
      reasons,
      records: members,
      name: topName,
      pans: [...pans],
      last4s: [...last4s],
      roles,
      links: [...links.entries()].map(([k, no]) => ({ key: k, application_no: no, role: k.split('|')[1] })),
      kycVersions: kyc.size,
    });
  }

  const order = { CONFLICT: 0, REVIEW_NAME: 1, AUTO_MERGE: 2, SINGLE: 3 };
  clusters.sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name));
  clusters.forEach((c, i) => { c.id = `C${String(i + 1).padStart(5, '0')}`; });

  // Bina PAN/Aadhaar wale: sirf suggestion (mobile + naam), auto-merge kabhi nahi
  const mobIdx = new Map();
  clusters.filter((c) => c.status !== 'CONFLICT').forEach((c) => c.records.forEach((r) => {
    if (r.mobile10.length === 10) {
      if (!mobIdx.has(r.mobile10)) mobIdx.set(r.mobile10, new Set());
      mobIdx.get(r.mobile10).add(c);
    }
  }));
  const dupGroup = new Map();
  noId.forEach((r) => {
    const sugg = [...(mobIdx.get(r.mobile10) || [])].filter((c) => nameOverlap(c.name, r.name) >= 0.5);
    r.suggestions = sugg.map((c) => c.id);
    const k = `${r.mobile10}|${[...nameTokens(r.name)].sort().join(' ')}`;
    if (r.mobile10.length === 10) {
      if (!dupGroup.has(k)) dupGroup.set(k, `N${String(dupGroup.size + 1).padStart(4, '0')}`);
      r.noIdGroup = dupGroup.get(k);
    }
  });

  const invalidPan = recs.filter((r) => r.invalidPan);
  const allLinks = new Set();
  clusters.forEach((c) => c.links.forEach((l) => allLinks.add(`${c.id}|${l.key}`)));
  noId.forEach((r) => r.applications.forEach((a) => allLinks.add(`${r.key}|${a.id}|${r.role}`)));

  const count = (s) => clusters.filter((c) => c.status === s).length;
  const clean = clusters.filter((c) => ['AUTO_MERGE', 'SINGLE'].includes(c.status)); // confirm hue log
  const summary = {
    total_records: recs.length,
    records_by_source: recs.reduce((o, r) => ({ ...o, [r.src_table]: (o[r.src_table] || 0) + 1 }), {}),
    unique_people_with_id: clusters.length,
    clusters_single: count('SINGLE'),
    clusters_auto_merge: count('AUTO_MERGE'),
    clusters_review_name: count('REVIEW_NAME'),
    clusters_conflict: count('CONFLICT'),
    records_without_pan_aadhaar: noId.length,
    records_with_invalid_pan: invalidPan.length,
    people_in_multiple_roles: clean.filter((c) => Object.keys(c.roles).length > 1).length,
    people_with_multiple_kyc_versions: clean.filter((c) => c.kycVersions > 1).length,
    application_party_links: allLinks.size,
    aadhaar_decrypted_records: recs.filter((r) => r.aadhaar).length,
  };

  return { clusters, noId, invalidPan, records: recs, summary };
}
