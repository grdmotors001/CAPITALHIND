import { useEffect, useState } from 'react';
import { getAdminToken, getLoanDocuments } from './api';
import KycDocuments from '../../components/KycDocuments';
import DataTable from '../../components/DataTable';
import { usePagedList } from '../../components/usePagedList';
import RepoImport from './RepoImport';
import DealerMerge from './DealerMerge';

const fmt=v=>v?String(v).slice(0,10):'—';
const norm=v=>String(v||'').trim().toLowerCase();
const inr=v=>`₹${Number(v||0).toLocaleString('en-IN')}`;
const authHeaders=()=>({Authorization:`Bearer ${getAdminToken()}`});

export default function RepoCases(){
 const [dealers,setDealers]=useState([]),[fes,setFes]=useState([]),[statusTab,setStatusTab]=useState('ALL'),[error,setError]=useState('');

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
     if(d.webhook&&d.webhook.ok===false)setError('Repo CHFPL me update ho gaya, lekin GRD sync fail hua: '+(d.webhook.error||'unknown error'));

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

 const statusOf=r=>String(r.resale_status||'SEIZED').toUpperCase();

 const columns=[
  {key:'date',label:'Date / Time',locked:true,render:r=><>{fmt(r.repo_date)}<div className="muted">{String(r.repo_time||'').slice(0,5)}</div></>},
  {key:'loan',label:'Loan',locked:true,render:r=><><strong>{r.loan_applications?.loan_account_no||r.loan_applications?.application_no||'—'}</strong><div className="muted">{r.loan_applications?.application_no||''}</div>{r.loan_application_id&&<div style={{marginTop:6}}><KycDocuments loanId={r.loan_application_id} title={r.vehicle_no||'Repo'} loadDocs={getLoanDocuments} label="📷 Photos / Docs"/></div>}</>},
  {key:'customer',label:'Customer',render:r=><>{r.loan_applications?.customer_profiles?.full_name||'—'}<div className="muted">{r.loan_applications?.customer_profiles?.phone||''}</div></>},
  {key:'dealer',label:'Dealer',render:r=>r.loan_applications?.dealer_name||r.loan_applications?.dealer_master?.dealer_name||'—'},
  {key:'vehicle',label:'Vehicle / Model',render:r=><><strong>{r.vehicle_no||'—'}</strong><div className="muted">{r.model_name||'—'}</div></>},
  {key:'colour',label:'Colour',render:r=>r.colour||'—'},
  {key:'toolkit',label:'Toolkit',render:r=>r.toolkit||'—'},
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
  {key:'repo_fe',label:'Repo FE (Sheet)',render:r=>r.repo_fe_name||'—'},
  {key:'slip',label:'Factory Slip',render:r=>r.factory_slip_no||'—'},
  {key:'branch',label:'Branch (Sheet)',render:r=>r.branch_name||'—'},
  {key:'battery',label:'Battery',render:r=>r.battery_available?(`${r.battery_master?.battery_name||'—'} · ${r.battery_no||'—'}`):'No'},
  {key:'rc',label:'RC',render:r=>r.rc_available?'Yes':'No'},
  {key:'charger',label:'Charger',render:r=>r.charger_available?'Yes':'No'},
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
      {isFactory&&statusOf(r)==='SEIZED'&&<div className="muted" style={{marginTop:4,fontSize:10}}>Factory par vehicle HOLD rahega. Available karne se pehle showroom/dealer select karein.</div>}
    </>;
  }},
  {key:'remarks',label:'Remarks',defaultHidden:true,render:r=><span style={{whiteSpace:'normal',display:'block',minWidth:260}}>{r.remarks||'—'}</span>},
  {key:'created_at',label:'Created',defaultHidden:true,render:r=>fmt(r.created_at)},
 ];

 return <div className="admin-page">
  <div className="admin-page-head">
   <div><div className="admin-eyebrow">RECOVERY / ASSET CONTROL</div><h1>Vehicle Repo</h1><p>Repossessed vehicle register — search by vehicle, customer, loan, FI or parked dealer.</p></div>
   <div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}>
    <DealerMerge onDone={list.reload}/>
    <RepoImport onDone={list.reload}/>
    <div className="admin-count">{counts.ALL??list.total} repo{(counts.ALL??list.total)===1?'':'s'}</div>
   </div>
  </div>
  {(error||list.error)&&<div className="admin-alert error">⚠ {error||list.error}</div>}
  <section className="admin-card staff-list-card">
   <div className="admin-card-title"><div><h2>Repo Register</h2><span>Complete vehicle repossession history</span></div><button className="admin-btn secondary" onClick={list.reload} disabled={loading}>↻ Refresh</button></div>
   <div style={{padding:'14px 0 10px'}}><input className="admin-search" value={list.q} onChange={e=>list.setQ(e.target.value)} placeholder="🔎 Search vehicle / customer / mobile / loan / FI / dealer / slip / branch" /></div>
   <div style={{display:'flex',gap:8,flexWrap:'wrap',padding:'0 0 14px'}}>
    {[
      ['ALL','All'],['SEIZED','Hold'],['AVAILABLE_FOR_SALE','Available for Sale'],['SOLD','Sold']
    ].map(([key,label])=>
      <button key={key} type="button" onClick={()=>setStatusTab(key)} className="admin-btn secondary" style={{
        borderColor:statusTab===key?'#5b21b6':'#e5dcf5',
        background:statusTab===key?'#f0e7ff':'#fff',
        fontWeight:statusTab===key?800:600
      }}>{label} <span style={{marginLeft:4,opacity:.75}}>{counts[key]??'…'}</span></button>
    )}
   </div>
   <DataTable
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
 </div>
}
