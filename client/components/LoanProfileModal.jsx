import { useCallback, useEffect, useMemo, useState } from 'react';
import { downloadDocsAsPdf } from '../utils/docsPdf';

// Customer name par click -> popup:
//   Applicant / Co-borrower / Guarantor details + thumbnails of all documents.
// No document is mandatory — anything not uploaded shows "Not uploaded".
//
// Usage:
//   <LoanProfileModal loanId={id} loadProfile={getLoanProfile} uploadDoc={uploadLoanProfileDocument} onClose={...} />
// If uploadDoc is not passed, the popup stays view-only.

const PARTY_ORDER = ['applicant', 'co_borrower', 'guarantor', 'fe', 'vehicle'];
const ROLE_LABEL = { dealer: 'Dealer', field_executive: 'FE', admin: 'Admin' };
const MAX_BYTES = 4 * 1024 * 1024; // Vercel request limit ~4.5 MB
const OK_MIME = ['image/jpeg', 'image/png', 'application/pdf'];

const val = (v) => (v == null || v === '' ? '—' : String(v));
const money = (v) => (v == null || v === '' ? '—' : '₹' + Number(v).toLocaleString('en-IN'));
const fmtDate = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

// Phone ki badi photo -> chhota JPEG (upload limit ke andar).
async function shrink(file) {
  if (!/^image\/(jpeg|png)$/i.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas');
    cv.width = Math.round(bmp.width * scale);
    cv.height = Math.round(bmp.height * scale);
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.82));
    if (blob && (scale < 1 || blob.size < file.size)) {
      return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
    }
  } catch { /* just send the original file */ }
  return file;
}

function Field({ label, children }) {
  return <div className="lp-field"><span>{label}</span><b>{children}</b></div>;
}

function PersonCard({ title, p }) {
  if (!p) return null;
  const addr = [p.address, p.landmark, p.city, p.state, p.pincode].filter(Boolean).join(', ');
  return (
    <div className="lp-card">
      <h3 className="kyc-section-title">{title}</h3>
      <div className="lp-grid">
        <Field label="Name">{val(p.full_name)}</Field>
        <Field label="Father Name">{val(p.father_name)}</Field>
        {p.relation_with_customer !== undefined && <Field label="Relation">{val(p.relation_with_customer)}</Field>}
        <Field label="Mobile">{val(p.phone)}</Field>
        {p.dob !== undefined && <Field label="DOB">{fmtDate(p.dob)}</Field>}
        <Field label="PAN">{val(p.pan)}</Field>
        <Field label="Aadhaar">{val(p.aadhaar_masked)}</Field>
        {p.occupation !== undefined && <Field label="Occupation">{val(p.occupation)}</Field>}
        {p.monthly_income !== undefined && <Field label="Monthly income">{money(p.monthly_income)}</Field>}
        {p.ownership_status !== undefined && <Field label="House">{val(p.ownership_status)}</Field>}
        {p.electricity_ca_no !== undefined && <Field label="CA no (bill)">{val(p.electricity_ca_no)}</Field>}
      </div>
      <div style={{ marginTop: 10 }}><Field label="Address">{addr || '—'}</Field></div>
    </div>
  );
}

function Thumb({ doc, onOpen }) {
  const [broken, setBroken] = useState(false);
  const by = [ROLE_LABEL[doc.uploaded_by_role] || doc.uploaded_by_role, doc.uploaded_by_name].filter(Boolean).join(' · ');
  return (
    <button type="button" className="lp-thumb" onClick={() => onOpen(doc)} title={`${doc.file_name}\n${by}\n${fmtDate(doc.uploaded_at)}`}>
      <span className="lp-thumb-img">
        {doc.is_pdf || broken || !doc.url
          ? <span className="lp-thumb-file">📄<small>{doc.is_pdf ? 'PDF' : 'Open'}</small></span>
          : <img src={doc.url} alt={doc.doc_label} loading="lazy" onError={() => setBroken(true)} />}
      </span>
      <small>{by || fmtDate(doc.uploaded_at)}</small>
    </button>
  );
}

const LIVE_TYPES = ['photo', 'house_photo'];
const BTN = { border: '1px solid currentColor', borderRadius: 8, padding: '2px 9px', marginLeft: 6, display: 'inline-block' };

function Slot({ label, type, docs, onOpen, onPick, busy }) {
  return (
    <div className="lp-slot">
      <div className="lp-slot-label">
        <span className={docs.length ? '' : 'muted'}>{label}</span>
        {onPick && (
          <label className="lp-plus" title="Upload" style={BTN}>
            {busy ? '…' : '＋'}
            <input type="file" accept="image/jpeg,image/png,application/pdf" hidden disabled={busy}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f); }} />
          </label>
        )}
        {onPick && LIVE_TYPES.includes(type) && (
          <label className="lp-plus" title="Live photo (camera)" style={BTN}>
            📷
            <input type="file" accept="image/*" capture="environment" hidden disabled={busy}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f, { live: true }); }} />
          </label>
        )}
      </div>
      <div className="lp-thumbs">
        {docs.length
          ? docs.map((d) => <Thumb key={d.id} doc={d} onOpen={onOpen} />)
          : <div className="lp-empty">Not uploaded</div>}
      </div>
    </div>
  );
}

