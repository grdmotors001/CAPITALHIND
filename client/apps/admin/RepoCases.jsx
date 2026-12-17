import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { setRepoCounts } from './repoTabCounts';
import { getAdminToken, getLoanDocuments } from './api';
import KycDocuments from '../../components/KycDocuments';
import DataTable from '../../components/DataTable';
import { usePagedList } from '../../components/usePagedList';
import RepoImport from './RepoImport';

const fmt=v=>v?String(v).slice(0,10):'—';
const norm=v=>String(v||'').trim().toLowerCase();
const inr=v=>`₹${Number(v||0).toLocaleString('en-IN')}`;
const authHeaders=()=>({Authorization:`Bearer ${getAdminToken()}`});

 const TAB_STATUS={all:'ALL',hold:'SEIZED',available:'AVAILABLE_FOR_SALE',sold:'SOLD'};   // header tabs (route /repo-cases/:tab)

export default function RepoCases(){
 const {tab}=useParams();
 const statusTab=TAB_STATUS[tab]||'ALL';
 const [dealers,setDealers]=useState([]),[fes,setFes]=useState([]),[error,setError]=useState(''),[detailId,setDetailId]=useState(null);

 // Server-side pagination + search + status tab
 const list=usePagedList(async({page,limit,q})=>{
   const qs=new URLSearchParams({page:String(page),limit:String(limit),status:statusTab});
   if(q)qs.set('q',q);
   const r=await fetch(`/api/admin/repo-cases?${qs.toString()}`,{headers:authHeaders()});
   const d=await r.json().catch(()=>({}));
   if(!r.ok||!d.success)throw new Error(d.error||'Could not load Repo register');
   if(Array.isArray(d.field_executives))setFes(d.field_executives);
   return {rows:d.repossessions||[],total:d.total||0,extra:d.counts||null};
 },{initialLimit:25,deps:[statusTab]});
 const {rows,setRows,loading}=list;
 const counts=list.extra||{};
 useEffect(()=>{if(list.extra)setRepoCounts(list.extra)},[list.extra]);

 useEffect(()=>{
   (async()=>{
     try{
       const r=await fetch('/api/admin/dealers',{headers:authHeaders()});
       const d=await r.json().catch(()=>({}));
       if(r.ok&&d.success)setDealers(d.dealers||[]);
     }catch{/* dealer list is optional */}
   })();
 },[]);

 function dealerForRow(row){
   const parked=row.dealer_master||{};
   // parked_dealer_id is the CHFPL dealer_master.id, while dealer.id is the
   // GRD dealer id. Never compare those two numeric IDs directly because they
   // can collide (e.g. CHFPL Keshavpur id 310 vs a GRD dealer id 310).
   const byGrdId = parked.grd_dealer_id
     ? dealers.find(d=>String(d.grd_dealer_id||'')===String(parked.grd_dealer_id))
     : null;
   if(byGrdId)return byGrdId;
   const byCode = parked.dealer_code
     ? dealers.find(d=>norm(d.dealer_code)===norm(parked.dealer_code))
     : null;
   if(byCode)return byCode;
   const byName = parked.dealer_name
     ? dealers.find(d=>norm(d.dealer_name)===norm(parked.dealer_name))
     : null;
   if(byName)return byName;
   return null;
 }

 async function updateRepo(id,patch){
   setError('');
   try{
     const r=await fetch('/api/admin/repo-cases',{
       method:'POST',
       headers:{...authHeaders(),'Content-Type':'application/json'},
       body:JSON.stringify({id,...patch})
     });
     const d=await r.json().catch(()=>({}));
     if(!r.ok||!d.success)throw new Error(d.error||'Could not update Repo');
     if(d.webhook&&d.webhook.ok===false)setError('Repo was updated in CHFPL, but GRD sync failed: '+(d.webhook.error||'unknown error'));

     setRows(x=>x.map(row=>{
       if(row.id!==id)return row;
       const next={...row,...patch};
       if(Object.prototype.hasOwnProperty.call(patch,'seized_by_fe_id')){
         const f=fes.find(v=>v.id===patch.seized_by_fe_id);
         next.field_executive=f?{id:f.id,full_name:f.full_name}:row.field_executive;
       }
       if(Object.prototype.hasOwnProperty.call(patch,'parked_dealer_id')){
         const selected=dealers.find(v=>String(v.id)===String(patch.parked_dealer_id||''));
         next.dealer_master=patch.parked_dealer_id==='factory'?{
           dealer_name:'GRD Factory',
           dealer_code:'GRD-FACTORY'
         }:selected?{
           dealer_name:selected.dealer_name||'',
           dealer_code:selected.dealer_code||''
         }:null;
       }
       return next;
     }));
   }catch(e){setError(e.message)}
 }

 const detailRow=detailId?rows.find(r=>r.id===detailId):null;
 const statusOf=r=>String(r.resale_status||'SEIZED').toUpperCase();

 const columns=[
  {key:'date',label:'Date / Time',locked:true,render:r=><>{fmt(r.repo_date)}<div className="muted">{String(r.repo_time||'').slice(0,5)}</div></>},
  {key:'loan',label:'Loan',locked:true,render:r=>{
    const no=r.loan_applications?.loan_account_no||r.loan_applications?.application_no||'—';
    return <>{r.loan_application_id
      ? <KycDocuments loanId={r.loan_application_id} title={r.vehicle_no||'Repo'} loadDocs={getLoanDocuments} className="repo-link" label={no}/>
      : <strong>{no}</strong>}
      <div className="muted">{r.loan_applications?.application_no||''}</div></>;
  }},
  {key:'customer',label:'Customer',render:r=><><button type="button" className="repo-link" onClick={()=>setDetailId(r.id)} title="Open full Repo details">{r.loan_applications?.customer_profiles?.full_name||'—'}</button><div className="muted">{r.loan_applications?.dealer_name||r.loan_applications?.dealer_master?.dealer_name||'—'}</div></>},
  {key:'vehicle',label:'Vehicle / Model',render:r=><><strong>{r.vehicle_no||'—'}</strong><div className="muted">{r.model_name||'—'}</div></>},
  {key:'colour',label:'Colour',render:r=><>{r.colour||'—'}<div className="muted">Toolkit: {r.toolkit||'—'}</div></>},
  {key:'ledger_no',label:'Ledger No.',defaultHidden:true,render:r=>r.loan_applications?.ledger_no||r.sold_ledger_no||'—'},
  {key:'status',label:'Status',render:r=>statusOf(r)==='SOLD'
    ? <div><strong style={{color:'#1f7a45'}}>Sold</strong>
        <div className="muted" style={{fontSize:10,lineHeight:1.5}}>
          {r.sold_customer_name||'—'} · {fmt(r.sold_date)}<br/>
          Sale {inr(r.sold_amount)} · Loan {inr(r.sold_loan_amount)} · Bal {inr(r.sold_balance_amount)}<br/>
          {Number(r.sold_loan_amount||0)>0?('Ledger: '+(r.sold_ledger_no||'—')+' · '):''}DO: {r.sold_do_no||'—'}
        </div></div>
    : <select className="repo-status-select" value={r.resale_status||'SEIZED'} onChange={e=>updateRepo(r.id,{resale_status:e.target.value})}>
       <option value="SEIZED">HOLD</option>
       <option value="AVAILABLE_FOR_SALE" disabled={norm(r.dealer_master?.dealer_code)==='grd-factory'}>Available for Sale</option>
      </select>},
  {key:'sale_type',label:'Sale Type',render:r=>{
    const ss=String(r.sheet_status||'').toUpperCase();
    if(!ss)return '—';
    if(ss==='REFINANCE')return <div><strong style={{color:'#1f7a45'}}>Refinance</strong><div className="muted" style={{fontSize:10}}>Sold · new ledger no.</div>
      <input className="admin-search" style={{width:130,padding:'4px 8px',fontSize:12,marginTop:4}} defaultValue={r.refinance_ledger_no||''} placeholder="New ledger no."
        key={r.id+':'+(r.refinance_ledger_no||'')}
        onBlur={e=>{const v=e.target.value.trim().toUpperCase();if(v!==String(r.refinance_ledger_no||''))updateRepo(r.id,{refinance_ledger_no:v});}}/></div>;
    if(ss==='CASH SALE')return <div><strong style={{color:'#1f7a45'}}>Cash Sale</strong><div className="muted" style={{fontSize:10}}>Sold</div></div>;
    if(ss==='SCRAP')return <div><strong>Scrap</strong><div className="muted" style={{fontSize:10}}>Sold</div></div>;
    if(ss==='REPO')return <strong>Repo</strong>;
    return <strong>{ss.charAt(0)+ss.slice(1).toLowerCase()}</strong>;
  }},
  {key:'fi',label:'FI',render:r=><select className="repo-park-select" value={r.seized_by_fe_id||''} onChange={e=>e.target.value&&updateRepo(r.id,{seized_by_fe_id:e.target.value})} title="Change Field Executive">
    {!fes.some(f=>f.id===r.seized_by_fe_id)&&<option value={r.seized_by_fe_id||''}>{r.field_executive?.full_name||'—'}</option>}
    {fes.map(f=><option key={f.id} value={f.id}>{f.full_name}{f.is_active?'':' (inactive)'}</option>)}
  </select>},
  {key:'slip',label:'Factory Slip',render:r=>r.factory_slip_no||'—'},
  {key:'battery',label:'Battery',render:r=><>{r.battery_available?(`${r.battery_master?.battery_name||'—'} · ${r.battery_no||'—'}`):'No'}<div className="muted">Charger: {r.charger_available?'Yes':'No'}</div></>},
  {key:'rc',label:'RC',render:r=>r.rc_available?'Yes':'No'},
  {key:'park',label:'Park At / Showroom',render:r=>{
    const selectedDealer=dealerForRow(r);
    const isFactory=norm(r.dealer_master?.dealer_code)==='grd-factory';
    const isAvailable=statusOf(r)==='AVAILABLE_FOR_SALE';
    return <>
      <select
        value={selectedDealer?.id|| (isFactory?'factory':'')}
        onChange={e=>updateRepo(r.id,{parked_dealer_id:e.target.value||'factory'})}
        title="Change parked dealer"
        className="repo-park-select"
      >
        {isAvailable&&isFactory&&<option value="" disabled>Select showroom / dealer</option>}
        {(!isAvailable||isFactory)&&<option value="factory" disabled={isAvailable}>GRD Factory</option>}
        {dealers.map(d=><option key={d.id} value={d.id}>{d.dealer_name||'Unnamed Dealer'}</option>)}
      </select>
      {isFactory&&statusOf(r)==='SEIZED'&&<div className="muted" style={{marginTop:4,fontSize:10}}>The vehicle will stay on HOLD at the Factory. Select a showroom/dealer before making it Available.</div>}
    </>;
  }},
  {key:'remarks',label:'Remarks',defaultHidden:true,render:r=><span style={{whiteSpace:'normal',display:'block',minWidth:260}}>{r.remarks||'—'}</span>},
  {key:'created_at',label:'Created',defaultHidden:true,render:r=>fmt(r.created_at)},
 ];

 return <div className="admin-page">
  <div className="admin-page-head">
   <div><div className="admin-eyebrow">RECOVERY / ASSET CONTROL</div><h1>Vehicle Repo</h1></div>
   <div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}>
    <RepoImport onDone={list.reload}/>
    <button type="button" className="admin-btn secondary" onClick={list.reload} disabled={loading}>↻ Refresh</button>
    <span id="repo-cols-slot" style={{display:'inline-flex'}}/>
    <div className="admin-count">{counts.ALL??list.total} repo{(counts.ALL??list.total)===1?'':'s'}</div>
   </div>
  </div>
  <style>{`.repo-link{background:none;border:0;padding:0;font:inherit;font-weight:800;color:var(--maroon,#5b21b6);cursor:pointer;text-align:left;text-decoration:underline;text-underline-offset:3px}.repo-link:hover{opacity:.8}.repo-detail-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px 18px}.repo-detail-sec{margin:14px 0 6px;font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:var(--ink-soft,#8a7f5a)}.repo-list .admin-table-wrap{max-height:max(360px,calc(100vh - 240px));overflow:auto}.repo-list .admin-table thead th{position:sticky;top:0;z-index:5;box-shadow:inset 0 -1px 0 var(--line)}`}</style>
  {(error||list.error)&&<div className="admin-alert error">⚠ {error||list.error}</div>}
  <section className="admin-card staff-list-card repo-list">
   <div style={{padding:'0 0 12px'}}><input className="admin-search" value={list.q} onChange={e=>list.setQ(e.target.value)} placeholder="🔎 Search vehicle / customer / mobile / loan / FI / dealer / slip / branch" /></div>
   <DataTable
    toolbarPortalId="repo-cols-slot"
    storageKey="chfpl:cols:repo-cases:v2"
    columns={columns}
    rows={rows}
    loading={loading}
    page={list.page}
    totalPages={list.totalPages}
    total={list.total}
    limit={list.limit}
    setPage={list.setPage}
    setLimit={list.setLimit}
    emptyText="No Repo records found."
   />
  </section>
  {detailRow&&<RepoDetail r={detailRow} onClose={()=>setDetailId(null)} statusOf={statusOf}/>}
 </div>
}

