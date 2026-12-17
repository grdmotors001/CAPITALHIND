import { useEffect, useMemo, useState } from 'react';
import { addReceipt, getLoanLedger, listBankAccounts, listReceiptLoans, listReceipts, setReceiptBank } from './api';
import { printReceipt, printCashReceipt } from './printUtils';

function money(v){return `₹${Number(v||0).toLocaleString('en-IN',{maximumFractionDigits:2})}`}
const modeText=(r)=>String(r.receipt_no||'').startsWith('ONL-')?'Online (Cashfree)':r.payment_mode;
const mapUrl=r=>`https://www.google.com/maps?q=${r.collect_latitude},${r.collect_longitude}`;
function LocCell({r}){
  if(r.collect_latitude!=null&&r.collect_longitude!=null)return <a href={mapUrl(r)} target="_blank" rel="noreferrer" title={r.collect_accuracy_m?`Accuracy ~${Math.round(r.collect_accuracy_m)} m`:''}>📍 Map</a>;
  if(r.collection_source==='field_executive')return <span className="muted" title="FE ne location permission nahi di / GPS nahi mila">⚠ No location</span>;
  return '—';
}
function today(){return new Date().toISOString().slice(0,10)}
const loanNo=(r)=>r.loan_applications?.loan_account_no||r.loan_applications?.application_no||'';
const SORT_COLS=[
  {key:'receipt_no',label:'Receipt',val:r=>r.receipt_no||''},
  {key:'receipt_date',label:'Date',val:r=>r.receipt_date||''},
  {key:'loan',label:'Loan',val:r=>loanNo(r)},
  {key:'customer',label:'Customer',val:r=>r.loan_applications?.customer_profiles?.full_name||''},
  {key:'vehicle',label:'Vehicle',val:r=>r.loan_applications?.vehicle_no||''},
  {key:'amount',label:'Amount',num:true,val:r=>Number(r.amount||0)},
  {key:'mode',label:'Mode',val:r=>modeText(r)||''},
  {key:'bank',label:'Bank',val:r=>r._bankName||''},
  {key:'by',label:'Collected by',val:r=>r.collected_by||''},
];

