import { useState } from 'react';

// "📄 Documents" button + popup showing every document of a loan:
//   - dealer documents (PAN, Aadhaar, ...)
//   - Field Executive supporting documents
//   - vehicle repo photos
// each tagged with who uploaded it.
// Usage: <KycDocuments loanId={id} title="LN-123" loadDocs={getLoanDocuments} uploadDoc={uploadLoanDocument} />
// Pass uploadDoc only for roles that may upload (Field Executive).

const LABELS = {
  pan: 'PAN Card',
  aadhaar_front: 'Aadhaar (Front)',
  aadhaar_back: 'Aadhaar (Back)',
  photo: 'Customer Photo',
  address_proof: 'Address Proof',
  income_proof: 'Income Proof',
  bank_statement: 'Bank Statement',
  other: 'Other',
  fe_supporting: 'Supporting Document',
  repo_photo: 'Repo Photo',
  voter_front: 'Voter ID (Front)',
  voter_back: 'Voter ID (Back)',
  electricity_bill: 'Electricity Bill',
  fir_form: 'Field Investigation Report',
  invoice: 'Invoice',
  insurance: 'Insurance',
  hsrp: 'HSRP',
  disclaimer: 'Disclaimer',
  rc_photo: 'RC Photo',
  house_photo: 'House Photo',
};
const ROLE_LABELS = { dealer: 'Dealer', admin: 'Admin', field_executive: 'Field Executive' };

const SECTIONS = [
  { key: 'dealer', title: 'Dealer / Application documents', match: (d) => d.doc_type !== 'fe_supporting' && d.doc_type !== 'repo_photo' },
  { key: 'fe', title: 'Field Executive supporting documents', match: (d) => d.doc_type === 'fe_supporting' },
  { key: 'repo', title: 'Vehicle Repo photos', match: (d) => d.doc_type === 'repo_photo' },
];

function uploader(d) {
  const role = ROLE_LABELS[d.uploaded_by_role] || null;
  if (d.uploaded_by_name && role) return `${d.uploaded_by_name} (${role})`;
  return d.uploaded_by_name || role || 'Unknown';
}
const when = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

export default function KycDocuments({ loanId, title, loadDocs, uploadDoc, className = 'admin-btn small secondary', label = '📄 Documents' }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [docs, setDocs] = useState([]);
  const [error, setError] = useState('');
  const [file, setFile] = useState(null);
  const [note, setNote] = useState('');
  const [uploading, setUploading] = useState(false);
  const [info, setInfo] = useState('');

  async function refresh() {
    setLoading(true);
    setError('');
    try {
      const data = await loadDocs(loanId);
      setDocs(data.documents || []);
    } catch (e) {
      setError(e.message || 'Could not load documents');
    } finally {
      setLoading(false);
    }
  }

  function show() {
    setOpen(true);
    setInfo('');
    refresh();
  }

  async function upload(e) {
    e.preventDefault();
    if (!file) { setError('Pehle file chunein.'); return; }
    setUploading(true);
    setError('');
    setInfo('');
    try {
      await uploadDoc(loanId, file, { docType: 'fe_supporting', remarks: note });
      setFile(null);
      setNote('');
      setInfo('Document upload ho gaya.');
      await refresh();
    } catch (err) {
      setError(err.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  return (
    <>
      <button type="button" className={className} onClick={show}>{label}</button>
      {open && (
        <div role="dialog" aria-modal="true" className="fe-modal-backdrop" onClick={() => setOpen(false)}>
          <div className="fe-collection-modal kyc-docs-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-card-title">
              <div><h2>Documents</h2><span>{title || 'Loan documents'}</span></div>
              <button type="button" className="admin-btn secondary" onClick={() => setOpen(false)}>✕ Close</button>
            </div>
            {loading && <div className="empty-cell">Loading documents…</div>}
            {error && <div className="admin-alert error">⚠ {error}</div>}
            {info && !error && <div className="admin-alert success">✓ {info}</div>}
            {!loading && !error && docs.length === 0 && <div className="empty-cell">Abhi tak koi document upload nahi hua.</div>}

            {SECTIONS.map((sec) => {
              const list = docs.filter(sec.match);
              if (!list.length) return null;
              return (
                <div key={sec.key} className="kyc-section">
                  <h3 className="kyc-section-title">{sec.title} <span>({list.length})</span></h3>
                  <div className="kyc-docs-grid">
                    {list.map((d) => (
                      <div className="kyc-doc" key={d.id}>
                        <strong>{LABELS[d.doc_type] || d.doc_type}</strong>
                        {d.url && !d.is_pdf ? (
                          <a href={d.url} target="_blank" rel="noreferrer"><img src={d.url} alt={LABELS[d.doc_type] || d.doc_type} /></a>
                        ) : (
                          <div className="kyc-doc-file">📎 {d.file_name}</div>
                        )}
                        <div className="kyc-doc-meta">
                          <span>👤 {uploader(d)}</span>
                          <span>{when(d.uploaded_at)}</span>
                          {d.remarks && <span>“{d.remarks}”</span>}
                        </div>
                        {d.url ? (
                          <a className="admin-btn small" href={d.url} target="_blank" rel="noreferrer">Open / Download</a>
                        ) : (
                          <span className="muted">File not available</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}

            {uploadDoc && (
              <form className="kyc-upload" onSubmit={upload}>
                <h3 className="kyc-section-title">Add supporting document</h3>
                <input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} />
                <input type="text" maxLength={300} placeholder="Note (optional) — e.g. house photo, shop board" value={note} onChange={(e) => setNote(e.target.value)} />
                <button className="admin-btn" disabled={uploading || !file}>{uploading ? 'Uploading…' : '⬆ Upload'}</button>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
