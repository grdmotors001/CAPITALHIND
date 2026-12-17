import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { listLoanApplicationsPaged, getLoanProfile, uploadLoanProfileDocument, assignFieldExecutive, listUsers, decideApplication, submitTvr } from './api';
import Workflow from './Workflow';
import QuickEdit from './QuickEdit';
import LoanProfileModal from '../../components/LoanProfileModal';
import DataTable from '../../components/DataTable';
import { usePagedList } from '../../components/usePagedList';

const statusFor = (a) => {
  const s = String(a.application_status || '').toLowerCase();
  const tvr = String(a.tvr_status || 'pending').toLowerCase();
  if (s === 'rejected') return { key:'rejected', label:'Rejected', cls:'staff' };
  if (s === 'disbursed') return { key:'disbursed', label:'Disbursed', cls:'field_executive' };
  if (['approved','sanctioned'].includes(s) && !a.loan_account_no && a.approval_valid_until && a.approval_valid_until < new Date().toISOString().slice(0,10)) return { key:'expired', label:'DO Expired', cls:'staff' };
  if (s === 'fi_pending' || s === 'submitted') return { key:'fe', label:'Pending at FE', cls:'staff' };
  if (s === 'fi_done' && a.do_hold_remarks) return { key:'hold', label:'On Hold', cls:'staff' };
  if (s === 'fi_done' && tvr === 'verified') return { key:'do', label:'Pending at DO', cls:'staff' };
  if (s === 'fi_done') return { key:'tvr', label:tvr === 'failed' ? 'TVR Failed' : 'Pending at TVR', cls:'staff' };
  if (s === 'approved' && tvr === 'submitted') return { key:'do', label:'Pending at DO — TVR', cls:'staff' };
  if (s === 'approved' && tvr === 'hold') return { key:'tvr', label:'TVR On Hold', cls:'staff' };
  if (s === 'approved' && tvr === 'failed') return { key:'tvr', label:'TVR Failed', cls:'staff' };
  if (s === 'approved' && tvr === 'verified') return { key:'ready', label:'TVR Verified — Ready for Disbursement', cls:'field_executive' };
  if (s === 'approved') return { key:'bill', label:'Approved DO', cls:'field_executive' };
  return { key:'other', label:s.replaceAll('_',' ') || 'Pending', cls:'staff' };
};

const label = s => String(s||'').charAt(0).toUpperCase()+String(s||'').slice(1);
const fmt = v => v ? new Date(v).toLocaleDateString('en-IN') : '—';
const inr = v => `₹${Number(v||0).toLocaleString('en-IN')}`;
const daysLeft = d => Math.round((new Date(d) - new Date(new Date().toISOString().slice(0,10))) / 86400000);

const TABS = [
  ['assign','New','Who to assign to'],
  ['pending','Pending','All pending applications (not rejected)'],
  ['fe','AT FE','Field Executive ke paas'],
  ['do','AT DO','DO approval after TVR'],
  ['hold','HOLD','Cases put on hold by DO'],
  ['tvr','AT TVR','TVR pending / hold / failed after FI'],
  ['bill','Approved','Approved, disbursement baaki'],
  ['review','GRD REVIEW','GRD me bill ban gaya, loan open karna baaki'],
  ['loan','LOAN','Loans whose EMI has started (also in Loan Register)'],
  ['expired','Expired','Not disbursed within 30 days'],
  ['rejected','REJECTED','Rejected applications'],
  ['salaryking','SALARY KING','Salary King app se aaye loans'],
  ['grd','GRD MOTORS','GRD Motors applications only · View access only'],
];