const KYC_PARTIES = ['applicant', 'co_borrower', 'guarantor'];

function Lightbox({ list, index, setIndex, onClose, onReplace, busy }) {
  const doc = list[index];
  useEffect(() => {
    const k = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(list.length - 1, i + 1));
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1));
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [list.length, onClose, setIndex]);
  if (!doc) return null;
  return (
    <div className="lp-lightbox" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="lp-lightbox-bar">
        <b>{doc.doc_label} <small>({index + 1}/{list.length})</small></b>
        <button type="button" className="admin-btn small secondary" disabled={index === 0} onClick={() => setIndex(index - 1)}>‹ Prev</button>
        <button type="button" className="admin-btn small secondary" disabled={index === list.length - 1} onClick={() => setIndex(index + 1)}>Next ›</button>
        {doc.url && <a className="admin-btn small" href={doc.url} target="_blank" rel="noreferrer">Open</a>}
        {onReplace && KYC_PARTIES.includes(doc.party) && (
          <>
            <label className="admin-btn small" title="Not clear? Upload a new file to replace the old one">
              {busy ? 'Uploading…' : '↻ Replace'}
              <input type="file" accept="image/jpeg,image/png,application/pdf" hidden disabled={busy}
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onReplace(doc, f); }} />
            </label>
            {!doc.is_pdf && (
              <label className="admin-btn small" title="Take a new photo with the camera">
                📷 Retake
                <input type="file" accept="image/*" capture="environment" hidden disabled={busy}
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onReplace(doc, f, { live: true }); }} />
              </label>
            )}
          </>
        )}
        <button type="button" className="admin-btn small secondary" onClick={onClose}>✕</button>
      </div>
      <div className="lp-lightbox-body">
        {!doc.url ? <div className="empty-cell">File not available</div>
          : doc.is_pdf ? <iframe title={doc.file_name} src={doc.url} />
          : <img src={doc.url} alt={doc.doc_label} />}
      </div>
    </div>
  );
}

