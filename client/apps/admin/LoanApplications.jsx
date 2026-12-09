import { useState } from 'react';
import { Link } from 'react-router-dom';
import { listLoanApplicationsPaged, getLoanDocuments, getLoanProfile, uploadLoanProfileDocument } from './api';
import KycDocuments from '../../components/KycDocuments';
import LoanProfileModal from '../../components/LoanProfileModal';
import DataTable from '../../components/DataTable';
import { usePagedList } from '../../components/usePagedList';

const statusFor = (a) => {
  const s = String(a.application_status || '').toLowerCase();
  const tvr = String(a.tvr_status || 'pending').toLowerCase();
  if (s === 'rejected') return { key:'rejected', label:'Rejected', cls:'staff' };
  if (s === 'disbursed') return { key:'disbursed', label:'Disbursed', cls:'field_executive' };
  if (s === 'fi_pending' || s === 'submitted') return { key:'fe', label:'Pending at FE', cls:'staff' };
  if (s === 'fi_done') return { key:'do', label:'Pending at DO', cls:'staff' };
  if (s === 'approved' && tvr === 'submitted') return { key:'do', label:'Pending at DO — TVR', cls:'staff' };
  if (s === 'approved' && tvr === 'hold') return { key:'tvr', label:'TVR On Hold', cls:'staff' };
  if (s === 'approved' && tvr === 'failed') return { key:'tvr', label:'TVR Failed', cls:'staff' };
  if (s === 'approved' && tvr === 'verified') return { key:'ready', label:'TVR Verified — Ready for Disbursement', cls:'field_executive' };
  if (s === 'approved') return { key:'bill', label:'Pending for Bill', cls:'field_executive' };
  return { key:'other', label:s.replaceAll('_',' ') || 'Pending', cls:'staff' };
};

const fmt = v => v ? new Date(v).toLocaleDateString('en-IN') : '—';
const inr = v => `₹${Number(v||0).toLocaleString('en-IN')}`;

export default function LoanApplications() {
  const [tab,setTab]=useState('all');
  const [profileId,setProfileId]=useState(null);

  // Server-side pagination + search + tab filter. Silent refresh every 15s (current page only).
  const list=usePagedList(async({page,limit,q})=>{
    const d=await listLoanApplicationsPaged({page,limit,q,tab});
    return {rows:d.applications||[],total:d.total||0,extra:d.counts||null};
  },{initialLimit:25,deps:[tab],refreshMs:15000});

  const counts=list.extra||{};
  const isGrd=tab==='grd';

  const columns=[
    {key:'application',label:'Application',locked:true,render:a=><><strong>{a.application_no||'—'}</strong><div className="muted">{a.physical_register_serial_no||''}</div>{!isGrd&&a.id&&<div style={{marginTop:6}}><KycDocuments loanId={a.id} title={a.application_no} loadDocs={getLoanDocuments}/></div>}</>},
    {key:'customer',label:'Customer',render:a=><>{a.customer_name?<button type="button" className="lp-name-btn" title="Applicant / guarantor details & documents" onClick={()=>setProfileId(a.id)}>{a.customer_name}</button>:'—'}<div className="muted">{a.customer_phone||''}</div></>},
    {key:'dealer',label:'Dealer',render:a=><>{a.dealer_name||'—'}{a.dealer_code&&<div className="muted">{a.dealer_code}</div>}</>},
    {key:'vehicle',label:'Vehicle',render:a=>a.vehicle_model||'—'},
    {key:'loan_amount_requested',label:'Loan Amount',render:a=>inr(a.loan_amount_requested)},
    {key:'tenure_months',label:'Tenure',defaultHidden:true,render:a=>a.tenure_months?`${a.tenure_months} mo`:'—'},
    {key:'status',label:'Current Status',render:a=>{const st=statusFor(a);return <><span className={`role-pill ${st.cls}`}>{st.label}</span><div className="muted" style={{marginTop:4}}>System: {a.application_status||'—'}{a.tvr_status?` · TVR: ${a.tvr_status}`:''}</div></>}},
    {key:'cibil_score',label:'CIBIL',defaultHidden:true,render:a=>a.cibil_score??'—'},
    {key:'fi_recommendation',label:'FI Recommendation',defaultHidden:true},
    {key:'fi_remarks',label:'FI Remarks',defaultHidden:true},
    {key:'loan_account_no',label:'Loan A/c No.',defaultHidden:true},
    {key:'fe',label:'FE',render:a=>a.assigned_fe_name||'Not assigned'},
    {key:'assigned_at',label:'Assigned At',defaultHidden:true,render:a=>fmt(a.assigned_at)},
    {key:'submitted_at',label:'Submitted',render:a=>fmt(a.submitted_at)},
    {key:'created_at',label:'Created',defaultHidden:true,render:a=>fmt(a.created_at)},
    {key:'action',label:'Action',locked:true,render:a=>{const st=statusFor(a);return isGrd
      ? <span className="muted">View only</span>
      : st.key==='bill'
        ? <Link className="admin-btn small" to="/app/admin/create-loan">Open / Start EMI</Link>
        : <Link className="admin-btn small secondary" to="/app/admin/assign">Open</Link>}},
  ];

  return <div className="admin-page">
    <div className="admin-page-head">
      <div>
        <div className="admin-eyebrow">LOAN APPLICATION</div>
        <h1>Loan Application</h1>
        <p>Complete application pipeline with live current status.</p>
      </div>
      <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
        {!isGrd && <Link className="admin-btn secondary" to="/app/admin/manual-create-loan">＋ New Application</Link>}
        <button className="admin-btn" onClick={list.reload} disabled={list.loading}>↻ Refresh</button>
      </div>
    </div>

    {list.error&&<div className="admin-alert error">⚠ {list.error}</div>}

    <div className="loan-app-top-tabs">
      {[
        ['all','ALL APPLICATION',counts.all],
        ['bill','PENDING FOR BILL',counts.bill],
        ['fe','AT FE',counts.fe],
        ['do','AT DO',counts.do],
        ['tvr','AT TVR',counts.tvr],
        ['grd','GRD MOTORS',counts.grd]
      ].map(([key,label,count])=>
        <button key={key} className={tab===key?'active':''} onClick={()=>setTab(key)}>
          {label}<b>{count??'…'}</b>
        </button>
      )}
    </div>

    <section className="admin-card staff-list-card">
      <div className="admin-card-title">
        <div>
          <h2>{tab==='all'?'All Applications':tab==='bill'?'Pending for Bill':tab==='fe'?'Applications at FE':tab==='do'?'Applications at DO':tab==='tvr'?'Applications at TVR':'GRD Motors — View Only'}</h2>
          <span>{isGrd?'GRD Motors applications only · View access only':'Current workflow status is shown for every application.'}</span>
        </div>
        <input
          className="admin-search"
          value={list.q}
          onChange={e=>list.setQ(e.target.value)}
          placeholder="🔎 Search application / customer / mobile"
          style={{maxWidth:360}}
        />
      </div>

      <DataTable
        storageKey="chfpl:cols:loan-applications"
        columns={columns}
        rows={list.rows}
        loading={list.loading}
        page={list.page}
        totalPages={list.totalPages}
        total={list.total}
        limit={list.limit}
        setPage={list.setPage}
        setLimit={list.setLimit}
        emptyText={isGrd?'No GRD Motors applications found.':'No applications in this tab.'}
      />
    </section>
    {profileId&&<LoanProfileModal loanId={profileId} loadProfile={getLoanProfile} uploadDoc={isGrd?null:uploadLoanProfileDocument} onClose={()=>setProfileId(null)}/>}
  </div>;
}
