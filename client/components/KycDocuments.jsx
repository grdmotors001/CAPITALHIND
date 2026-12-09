import { useState } from 'react';

// "📄 Documents" button + popup showing the documents the dealer uploaded.
// Usage: <KycDocuments loanId={id} title="LN-123" loadDocs={getLoanDocuments} />
// loadDocs(loanId) must resolve to { documents: [...] } (signed, short-lived links).

const LABELS = {
  pan: 'PAN Card',
  aadhaar_front: 'Aadhaar (Front)',
  aadhaar_back: 'Aadhaar (Back)',
  photo: 'Customer Photo',
  address_proof: 'Address Proof',
  income_proof: 'Income Proof',
  bank_statement: 'Bank Statement',
  other: 'Other',
};

export default function KycDocuments({ loanId, title, loadDocs, className = 'admin-btn small secondary' }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [docs, setDocs] = useState([]);
  const [error, setError] = useState('');

  async function show() {
    setOpen(true);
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

  return (
    <>
      <button type="button" className={className} onClick={show}>📄 Documents</button>
      {open && (
        <div role="dialog" aria-modal="true" className="fe-modal-backdrop" onClick={() => setOpen(false)}>
          <div className="fe-collection-modal kyc-docs-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-card-title">
              <div><h2>Documents</h2><span>{title || 'Uploaded by dealer'}</span></div>
              <button type="button" className="admin-btn secondary" onClick={() => setOpen(false)}>✕ Close</button>
            </div>
            {loading && <div className="empty-cell">Loading documents…</div>}
            {error && <div className="admin-alert error">⚠ {error}</div>}
            {!loading && !error && docs.length === 0 && <div className="empty-cell">Dealer ne abhi tak koi document upload nahi kiya.</div>}
            <div className="kyc-docs-grid">
              {docs.map((d) => (
                <div className="kyc-doc" key={d.id}>
                  <strong>{LABELS[d.doc_type] || d.doc_type}</strong>
                  {d.url && !d.is_pdf ? (
                    <a href={d.url} target="_blank" rel="noreferrer"><img src={d.url} alt={LABELS[d.doc_type] || d.doc_type} /></a>
                  ) : (
                    <div className="kyc-doc-file">📎 {d.file_name}</div>
                  )}
                  {d.url ? (
                    <a className="admin-btn small" href={d.url} target="_blank" rel="noreferrer">Open / Download</a>
                  ) : (
                    <span className="muted">File not available</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