// Documents + live photos (and optionally details). Used in both the popup and the FI form.
//   parties: which parties documents to show (default: all)
//   showDetails: also show the applicant/co-borrower/guarantor detail cards
export function LoanDocsPanel({ loanId, loadProfile, uploadDoc, parties = PARTY_ORDER, showDetails = false, onLoaded }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [box, setBox] = useState(-1);

  const load = useCallback(async () => {
    try { const d = await loadProfile(loanId); setData(d); setError(''); if (onLoaded) onLoaded(d); }
    catch (e) { setError(e.message || 'Could not load details'); }
  }, [loadProfile, loanId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);

  const docs = data?.documents || [];
  const flat = useMemo(() => parties.flatMap((p) => docs.filter((d) => d.party === p)), [docs, parties]); // eslint-disable-line react-hooks/exhaustive-deps

  const sections = useMemo(() => {
    if (!data?.catalog) return [];
    const { parties: titles, slots } = data.catalog;
    return parties.map((party) => {
      const base = (slots[party] || []).map(([type, label]) => ({ type, label }));
      const known = new Set(base.map((s) => s.type));
      const extra = [...new Set(docs.filter((d) => d.party === party && !known.has(d.doc_type)).map((d) => d.doc_type))]
        .map((type) => ({ type, label: docs.find((d) => d.doc_type === type)?.doc_label || type }));
      return { party, title: titles[party], slots: [...base, ...extra] };
    });
  }, [data, docs, parties]); // eslint-disable-line react-hooks/exhaustive-deps

  async function upload(party, type, original, opts = {}) {
    setBusy(party + ':' + type);
    setError('');
    try {
      if (!OK_MIME.includes((original.type || '').toLowerCase())) throw new Error('Only JPG, PNG or PDF is allowed.');
      const file = await shrink(original);
      if (file.size > MAX_BYTES) throw new Error('File is larger than 4 MB.');
      await uploadDoc({
        loanApplicationId: loanId, party, docType: type, file,
        replaceId: opts.replaceId,
        remarks: opts.live ? 'Live photo' : (opts.replaceId ? 'Corrected / re-uploaded' : undefined),
      });
      await load();
    } catch (e) { setError(e.message || 'Upload failed'); }
    setBusy('');
  }

  const loan = data?.loan;
  const hasCo = !!data?.co_borrower;

  return (
    <>
      {error && <div className="admin-alert error">⚠ {error}</div>}
      {!data && !error && <div className="empty-cell">Loading…</div>}

      {data && (
        <>
          {showDetails && (
            <>
              <div className="lp-card lp-grid">
                <Field label="Loan amount">{money(loan.loan_amount_requested)}</Field>
                <Field label="Tenure">{loan.tenure_months ? `${loan.tenure_months} months` : '—'}</Field>
                <Field label="Vehicle">{val(loan.vehicle_model)}</Field>
                <Field label="Vehicle no">{val(loan.vehicle_no)}</Field>
                <Field label="FE">{val(loan.fi_executive_name)}</Field>
                <Field label="FI / TVR">{val(loan.fi_status)} / {val(loan.tvr_status)}</Field>
              </div>

              <PersonCard title="Applicant" p={data.applicant} />
              {hasCo && <PersonCard title="Co-borrower" p={data.co_borrower} />}
              {data.guarantors.length === 0
                ? <div className="muted lp-card">Guarantor details are not available yet.</div>
                : data.guarantors.map((g, i) => (
                  <PersonCard key={g.id || i} title={data.guarantors.length > 1 ? `Guarantor ${i + 1}` : 'Guarantor'} p={g} />
                ))}
            </>
          )}

          <h3 className="kyc-section-title" style={{ marginTop: showDetails ? 18 : 0 }}>Documents <span>({docs.length} uploaded · sab optional)</span></h3>
          {uploadDoc && <div className="muted" style={{ marginBottom: 8 }}>📷 opens the camera (live photo) · ＋ to choose a file · click any document to Replace / Retake.</div>}
          {sections.map((sec) => {
            if (sec.party === 'co_borrower' && !hasCo && !docs.some((d) => d.party === 'co_borrower')) return null;
            const waiting = sec.party === 'vehicle' && !loan.approved;
            return (
              <div key={sec.party} className={`lp-card${waiting ? ' lp-waiting' : ''}`}>
                <h3 className="kyc-section-title">
                  {sec.title}
                  {waiting && <span> — will be uploaded after approval / invoice</span>}
                </h3>
                <div className="lp-slots">
                  {sec.slots.map((s) => (
                    <Slot key={s.type} type={s.type} label={s.label}
                      docs={docs.filter((d) => d.party === sec.party && d.doc_type === s.type)}
                      busy={busy === `${sec.party}:${s.type}`}
                      onPick={uploadDoc ? (f, o) => upload(sec.party, s.type, f, o) : null}
                      onOpen={(d) => setBox(flat.findIndex((x) => x.id === d.id))} />
                  ))}
                </div>
              </div>
            );
          })}
        </>
      )}
      {box >= 0 && <Lightbox list={flat} index={box} setIndex={setBox} onClose={() => setBox(-1)} busy={!!busy}
        onReplace={uploadDoc ? async (d, f, o) => { await upload(d.party, d.doc_type, f, { ...o, replaceId: d.id }); setBox(-1); } : null} />}
    </>
  );
}

export default function LoanProfileModal({ loanId, loadProfile, uploadDoc, onClose, onEdit }) {
  const [head, setHead] = useState(null);

  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !document.querySelector('.lp-lightbox')) onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const [pdfBusy, setPdfBusy] = useState('');
  const [pdfNote, setPdfNote] = useState(null);

  async function downloadAll() {
    setPdfNote(null);
    setPdfBusy('Preparing…');
    try {
      const d = await loadProfile(loanId); // fresh links (old ones expire in 10 min)
      const all = PARTY_ORDER.flatMap((p) => (d.documents || []).filter((x) => x.party === p));
      if (!all.length) throw new Error('No document has been uploaded.');
      const title = (x) => `${d.catalog?.parties?.[x.party] || x.party} - ${x.doc_label}`;
      const { added, failed } = await downloadDocsAsPdf({
        docs: all.map((x) => ({ url: x.url, title: title(x) })),
        fileName: [d.loan?.application_no, d.applicant?.full_name, 'documents'].filter(Boolean).join('_'),
        onProgress: (i, n) => setPdfBusy(`${i}/${n} being added…`),
      });
      setPdfNote(failed.length
        ? { type: 'error', text: `${added} documents were added to the PDF. These could NOT be added, download them separately: ${failed.join(', ')}` }
        : { type: 'success', text: `PDF me sabhi ${added} documents jud gaye.` });
    } catch (e) { setPdfNote({ type: 'error', text: e.message || 'Could not create the PDF.' }); }
    setPdfBusy('');
  }

  const loan = head?.loan;
  return (
    <div role="dialog" aria-modal="true" className="fe-modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="fe-collection-modal lp-modal" onClick={(e) => e.stopPropagation()}>
        <div className="admin-card-title">
          <div>
            <h2>{head?.applicant?.full_name || 'Loan details'}</h2>
            <span>{loan ? `${val(loan.application_no)} · ${val(loan.lifecycle_status || loan.application_status)}${loan.dealer_name ? ` · ${loan.dealer_name}` : ''}` : 'Loading…'}</span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {!!head?.documents?.length && <button type="button" className="admin-btn" disabled={!!pdfBusy} onClick={downloadAll}>{pdfBusy || '⬇ Sab documents (PDF)'}</button>}
            {onEdit && <button type="button" className="admin-btn" onClick={onEdit}>✎ Edit</button>}
            <button type="button" className="admin-btn secondary" onClick={onClose}>✕ Close</button>
          </div>
        </div>
        {pdfNote && <div className={`admin-alert ${pdfNote.type}`}>{pdfNote.text}</div>}
        <LoanDocsPanel loanId={loanId} loadProfile={loadProfile} uploadDoc={uploadDoc} showDetails onLoaded={setHead} />
      </div>
    </div>
  );
}