export default function LoanApplications() {
  const [tab,setTab]=useState('assign');
  const [tabSlot,setTabSlot]=useState(null);
  useEffect(()=>{setTabSlot(document.getElementById('loan-app-header-tabs'))},[]);
  const [fes,setFes]=useState([]);
  const [pick,setPick]=useState({});
  const [busyId,setBusyId]=useState(null);
  const [notice,setNotice]=useState({type:'',text:''});
  useEffect(()=>{listUsers().then(d=>setFes((d.users||[]).filter(u=>u.role==='field_executive'&&u.is_active))).catch(e=>setNotice({type:'error',text:e.message}))},[]);
  const setP=(id,k,v)=>setPick(p=>({...p,[id]:{...p[id],[k]:v}}));
  const [profileId,setProfileId]=useState(null);
  const [editRow,setEditRow]=useState(null);

  const [sort,setSort]=useState({key:'',dir:'asc'});
  // Header click: ascending -> descending -> default order.
  const toggleSort=key=>setSort(s=>s.key!==key?{key,dir:'asc'}:s.dir==='asc'?{key,dir:'desc'}:{key:'',dir:'asc'});

  // Server-side pagination + search + tab filter. Silent refresh every 15s (current page only).
  const list=usePagedList(async({page,limit,q})=>{
    const d=await listLoanApplicationsPaged({page,limit,q,tab,sort:sort.key,dir:sort.dir});
    return {rows:d.applications||[],total:d.total||0,extra:d.counts||null};
  },{initialLimit:25,deps:[tab,sort.key,sort.dir],refreshMs:15000});

  const counts=list.extra||{};
  const isGrd=tab==='grd';
  const current=TABS.find(t=>t[0]===tab);

  async function assign(a){
    const {fe,cibil=a.cibil_score}=pick[a.id]||{};
    if(!fe){setNotice({type:'error',text:'Please select a Field Executive first.'});return}
    setBusyId(a.id);setNotice({type:'',text:''});
    try{
      const d=await assignFieldExecutive({loan_application_id:a.id,fe_user_id:fe,cibil_score:cibil});
      setNotice({type:'success',text:`${a.application_no}: ${d.message||'Assigned.'}`});
      setPick(p=>{const n={...p};delete n[a.id];return n});
      list.reload();
    }catch(e){setNotice({type:'error',text:e.message})}
    finally{setBusyId(null)}
  }

  const [remarks,setRemarks]=useState({});

  // AT DO: approved / hold / rejected.  AT TVR: positive / negative.
  async function act(a,decision){
    const isTvr=decision==='positive'||decision==='negative';
    const note=String(remarks[a.id]||'').trim();
    if(!note&&decision!=='approved'){setNotice({type:'error',text:`${a.application_no}: A remark is required.`});return}
    const name={approved:'APPROVE',hold:'HOLD',rejected:'REJECT',positive:'TVR POSITIVE',negative:'TVR NEGATIVE'}[decision];
    if(!window.confirm(`${a.application_no}: ${name}?`))return;
    setBusyId(a.id);setNotice({type:'',text:''});
    try{
      const d=await (isTvr?submitTvr:decideApplication)({loan_application_id:a.id,decision,remarks:note});
      setNotice({type:'success',text:`${a.application_no}: ${d.message||'Saved.'}`});
      setRemarks(r=>{const n={...r};delete n[a.id];return n});
      list.reload();
    }catch(e){setNotice({type:'error',text:e.message})}
    finally{setBusyId(null)}
  }

  const actionCell=(a,buttons)=><div style={{minWidth:230}}>
    <input placeholder="Remark" maxLength={500} style={{width:'100%',marginBottom:6}} value={remarks[a.id]||''} onChange={e=>setRemarks(r=>({...r,[a.id]:e.target.value}))}/>
    <div style={{display:'flex',gap:6}}>
      {buttons.map(([decision,label,cls])=><button key={decision} type="button" className={`admin-btn small ${cls}`} disabled={busyId===a.id} onClick={()=>act(a,decision)}>{label}</button>)}
    </div>
  </div>;

  // The day the application was created (sent by the dealer).
  const dateCol={key:'app_date',label:'Application Date',render:a=>fmt(a.submitted_at||a.created_at)};
  const allColumns=[
    {key:'application',label:'Application',locked:true,render:a=><><strong>{a.application_no||'—'}</strong><div className="muted">{a.physical_register_serial_no||''}</div>{a.vehicle_condition&&<div style={{marginTop:3}}><span className={`role-pill ${a.vehicle_condition==='old'?'staff':'field_executive'}`} style={{fontSize:10,padding:'2px 8px'}}>{a.vehicle_condition==='old'?'OLD':'NEW'}</span></div>}{a.source==='salaryking'&&<div style={{marginTop:3}}><span className="role-pill" style={{fontSize:10,padding:'2px 8px',background:'#0a5a47',color:'#fff'}}>SALARY KING</span></div>}</>},
    dateCol,
    {key:'customer',label:'Customer',render:a=><>{a.customer_name?<button type="button" className="lp-name-btn" title="Applicant / guarantor details & documents" onClick={()=>setProfileId(a.id)}>{a.customer_name}</button>:'—'}<div className="muted">{a.customer_phone||''}</div></>},
    {key:'dealer',label:'Dealer',render:a=><>{a.dealer_name||'—'}{a.dealer_code&&<div className="muted">{a.dealer_code}</div>}</>},
    {key:'vehicle',label:'Vehicle',render:a=>a.vehicle_model||'—'},
    {key:'loan_amount_requested',label:'Loan Amount',render:a=><>{inr(a.loan_amount_requested)}<div className="muted">{a.tenure_months?`${a.tenure_months} months`:'—'}</div></>},
    ...(tab==='assign'?[{key:'assign',label:'CIBIL + Assign to FE',locked:true,render:a=><div style={{display:'flex',gap:6,alignItems:'center'}}>
      <input type="number" min="300" max="900" placeholder="CIBIL" style={{width:90}} value={pick[a.id]?.cibil??a.cibil_score??''} onChange={e=>setP(a.id,'cibil',e.target.value)}/>
      <select style={{width:170}} value={pick[a.id]?.fe||''} onChange={e=>setP(a.id,'fe',e.target.value)}><option value="">Select FE…</option>{fes.map(f=><option key={f.id} value={f.id}>{f.full_name}</option>)}</select>
      <button type="button" className="admin-btn small" disabled={busyId===a.id} onClick={()=>assign(a)}>{busyId===a.id?'Assigning…':'Assign'}</button>
    </div>}]:[]),
    ...(tab==='pending'?[{key:'workflow',label:'Workflow',render:a=><Workflow app={a}/>}]:[]),
    ...(['bill','loan'].includes(tab)?[{key:'approved_at',label:'Date of Approved',render:a=>fmt(a.approved_at)},{key:'do_approved_by',label:'DO Approved By',render:a=>a.do_approved_by_name||'—'}]:[]),
    ...(tab==='review'?[{key:'grd_bill',label:'GRD Bill',locked:true,render:a=><><strong>{a.grd_bill_no||'—'}</strong><div className="muted">{fmt(a.grd_billed_at)}</div></>}]:[]),
    ...(tab==='hold'?[{key:'hold_remarks',label:'Hold Remark',render:a=>a.do_hold_remarks||'—'}]:[]),
    ...(tab==='assign'||tab==='fe'?[]:[{key:'do_valid',label:'DO Valid Till',render:a=>a.approval_valid_until&&['approved','sanctioned','disbursed'].includes(a.application_status)?<>{fmt(a.approval_valid_until)}{['approved','sanctioned'].includes(a.application_status)&&<div className="muted">{daysLeft(a.approval_valid_until)<0?'Expired':`${daysLeft(a.approval_valid_until)} days left`}</div>}</>:'—'}]),
    ...(['pending','do','hold','tvr','bill','loan'].includes(tab)?[{key:'tvr_info',label:'TVR',render:a=>{const t=a.tvr_status;const res=t==='verified'?'Positive':t==='failed'?'Negative':null;return res?<><span className={`role-pill ${t==='verified'?'field_executive':'staff'}`}>{res}</span><div className="muted">{a.tvr_done_by_name?`by ${a.tvr_done_by_name}`:''}{a.tvr_done_at?` · ${fmt(a.tvr_done_at)}`:''}</div>{a.tvr_remarks&&<div className="muted">“{a.tvr_remarks}”</div>}</>:<span className="muted">{a.loan_account_no?'—':'Pending'}</span>}}]:[]),
    ...(tab==='assign'?[]:[{key:'status',label:'Current Status',render:a=>{const st=statusFor(a);return <><span className={`role-pill ${st.cls}`}>{st.label}</span><div className="muted" style={{marginTop:4}}>System: {a.application_status||'—'}{a.tvr_status?` · TVR: ${a.tvr_status}`:''}</div></>}}]),
    ...(tab==='assign'?[]:[{key:'cibil_score',label:'CIBIL',defaultHidden:true,render:a=>a.cibil_score??'—'}]),
    ...(tab==='assign'?[]:[{key:'fi_recommendation',label:'FI Recommendation',defaultHidden:true}]),
    ...(tab==='assign'?[]:[{key:'fi_remarks',label:'FI Remarks',defaultHidden:true}]),
    ...(tab==='assign'?[]:[{key:'loan_account_no',label:'Loan A/c No.',defaultHidden:true,render:a=>a.loan_account_no?<strong>{a.loan_account_no}</strong>:'—'}]),
    ...(tab==='assign'?[]:[{key:'fe',label:'FE',render:a=>tab==='fe'&&!isGrd
      ? (()=>{const cur=a.assigned_fe_id?String(a.assigned_fe_id):'';const sel=pick[a.id]?.fe??cur;const changed=sel&&sel!==cur;
          return <div style={{display:'flex',gap:6,alignItems:'center'}}>
            <select style={{width:170}} value={sel} onChange={e=>setP(a.id,'fe',e.target.value)}>
              {cur&&!fes.some(f=>String(f.id)===cur)&&<option value={cur}>{a.assigned_fe_name||'Current FE'}</option>}
              {!cur&&<option value="">Select FE…</option>}
              {fes.map(f=><option key={f.id} value={String(f.id)}>{f.full_name}</option>)}
            </select>
            {changed&&<><button type="button" className="admin-btn small" disabled={busyId===a.id} onClick={()=>assign(a)}>{busyId===a.id?'Saving…':'Reassign'}</button>
              <button type="button" className="admin-btn small secondary" onClick={()=>setPick(p=>{const n={...p};delete n[a.id];return n})}>✕</button></>}
          </div>})()
      : tab==='bill'||tab==='loan'
        ? <>{a.fi_recommendation&&<span className={`role-pill ${a.fi_recommendation==='positive'?'field_executive':'staff'}`}>{label(a.fi_recommendation)}</span>}<div className="muted">{a.assigned_fe_name||'Not assigned'}</div></>
        : (a.assigned_fe_name||'Not assigned')}]),
    ...(tab==='assign'?[]:[{key:'assigned_at',label:'Assigned At',defaultHidden:true,render:a=>fmt(a.assigned_at)}]),
    ...(tab==='assign'?[]:[{key:'created_at',label:'Created',defaultHidden:true,render:a=>fmt(a.created_at)}]),
    ...(tab==='do'?[{key:'do_action',label:'Action',locked:true,render:a=>a.application_status==='fi_done'
      ? <>{actionCell(a,[['approved','Approve',''],['hold','Hold','secondary'],['rejected','Reject','danger']])}</>
      : <span className="muted">Already approved · TVR review in the DO panel</span>}]:[]),
    ...(tab==='hold'?[{key:'hold_action',label:'Action',locked:true,render:a=><>
      {actionCell(a,[...(a.tvr_status==='verified'?[['approved','Approve','']]:[]),['rejected','Reject','danger']])}
      {a.tvr_status!=='verified'&&<div className="muted">Mark TVR Positive first to approve</div>}
    </>}]:[]),
    ...(tab==='tvr'?[{key:'tvr_action',label:'Action',locked:true,render:a=>actionCell(a,[['positive','Positive',''],['negative','Negative','danger']])}]:[]),
    ...(tab==='bill'||tab==='review'||isGrd?[{key:'action',label:'Action',locked:true,render:a=>isGrd
      ? <span className="muted">View only</span>
      : !['bill','ready'].includes(statusFor(a).key)
        ? (tab==='review'?<span className="muted">Pehle approval / TVR poora karein ({statusFor(a).label})</span>:null)
        : a.tvr_status==='verified'
          ? <Link className="admin-btn small" to={`/app/admin/create-loan?application=${a.id}`}>Open / Start EMI</Link>
          // EMI cannot start without a positive TVR, so do the TVR right here.
          : actionCell(a,[['positive','TVR Positive',''],['negative','TVR Negative','danger']])}]:[]),
  ];
  // AT FE tab: only these columns, in this order, all visible by default.
  const FE_KEYS=['application','app_date','customer','dealer','vehicle','loan_amount_requested','cibil_score','fe','assigned_at'];
  const BILL_KEYS=['application','app_date','approved_at','do_approved_by','customer','dealer','vehicle','loan_amount_requested','do_valid','cibil_score','fi_remarks','fe','tvr_info','action'];
  const LOAN_KEYS=['loan_account_no','application','app_date','approved_at','do_approved_by','customer','dealer','vehicle','loan_amount_requested','cibil_score','fi_remarks','fe','tvr_info'];
  const SORT_KEYS={application:'application',customer:'customer',dealer:'dealer',vehicle:'vehicle',loan_amount_requested:'amount',approved_at:'approved_at',do_valid:'do_valid',tvr_info:'tvr',status:'status',workflow:'status',cibil_score:'cibil',fi_recommendation:'fi_recommendation',fi_remarks:'fi_remarks',loan_account_no:'loan_account_no',fe:'fe',assigned_at:'assigned_at',app_date:'submitted_at',created_at:'created_at',hold_remarks:'hold_remarks'};
  allColumns.forEach(c=>{if(SORT_KEYS[c.key])c.sortKey=SORT_KEYS[c.key]});
  // These columns are not needed in the AT DO tab.
  const DO_HIDDEN=['do_valid','status','loan_account_no'];
  const columns=tab==='do'||tab==='hold'
    ? allColumns.filter(c=>!DO_HIDDEN.includes(c.key))
    : tab==='fe'
    ? FE_KEYS.map(k=>allColumns.find(c=>c.key===k)).filter(Boolean).map(c=>({...c,defaultHidden:false}))
    : tab==='bill'||tab==='loan'
    ? (tab==='bill'?BILL_KEYS:LOAN_KEYS).map(k=>allColumns.find(c=>c.key===k)).filter(Boolean).map(c=>({...c,defaultHidden:false}))
    : allColumns;
  return <div className="admin-page">
    <div className="admin-page-head">
      <div>
        <div className="admin-eyebrow">LOAN APPLICATION</div>
        <h1>Loan Application</h1>
        <p>Complete application pipeline with live current status.</p>
      </div>
    </div>

    {notice.text&&<div className={`admin-alert ${notice.type}`}>{notice.text}</div>}
    {list.error&&<div className="admin-alert error">⚠ {list.error}</div>}

    {tabSlot&&createPortal(
    <div className="loan-app-top-tabs" style={{flexWrap:'wrap',margin:0,border:0,borderRadius:0,padding:'8px 24px'}}>
      {TABS.map(([key,label])=>
        <button key={key} className={tab===key?'active':''} onClick={()=>{setTab(key);setSort({key:'',dir:'asc'});list.setPage(1)}}>
          {label}<b>{counts[key]??'…'}</b>
        </button>
      )}
    </div>,
    tabSlot)}

    <section className="admin-card staff-list-card">
      <div className="admin-card-title">
        <div>
          <h2>{current[1]}</h2>
          <span>{current[2]}</span>
        </div>
        <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap',flex:1,justifyContent:'flex-start',marginLeft:24}}>
          <input
            className="admin-search"
            value={list.q}
            onChange={e=>list.setQ(e.target.value)}
            placeholder="🔎 Search application / customer / mobile"
            style={{width:360,maxWidth:'100%'}}
          />
          {!isGrd && <Link className="admin-btn secondary" to="/app/admin/manual-create-loan">＋ New Application</Link>}
          <button className="admin-btn" onClick={list.reload} disabled={list.loading}>↻ Refresh</button>
        </div>
      </div>

      <DataTable
        key={['assign','fe','bill','loan'].includes(tab)?tab:'o'}
        storageKey={['assign','fe','bill','loan'].includes(tab)?`chfpl:cols:loan-app-${tab}`:'chfpl:cols:loan-app-v2'}
        columns={columns}
        sort={sort}
        onSort={toggleSort}
        rows={list.rows}
        loading={list.loading}
        page={list.page}
        totalPages={list.totalPages}
        total={list.total}
        limit={list.limit}
        setPage={list.setPage}
        setLimit={list.setLimit}
        emptyText={isGrd?'No GRD Motors applications found.':tab==='assign'?'There is no new case.':'No applications in this tab.'}
      />
    </section>
    {editRow&&<QuickEdit row={editRow} onClose={()=>setEditRow(null)} onSaved={()=>{setEditRow(null);list.reload()}}/>}
    {profileId&&<LoanProfileModal loanId={profileId} loadProfile={getLoanProfile} uploadDoc={isGrd?null:uploadLoanProfileDocument} onClose={()=>setProfileId(null)} onEdit={isGrd?undefined:()=>{const r=list.rows.find(x=>x.id===profileId);if(r){setProfileId(null);setEditRow(r)}}}/>}
  </div>;
}