export default function Receipts(){
  const [loans,setLoans]=useState([]),[receipts,setReceipts]=useState([]),[selectedId,setSelectedId]=useState('');
  const [form,setForm]=useState({amount:'',receipt_date:today(),payment_mode:'cash',bank_account_id:'',reference_no:'',remarks:'',applies_to:'emi'}),[banks,setBanks]=useState([]);
  const [chargeDue,setChargeDue]=useState(null);
  const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  async function load(){setLoading(true);setError('');try{const [l,r]=await Promise.all([listReceiptLoans(),listReceipts()]);setLoans(l.loans||[]);setReceipts(r.receipts||[])}catch(e){setError(e.message)}finally{setLoading(false)}}
  useEffect(()=>{load();listBankAccounts().then(d=>setBanks((d.banks||[]).filter(b=>b.is_active))).catch(()=>setBanks([]))},[]);
  const [bulkBank,setBulkBank]=useState('');
  const [showNew,setShowNew]=useState(false),[query,setQuery]=useState(''),[sort,setSort]=useState({key:'receipt_date',dir:'desc'});
  useEffect(()=>{if(!showNew)return;const h=e=>{if(e.key==='Escape'&&!saving)setShowNew(false)};window.addEventListener('keydown',h);return()=>window.removeEventListener('keydown',h)},[showNew,saving]);
  const shownReceipts=useMemo(()=>{
    const bankName=id=>{const b=banks.find(x=>String(x.id)===String(id));return b?b.bank_name:''};
    const withBank=receipts.map(r=>({...r,_bankName:bankName(r.bank_account_id)}));
    const q=query.trim().toLowerCase();
    const list=q?withBank.filter(r=>[r.receipt_no,r.receipt_date,loanNo(r),r.loan_applications?.customer_profiles?.full_name,r.loan_applications?.vehicle_no,r.amount,modeText(r),r._bankName].some(v=>String(v??'').toLowerCase().includes(q))):withBank;
    const col=SORT_COLS.find(c=>c.key===sort.key)||SORT_COLS[1];const m=sort.dir==='asc'?1:-1;
    return [...list].sort((a,b)=>{const x=col.val(a),y=col.val(b);return (col.num?x-y:String(x).localeCompare(String(y),undefined,{numeric:true,sensitivity:'base'}))*m});
  },[receipts,banks,query,sort]);
  const toggleSort=key=>setSort(s=>s.key===key?{key,dir:s.dir==='asc'?'desc':'asc'}:{key,dir:key==='amount'||key==='receipt_date'?'desc':'asc'});
  const unlinkedOnline=receipts.filter(r=>String(r.receipt_no||'').startsWith('ONL-')&&!r.bank_account_id).length;
  async function changeBank(id,bankId){setError('');setMessage('');try{const d=await setReceiptBank({receipt_id:id,bank_account_id:bankId||null});setMessage(d.message);await load()}catch(e){setError(e.message)}}
  async function linkOnline(){if(!bulkBank){setError('Please select a bank account.');return}setError('');setMessage('');try{const d=await setReceiptBank({link_online_unlinked:true,bank_account_id:bulkBank});setMessage(d.message);await load()}catch(e){setError(e.message)}}
  useEffect(()=>{
    if(!showNew||form.applies_to!=='charges'||!selectedId){setChargeDue(null);return}
    let live=true;setChargeDue(null);
    getLoanLedger(selectedId).then(d=>{if(live)setChargeDue(Number(d.summary?.due||0))}).catch(()=>{if(live)setChargeDue(0)});
    return()=>{live=false};
  },[showNew,form.applies_to,selectedId]);
  const needsBank=['bank','upi','cheque'].includes(form.payment_mode)&&banks.length>0;
  const selected=useMemo(()=>loans.find(l=>String(l.id)===String(selectedId))||null,[loans,selectedId]);
  function selectLoan(id){setSelectedId(id);setForm(f=>({...f,amount:'',reference_no:'',remarks:'',applies_to:'emi'}));setMessage('');setError('')}
  async function save(e){e.preventDefault();if(!selected)return;if(form.applies_to==='charges'){if(!(chargeDue>0)){setError('There are no charges due on this loan.');return}if(Number(form.amount)>chargeDue){setError(`Only ${money(chargeDue)} of charges are due.`);return}}if(needsBank&&!form.bank_account_id){setError('Please select a bank account.');return}setSaving(true);setError('');setMessage('');try{const d=await addReceipt({loan_application_id:selected.id,...form});setMessage(d.message||'Receipt saved.');setForm(f=>({...f,amount:'',reference_no:'',remarks:''}));setSelectedId('');setShowNew(false);await load()}catch(e){setError(e.message)}finally{setSaving(false)}}
  return <div className="admin-page"><div className="admin-page-head"><div><div className="admin-eyebrow">COLLECTION</div><h1>Receipts</h1><p>Select a loan and enter the amount and date. Vehicle and customer details are fetched automatically.</p></div><div style={{display:'flex',gap:10,alignItems:'center',flexWrap:'wrap'}}><div className="admin-count">{receipts.length} receipt{receipts.length===1?'':'s'}</div><button type="button" className="admin-btn" onClick={()=>{setError('');setMessage('');setShowNew(true)}}>+ New Receipt</button></div></div>
    {error&&<div className="admin-alert error">⚠ {error}</div>}{message&&<div className="admin-alert success">✓ {message}</div>}
    {unlinkedOnline>0&&banks.length>0&&<section className="admin-card create-card"><div style={{display:'flex',gap:10,flexWrap:'wrap',alignItems:'center'}}><strong>{unlinkedOnline} online receipt(s) do not have a bank set yet.</strong><select value={bulkBank} onChange={e=>setBulkBank(e.target.value)}><option value="">— Select Bank —</option>{banks.map(b=><option key={b.id} value={b.id}>{b.bank_name}{b.account_last4?` ····${b.account_last4}`:''}</option>)}</select><button className="admin-btn small" onClick={linkOnline}>Link all to this bank</button></div></section>}
    <section className="admin-card staff-list-card"><div className="admin-card-title"><div><h2>Receipt Register</h2><span>Latest receipts</span></div><button className="admin-btn secondary" onClick={load}>↻ Refresh</button></div><div style={{padding:'0 20px 14px',display:'flex',gap:10,alignItems:'center',flexWrap:'wrap'}}><input className="admin-search" style={{maxWidth:420}} placeholder="Search receipt, loan, customer, vehicle, amount, mode…" value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<span style={{fontSize:12,opacity:.7}}>{shownReceipts.length} of {receipts.length}</span>}</div><div className="admin-table-wrap"><table className="admin-table"><thead><tr>{SORT_COLS.map(c=><th key={c.key} onClick={()=>toggleSort(c.key)} aria-sort={sort.key===c.key?(sort.dir==='asc'?'ascending':'descending'):'none'} style={{cursor:'pointer',userSelect:'none',whiteSpace:'nowrap'}}>{c.label}<span style={{opacity:sort.key===c.key?1:.35,fontSize:10}}>{sort.key===c.key?(sort.dir==='asc'?' ▲':' ▼'):' ↕'}</span></th>)}<th>Location</th><th>Print</th></tr></thead><tbody>{loading?<tr><td colSpan="11" className="empty-cell">Loading…</td></tr>:shownReceipts.map(r=><tr key={r.id}><td><strong>{r.receipt_no}</strong>{r.applies_to==='charges'&&<span className="role-pill" style={{marginLeft:6,fontSize:10,padding:'2px 8px'}}>CHARGES</span>}</td><td>{r.receipt_date}</td><td>{r.loan_applications?.loan_account_no||r.loan_applications?.application_no||'—'}</td><td>{r.loan_applications?.customer_profiles?.full_name||'—'}</td><td>{r.loan_applications?.vehicle_no||'—'}</td><td>{money(r.amount)}</td><td>{modeText(r)}</td><td>{banks.length?<select value={r.bank_account_id||''} onChange={e=>changeBank(r.id,e.target.value)} style={{minWidth:130}}><option value="">— None —</option>{banks.map(b=><option key={b.id} value={b.id}>{b.bank_name}{b.account_last4?` ····${b.account_last4}`:''}</option>)}</select>:'—'}</td><td>{r.collected_by||'—'}</td><td><LocCell r={r}/></td><td><button className="admin-btn small" onClick={()=>r.payment_mode==='cash'?printCashReceipt(r):printReceipt(r)}>🖨 Print</button></td></tr>)}{!loading&&!shownReceipts.length&&<tr><td colSpan="11" className="empty-cell">{receipts.length?'No receipt matched.':'No receipts yet.'}</td></tr>}</tbody></table></div></section>
    {showNew&&<div className="admin-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving)setShowNew(false)}}><div className="admin-modal" role="dialog" aria-modal="true" aria-label="New Receipt"><div className="admin-modal-head"><div><h2>New Receipt</h2><span>Select a loan number from the dropdown</span></div><button type="button" aria-label="Close" onClick={()=>setShowNew(false)}>×</button></div>
    {error&&<div className="admin-alert error">⚠ {error}</div>}
    <form className="staff-form" onSubmit={save}><div className="form-grid">
      <div><label>Loan No.</label><select required value={selectedId} onChange={e=>selectLoan(e.target.value)}><option value="">— Select Loan —</option>{loans.map(l=><option key={l.id} value={l.id}>{l.loan_account_no||l.application_no} · {l.customer_name||'Customer'}</option>)}</select></div>
      <div><label>Payment For</label><select value={form.applies_to} onChange={e=>setForm({...form,applies_to:e.target.value})}><option value="emi">EMI / Loan Installment</option><option value="charges">Charges (Notice, Bounce, Legal…)</option></select>{form.applies_to==='charges'&&selectedId&&<small className="muted">{chargeDue==null?'Checking charges due…':chargeDue>0?`Charges due: ${money(chargeDue)}`:'There are no charges due on this loan.'}</small>}{form.applies_to==='charges'&&!selectedId&&<small className="muted">Please select a loan first.</small>}</div>
      <div><label>Receipt Date</label><input type="date" required value={form.receipt_date} onChange={e=>setForm({...form,receipt_date:e.target.value})}/></div>
      <div><label>Amount</label><input type="number" min="0.01" step="0.01" required value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})}/></div>
      <div><label>Payment Mode</label><select value={form.payment_mode} onChange={e=>setForm({...form,payment_mode:e.target.value})}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option><option value="cheque">Cheque</option><option value="other">Other</option></select></div>
      {needsBank&&<div><label>Bank Account</label><select required value={form.bank_account_id} onChange={e=>setForm({...form,bank_account_id:e.target.value})}><option value="">— Select Bank —</option>{banks.map(b=><option key={b.id} value={b.id}>{b.bank_name}{b.account_last4?` ····${b.account_last4}`:''}</option>)}</select></div>}
      {selected&&<><div><label>Vehicle No.</label><input value={selected.vehicle_no||'—'} readOnly/></div><div><label>Customer Name</label><input value={selected.customer_name||'—'} readOnly/></div><div><label>Customer Mobile</label><input value={selected.customer_phone||'—'} readOnly/></div><div><label>Loan Amount</label><input value={money(selected.loan_amount_requested)} readOnly/></div></>}
      <div><label>Reference No. <span>(optional)</span></label><input value={form.reference_no} onChange={e=>setForm({...form,reference_no:e.target.value})}/></div>
      <div className="form-field-full"><label>Remarks <span>(optional)</span></label><textarea rows="2" value={form.remarks} onChange={e=>setForm({...form,remarks:e.target.value})}/></div>
    </div><div className="admin-modal-actions"><button type="button" className="admin-btn secondary" disabled={saving} onClick={()=>setShowNew(false)}>Cancel</button><button className="admin-btn" disabled={saving||!selected}>{saving?'Saving…':'✓ Save Receipt'}</button></div></form></div></div>}
  </div>
}