function DField({label,children}){
 return <div><div className="muted" style={{fontSize:11}}>{label}</div><div style={{fontWeight:600,whiteSpace:'normal'}}>{children===0?0:(children||'—')}</div></div>;
}

// Full Repo details (opens from the customer name)
function RepoDetail({r,onClose,statusOf}){
 const la=r.loan_applications||{},cp=la.customer_profiles||{},st=statusOf(r);
 const stLabel=st==='SOLD'?'Sold':st==='AVAILABLE_FOR_SALE'?'Available for Sale':'Hold';
 const ss=String(r.sheet_status||'').toUpperCase();
 const saleType={'CASH SALE':'Cash Sale (Sold)','REFINANCE':'Refinance (Sold)','SCRAP':'Scrap (Sold)','REPO':'Repo','RELEASE':'Released','CLOSED':'Closed'}[ss]||ss;
 return <div className="admin-modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&onClose()}>
  <section className="admin-modal" style={{width:'min(860px,96vw)',maxHeight:'92vh',overflow:'auto'}}>
   <div className="admin-modal-head">
    <div><div className="admin-eyebrow">REPO · FULL DETAILS</div><h2>{cp.full_name||'—'}</h2>
     <span className="muted">{la.loan_account_no||la.application_no||'—'} · {r.vehicle_no||'—'}</span></div>
    <button type="button" className="admin-btn secondary" onClick={onClose}>✕</button>
   </div>

   <div className="repo-detail-sec">Customer / Loan</div>
   <div className="repo-detail-grid">
    <DField label="Customer">{cp.full_name}</DField>
    <DField label="Mobile">{cp.phone}</DField>
    <DField label="Loan No.">{la.loan_account_no}</DField>
    <DField label="Application No.">{la.application_no}</DField>
    <DField label="Ledger No.">{la.ledger_no||r.sold_ledger_no}</DField>
    <DField label="Loan Dealer">{la.dealer_name||la.dealer_master?.dealer_name}</DField>
   </div>

   <div className="repo-detail-sec">Vehicle</div>
   <div className="repo-detail-grid">
    <DField label="Vehicle No.">{r.vehicle_no}</DField>
    <DField label="Model">{r.model_name}</DField>
    <DField label="Colour">{r.colour}</DField>
    <DField label="Toolkit">{r.toolkit}</DField>
   </div>

   <div className="repo-detail-sec">Repo</div>
   <div className="repo-detail-grid">
    <DField label="Repo Date / Time">{fmt(r.repo_date)} {String(r.repo_time||'').slice(0,5)}</DField>
    <DField label="Status">{stLabel}</DField>
    <DField label="Sale Type (Sheet)">{saleType}</DField>
    {ss==='REFINANCE'&&<DField label="New Ledger No. (Refinance)">{r.refinance_ledger_no}</DField>}
    <DField label="FI (Field Executive)">{r.field_executive?.full_name}</DField>
    <DField label="Repo FE (Sheet)">{r.repo_fe_name}</DField>
    <DField label="Factory Slip">{r.factory_slip_no}</DField>
    <DField label="Branch (Sheet)">{r.branch_name}</DField>
    <DField label="Parked At / Showroom">{r.dealer_master?.dealer_name}</DField>
   </div>

   <div className="repo-detail-sec">Battery &amp; Documents</div>
   <div className="repo-detail-grid">
    <DField label="Battery">{r.battery_available?`${r.battery_master?.battery_name||'—'} · ${r.battery_no||'—'}`:'No'}</DField>
    <DField label="RC">{r.rc_available?'Yes':'No'}</DField>
    <DField label="Charger">{r.charger_available?'Yes':'No'}</DField>
   </div>

   {st==='SOLD'&&<>
    <div className="repo-detail-sec">Sale</div>
    <div className="repo-detail-grid">
     <DField label="Sold To">{r.sold_customer_name}</DField>
     <DField label="Sale Date">{fmt(r.sold_date)}</DField>
     <DField label="Sale Amount">{inr(r.sold_amount)}</DField>
     <DField label="Loan Amount">{inr(r.sold_loan_amount)}</DField>
     <DField label="Balance">{inr(r.sold_balance_amount)}</DField>
     <DField label="Sale Ledger No.">{r.sold_ledger_no}</DField>
     <DField label="DO No.">{r.sold_do_no}</DField>
    </div>
   </>}

   <div className="repo-detail-sec">Remarks</div>
   <div style={{whiteSpace:'normal'}}>{r.remarks||'—'}</div>
   <div className="muted" style={{marginTop:10,fontSize:11}}>Created: {fmt(r.created_at)}</div>
  </section>
 </div>;
}
