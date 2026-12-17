import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import ExcelJS from 'exceljs';
import { listReceiptLoans, listReceipts, listLoanCasesPaged, listLoanCaseCounts, listHPOptions } from './api';
import PersonSearch from './PersonSearch';
import DataTable from '../../components/DataTable';
import { usePagedList } from '../../components/usePagedList';
import { CASE_STATUS, caseStatusLabel } from './caseStatus';
import { LoanDocsPanel } from '../../components/LoanProfileModal';
import { getLoanProfile, uploadLoanProfileDocument } from './api';
import { printLoanDetail } from './printUtils';

function money(v){return `₹${Number(v||0).toLocaleString('en-IN',{maximumFractionDigits:2})}`}
// column key -> sort key (must match the allowed list in backend/lib/api/admin/loan-cases.js)
const SORT_KEYS={loan:'loan_account_no',customer:'customer',vehicle:'vehicle_no',chassis_no:'chassis_no',ledger:'ledger_no',file:'file_no',cheques_qty:'cheques_qty',hypothecation:'hypothecation',do_no:'do_no',loan_amount_requested:'loan_amount_requested',principal_amount:'principal_amount',interest_rate:'interest_rate',interest_amount:'interest_amount',emi_amount:'emi_amount',emi_no:'emi_no',tenure_months:'tenure_months',application_status:'application_status',case_received_date:'case_received_date',fi_send_date:'fi_send_date',fi_received_date:'fi_received_date',fi_status:'fi_status',fi_executive_name:'fi_executive_name',sanction_date:'sanction_date',approved_by:'approved_by',approved_at:'approved_at',approval_valid_until:'approval_valid_until',file_received_date:'file_received_date',file_check_date:'file_check_date',vehicle_registration_date:'vehicle_registration_date',disbursement_date:'disbursement_date',disbursed_amount:'disbursed_amount',case_status:'case_status'};

const REPO_STATUS={SEIZED:'Hold',ALLOCATED_TO_GRD:'Hold',AVAILABLE_FOR_SALE:'Available for Sale',SOLD:'Sold'};

// Side-panel fields shown according to the loan: repo details only when a repo record exists,
// legal / seized dates only for those statuses, closure info only for closed loans.
const fd=(v)=>v?String(v).slice(0,10):'—';
function loanDetailFields(l){
 const r=l.vehicle_repossessions?.[0];
 const st=l.case_status||'active';
 const f=[
  ['Customer',l.customer_profiles?.full_name||l.customer_name],['Mobile',l.customer_profiles?.phone||l.customer_phone],
  ['Vehicle No.',l.vehicle_no],['Chassis No.',l.chassis_no],['Ledger No.',l.ledger_no],['File No.',l.file_no],
  ['Loan Amount',money(l.loan_amount_requested)],['Case Status',caseStatusLabel(st)],
 ];
 if(Number(l.principal_amount)>0)f.push(['Sanctioned Amt',money(l.principal_amount)]);
 if(Number(l.emi_amount)>0)f.push(['EMI',money(l.emi_amount)]);
 if(Number(l.tenure_months)>0||Number(l.emi_no)>0)f.push(['Tenure',`${l.tenure_months||l.emi_no} months`]);
 if(Number(l.interest_rate)>0)f.push(['Interest Rate',`${l.interest_rate}%`]);
 if(l.approval_valid_until)f.push(['Approval Valid Till',fd(l.approval_valid_until)]);
 if(l.disbursement_date)f.push(['Disbursement Date',fd(l.disbursement_date)]);
 if(Number(l.disbursed_amount)>0)f.push(['Disbursed Amt',money(l.disbursed_amount)]);
 if(st==='suit_filed'&&l.suit_filed_at)f.push(['Suit Filed At',fd(l.suit_filed_at)]);
 if((st==='vehicle_seized'||r)&&l.vehicle_seized_at)f.push(['Vehicle Seized At',fd(l.vehicle_seized_at)]);
 if(r){
  f.push(['Repo Date',fd(r.repo_date)],['Repo Time',r.repo_time],['Repo Vehicle',r.vehicle_no],
   ['Battery',r.battery_available?`${r.battery_master?.battery_name||'Yes'} · ${r.battery_no||'—'}`:'No'],
   ['RC',r.rc_available?'Yes':'No'],['Charger',r.charger_available?'Yes':'No'],['Parked At',r.dealer_master?.dealer_name]);
  if(r.resale_status)f.push(['Repo Status',REPO_STATUS[r.resale_status]||'Hold']);
 }
 return f;
}

async function request(path,opts={}){const token=localStorage.getItem('chfpl_admin_token');const r=await fetch(`/api/admin/${path}`,{method:opts.method||'GET',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:opts.body?JSON.stringify(opts.body):undefined});const d=await r.json().catch(()=>({}));if(!r.ok||!d.success)throw new Error(d.error||'Request failed');return d}

export default function LoanCases(){
 const [error,setError]=useState(''),[message,setMessage]=useState(''),[editing,setEditing]=useState(null),[saving,setSaving]=useState(false);
 const [preview,setPreview]=useState(null),[previewLoading,setPreviewLoading]=useState(false);
 const [ledgerExtras,setLedgerExtras]=useState({expenses:[],charges:[],people:{},summary:null,bounce_charge_flat:null});
 const CHARGE_TYPES=[['notice','Notice'],['legal_notice','Legal Notice'],['bounce','Bank Bounce'],['bank_charge','Bank Charge'],['visit','Visit Charge'],['noc','NOC Charges'],['other','Other']];
 const blankCharge=()=>({charge_type:'notice',amount:'',date:new Date().toISOString().slice(0,10),emi_no:'',remarks:''});
 const [chargeOpen,setChargeOpen]=useState(false),[chargeForm,setChargeForm]=useState(blankCharge()),[chargeSaving,setChargeSaving]=useState(false),[chargeEditId,setChargeEditId]=useState(null);
 const toExtras=led=>({expenses:led.expenses||[],charges:led.charges||[],people:led.people||{},summary:led.summary||null,bounce_charge_flat:led.bounce_charge_flat??null});
 const [importing,setImporting]=useState(false),[importResult,setImportResult]=useState(null);
 // Header tabs: All + only the Loan Statuses that have at least one case (Running, Theft, Legal...).
 const [statusFilter,setStatusFilter]=useState(''),[counts,setCounts]=useState({}),[tabSlot,setTabSlot]=useState(null);
 useEffect(()=>{setTabSlot(document.getElementById('loan-cases-header-tabs'))},[]);
 const loadCounts=()=>listLoanCaseCounts().then(d=>{const c={...(d.counts||{}),...(d.repo_count?{'src:repo':d.repo_count}:{}),...(d.source_counts?.salaryking?{'src:salaryking':d.source_counts.salaryking}:{})};setCounts(c);setStatusFilter(cur=>cur&&!c[cur]?'':cur)}).catch(()=>{});
 useEffect(()=>{loadCounts()},[]);
 // Header sorting (server side, on the full data): click = A→Z, again = Z→A, third time = default.
 const [sort,setSort]=useState({key:'',dir:''});
 const onSort=key=>setSort(s=>s.key!==key?{key,dir:'asc'}:s.dir==='asc'?{key,dir:'desc'}:{key:'',dir:''});
 const list=usePagedList(async({page,limit,q})=>{const d=await listLoanCasesPaged({page,limit,q,caseStatus:statusFilter,sort:sort.key,dir:sort.dir});return{rows:d.loans||[],total:d.total||0}},{initialLimit:25,deps:[statusFilter,sort.key,sort.dir]});
 // If coming from Party Master, search the loan given in ?q=.
 const [params]=useSearchParams();
 useEffect(()=>{const q=params.get('q');if(q){list.setQ(q);openByNo(q)}},[params]); // eslint-disable-line react-hooks/exhaustive-deps
 const loans=list.rows, loading=list.loading;
 const load=()=>{loadCounts();return list.reload()};
 const totalAll=Object.entries(counts).filter(([k])=>!k.startsWith('src:')).reduce((n,[,c])=>n+c,0);
 const statusTabs=[['', 'All Loans', totalAll],...CASE_STATUS.filter(([v])=>counts[v]>0).map(([v,t])=>[v,t,counts[v]]),...(counts['src:repo']>0?[['src:repo','Repo',counts['src:repo']]]:[]),...(counts['src:salaryking']>0?[['src:salaryking','Salary King',counts['src:salaryking']]]:[])];

 const IMPORT_HEADERS=[
  ['application_no','Application No.'],['loan_account_no','Loan Account No.*'],['application_status','Application Status'],['case_status','Case Status'],
  ['customer_name','Customer Name*'],['customer_phone','Customer Mobile*'],['customer_email','Customer Email'],['customer_dob','Customer DOB'],['customer_gender','Customer Gender'],['customer_address','Customer Address'],['customer_landmark','Customer Landmark'],['customer_city','Customer City'],['customer_state','Customer State'],['customer_pincode','Customer Pincode'],['customer_ownership_status','Applicant Own / Rented'],['customer_pan','Customer PAN'],['customer_aadhaar_masked','Customer Aadhaar (masked)'],['customer_electricity_ca_no','Customer Electricity C.A No.'],['customer_occupation','Customer Occupation'],['customer_monthly_income','Customer Monthly Income'],
  ['dealer_code','Dealer Code'],['dealer_name','Dealer Name'],['vehicle_model_id','Vehicle Model ID'],['vehicle_model_name','Vehicle Model Name'],['vehicle_price','Vehicle Price'],['down_payment','Down Payment'],['loan_amount_requested','Loan Amount'],['tenure_months','Tenure (Months)'],
  ['physical_register_serial_no','Physical Register No.'],['vehicle_no','Vehicle No.'],['chassis_no','Chassis No.'],['ledger_no','Ledger / Register No.'],['file_no','File No.'],['file_record_no','File Record No.'],['cheques_qty','Cheques Qty'],['hypothecation','Hypothecation'],['do_no','D.O No. (Loan No.)'],['case_received_date','Case Received Date'],['fi_send_date','FI Assigned Date'],['fi_received_date','FI Approved / Received Date'],['fi_status','FI Status'],['fi_executive_name','Field Executive'],['sanction_date','Sanction Date'],['approved_by','Approved By'],['file_received_date','File Received Date'],['file_check_date','File Check Date'],['interest_rate','Interest Rate %'],['interest_amount','Total Interest'],['principal_amount','Loan Sanctioned Amount'],['emi_no','Loan Tenor / EMI No.'],['emi_amount','Loan EMI'],['vehicle_registration_date','Vehicle Registration Date'],['approved_at','Approved At'],['approval_valid_until','Approval Valid Until'],['cibil_score','CIBIL Score'],['cibil_checked_at','CIBIL Checked At'],['disbursement_date','Disbursed Date'],['disbursed_amount','Disbursed Amount'],['suit_filed_at','Suit Filed At'],['vehicle_seized_at','Vehicle Seized At'],
  ['guarantor_1_name','Guarantor 1 Name'],['guarantor_1_relation','Guarantor 1 Relation'],['guarantor_1_phone','Guarantor 1 Phone'],['guarantor_1_address','Guarantor 1 Address'],['guarantor_1_ownership_status','Guarantor 1 Own / Rented'],['guarantor_1_landmark','Guarantor 1 Landmark'],['guarantor_1_pan','Guarantor 1 PAN'],['guarantor_1_aadhaar_masked','Guarantor 1 Aadhaar (masked)'],['guarantor_1_electricity_ca_no','Guarantor 1 Electricity C.A No.'],
  ['guarantor_2_name','Guarantor 2 Name'],['guarantor_2_relation','Guarantor 2 Relation'],['guarantor_2_phone','Guarantor 2 Phone'],['guarantor_2_address','Guarantor 2 Address'],['guarantor_2_ownership_status','Guarantor 2 Own / Rented'],['guarantor_2_landmark','Guarantor 2 Landmark'],['guarantor_2_pan','Guarantor 2 PAN'],['guarantor_2_aadhaar_masked','Guarantor 2 Aadhaar (masked)'],['guarantor_2_electricity_ca_no','Guarantor 2 Electricity C.A No.'],
  ['co_borrower_name','Co-Borrower Name'],['co_borrower_relation','Co-Borrower Relation'],['co_borrower_phone','Co-Borrower Phone'],['co_borrower_email','Co-Borrower Email'],['co_borrower_dob','Co-Borrower DOB'],['co_borrower_gender','Co-Borrower Gender'],['co_borrower_address','Co-Borrower Address'],['co_borrower_landmark','Co-Borrower Landmark'],['co_borrower_city','Co-Borrower City'],['co_borrower_state','Co-Borrower State'],['co_borrower_pincode','Co-Borrower Pincode'],['co_borrower_ownership_status','Co-Borrower Own / Rented'],['co_borrower_pan','Co-Borrower PAN'],['co_borrower_aadhaar_masked','Co-Borrower Aadhaar (masked)'],['co_borrower_electricity_ca_no','Co-Borrower Electricity C.A No.'],['co_borrower_occupation','Co-Borrower Occupation'],['co_borrower_monthly_income','Co-Borrower Monthly Income']
 ];
 async function downloadTemplate(){
   const a=document.createElement('a'); a.href='/CHF_Loan_Case_Import_Template.xlsx'; a.download='CHF_Loan_Case_Import_Template.xlsx'; document.body.appendChild(a); a.click(); a.remove();
 }
 async function importFile(e){
   const file=e.target.files?.[0]; e.target.value=''; if(!file)return; setImportResult(null);setError('');setImporting(true);
   try{ const wb=new ExcelJS.Workbook(); await wb.xlsx.load(await file.arrayBuffer()); const ws=wb.worksheets[0]; if(!ws)throw new Error('Excel sheet not found.');
     const headers=(ws.getRow(1).values||[]).slice(1).map(v=>String(v||'').trim());
     const normalizeHeader=(h)=>String(h||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
     const headerAliases={
       's no':'legacy_sno','case status':'case_status','own rented':'customer_ownership_status','own rented applicant':'customer_ownership_status','own rented applicant name':'customer_ownership_status',
       'hypothication':'hypothecation','hypothecation':'hypothecation','d o no loan no':'do_no','do no loan no':'do_no','loan no':'loan_account_no',
       'applicant name':'customer_name','mobile number':'customer_phone','address':'customer_address','land mark':'customer_landmark','aadhaar card no':'customer_aadhaar_masked','pan no':'customer_pan','c a no electricity':'customer_electricity_ca_no',
       'co applicant name':'co_borrower_name','co applicant relation':'co_borrower_relation','relation':'co_borrower_relation','co applicant address':'co_borrower_address','co applicant mobile no':'co_borrower_phone','co applicant aadhaar card no':'co_borrower_aadhaar_masked','co applicant pan no':'co_borrower_pan','co applicant c a no electricity':'co_borrower_electricity_ca_no','co applicant own rented':'co_borrower_ownership_status',
       'guarantor name':'guarantor_1_name','guarantor address':'guarantor_1_address','guarantor mobile no':'guarantor_1_phone','guarantor aadhaar card no':'guarantor_1_aadhaar_masked','guarantor pan no':'guarantor_1_pan','guarantor c a no electricity':'guarantor_1_electricity_ca_no','guarantor own rented':'guarantor_1_ownership_status',
       'fi send date':'fi_send_date','fi received date':'fi_received_date','fi stauts':'fi_status','fi status':'fi_status','fi excutive name':'fi_executive_name','fi executive name':'fi_executive_name','date to dealer sanction':'sanction_date','approved by':'approved_by','file received date':'file_received_date','file check date':'file_check_date','disbursed date':'disbursement_date','loan amount':'loan_amount_requested','interest rate':'interest_rate','interest rate percent':'interest_rate','interest amt':'interest_amount','interest amount':'interest_amount','principal amount':'principal_amount','emi no':'emi_no','emi':'emi_amount','invoice date':'vehicle_registration_date','disbursed amt':'disbursed_amount','ledger no':'ledger_no','vehicle no':'vehicle_no'
     };
     const keyByHeader=Object.fromEntries(IMPORT_HEADERS.map(([k,label])=>[normalizeHeader(label),k]));
     Object.assign(keyByHeader,headerAliases);
     const rows=[]; ws.eachRow((row,n)=>{if(n===1)return; const vals=(row.values||[]).slice(1); const obj={}; headers.forEach((h,i)=>{const key=keyByHeader[normalizeHeader(h)];if(key)obj[key]=vals[i]??'';}); if(Object.values(obj).some(v=>String(v??'').trim()!==''))rows.push(obj);});
     if(!rows.length)throw new Error('No data rows found.'); if(rows.length>500)throw new Error('Maximum 500 rows per import.');
     const token=localStorage.getItem('chfpl_admin_token'); const resp=await fetch('/api/admin/import-loan-cases',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({rows})}); const d=await resp.json().catch(()=>({})); if(!resp.ok||!d.success)throw new Error(d.error||'Import failed'); setImportResult(d); await load();
   }catch(err){setError(err.message)}finally{setImporting(false)}
 }

 async function openPreview(row){
   setPreview({loan:row,receipts:[]});setPreviewLoading(true);setError('');
   try{
     const [ld,rd,led]=await Promise.all([listReceiptLoans(row.id),listReceipts(row.id),request(`loan-ledger?loan_application_id=${encodeURIComponent(row.id)}`)]);
     const loan=(ld.loans||[]).find(x=>String(x.id)===String(row.id))||row;
     const receipts=(rd.receipts||[]).filter(r=>String(r.loan_application_id)===String(row.id));
     setPreview({loan,receipts});
     setLedgerExtras(toExtras(led));
   }catch(e){setPreview({loan:row,receipts:[]});setError(e.message)}finally{setPreviewLoading(false)}
 }
 // From the search dropdown: find the loan and open the detail + ledger panel directly.
 async function openByNo(no){
   try{
     const d=await listLoanCasesPaged({page:1,limit:25,q:no});
     const row=(d.loans||[]).find(l=>l.loan_account_no===no||l.application_no===no);
     if(row) await openPreview(row); else setError(`The loan account for ${no} has not been created yet (it is only an application).`);
   }catch(e){setError(e.message)}
 }
 async function reloadLedger(){
   const led=await request(`loan-ledger?loan_application_id=${encodeURIComponent(preview.loan.id)}`); setLedgerExtras(toExtras(led));
   const rd=await listReceipts(preview.loan.id); setPreview(p=>p&&({...p,receipts:(rd.receipts||[]).filter(r=>String(r.loan_application_id)===String(p.loan.id))}));
 }
 async function addCharge(e){
   e.preventDefault(); if(!preview) return; setChargeSaving(true); setError(''); setMessage('');
   try {
     const body=chargeEditId
       ?{entry_type:'edit_charge',charge_id:chargeEditId,charge_type:chargeForm.charge_type,amount:Number(chargeForm.amount),date:chargeForm.date,emi_no:chargeForm.emi_no===''?null:Number(chargeForm.emi_no),remarks:chargeForm.remarks}
       :{entry_type:'charge',loan_application_id:preview.loan.id,charge_type:chargeForm.charge_type,amount:chargeForm.amount===''?undefined:Number(chargeForm.amount),date:chargeForm.date,emi_no:chargeForm.emi_no===''?undefined:Number(chargeForm.emi_no),remarks:chargeForm.remarks};
     const d=await request('loan-ledger',{method:'POST',body});
     setChargeForm(blankCharge()); setChargeEditId(null); setChargeOpen(false); await reloadLedger(); setMessage(d.message||'Charge added to loan ledger.');
   } catch(e){setError(e.message)} finally{setChargeSaving(false)}
 }
 function openEditCharge(c){
   setChargeEditId(c.id); setError(''); setMessage('');
   setChargeForm({charge_type:c.charge_type||'other',amount:String(c.amount??''),date:String(c.charge_date||'').slice(0,10),emi_no:c.emi_no==null?'':String(c.emi_no),remarks:c.remarks||''});
   setChargeOpen(true);
 }
 async function waiveCharge(c){
   const reason=window.prompt(`${c.charge_name||'Charge'} ₹${c.amount} - enter the reason for waiving:`); if(reason==null) return;
   setError(''); setMessage('');
   try{ const d=await request('loan-ledger',{method:'POST',body:{entry_type:'waive_charge',charge_id:c.id,reason}}); await reloadLedger(); setMessage(d.message||'Charge waived.'); }catch(e){setError(e.message)}
 }
 async function restoreCharge(c){
   if(!window.confirm(`Make ${c.charge_name||'Charge'} ₹${c.amount} active again?`)) return;
   setError(''); setMessage('');
   try{ const d=await request('loan-ledger',{method:'POST',body:{entry_type:'restore_charge',charge_id:c.id}}); await reloadLedger(); setMessage(d.message||'Charge restored.'); }catch(e){setError(e.message)}
 }
 async function save(e){e.preventDefault();setSaving(true);setError('');try{await request('loan-cases',{method:'POST',body:editing});setMessage('Loan case updated.');setEditing(null);await load()}catch(e){setError(e.message)}finally{setSaving(false)}}

 const dt=(v)=>v?String(v).slice(0,10):'—';
 const [docsLoan,setDocsLoan]=useState(null);
 const EDIT_FIELDS=['vehicle_no','chassis_no','engine_no','ledger_no','file_no','file_record_no','hypothecation','do_no','branch','security_type','loan_product','case_type','priority','loan_amount_requested','vehicle_price','down_payment','tenure_months','interest_rate','interest_amount','principal_amount','emi_amount','emi_no','case_received_date','fi_send_date','fi_received_date','fi_status','fi_executive_name','sanction_date','approved_by','approval_valid_until','file_received_date','file_check_date','vehicle_registration_date','disbursement_date','disbursed_amount','loan_remarks'];
 const toEdit=(l)=>{const o={...l,customer_phone:l.customer_profiles?.phone??l.customer_phone??l.customer?.phone??'',customer_pan:l.customer_profiles?.pan??l.customer?.pan??'',loan_application_id:l.id,case_status:l.case_status||'active',loan_status:l.application_status||'sanctioned',cheques_qty:l.cheques_qty||0};EDIT_FIELDS.forEach(k=>{o[k]=l[k]??''});['case_received_date','fi_send_date','fi_received_date','sanction_date','approval_valid_until','file_received_date','file_check_date','vehicle_registration_date','disbursement_date'].forEach(k=>{o[k]=String(o[k]||'').slice(0,10)});return o};
 const editRow=(l)=>setEditing(toEdit(l));
 const [hpList,setHpList]=useState([]);
 useEffect(()=>{listHPOptions().then(d=>setHpList((d.items||[]).filter(h=>h.is_active!==false))).catch(()=>{})},[]);
 const columns=[
  {key:'loan',label:'Loan',locked:true,render:l=><button type="button" onClick={()=>openPreview(l)} style={{background:'none',border:0,padding:0,cursor:'pointer',textAlign:'left'}}><strong style={{color:'var(--maroon)',textDecoration:'underline'}}>{l.loan_account_no}</strong><div className="muted">{l.application_no}</div>{l.source==='salaryking'&&<span className="role-pill" style={{fontSize:10,padding:'2px 8px',background:'#0a5a47',color:'#fff'}}>SALARY KING</span>}</button>},
  {key:'customer',label:'Customer',render:l=><>{l.customer_profiles?.full_name||'—'}<div className="muted">{l.customer_profiles?.phone||''}</div></>},
  {key:'dealer',label:'Dealer',defaultHidden:true,render:l=>l.vehicle_repossessions?.[0]?.dealer_master?.dealer_name||'—'},
  {key:'vehicle',label:'Vehicle',render:l=><>{l.vehicle_model_master?.model_name||'—'}<div className="muted">{l.vehicle_no||l.chassis_no||''}</div></>},
  {key:'chassis_no',label:'Chassis No.',defaultHidden:true},
  {key:'ledger',label:'Ledger',render:l=>l.ledger_no||'—'},
  {key:'file',label:'File',render:l=><>{l.file_no||'—'}<div className="muted">{l.file_record_no||''}</div></>},
  {key:'cheques_qty',label:'Cheques',defaultHidden:true},
  {key:'hypothecation',label:'Hypothecation',defaultHidden:true},
  {key:'do_no',label:'D.O No.',defaultHidden:true},
  {key:'loan_amount_requested',label:'Loan Amount',defaultHidden:true,render:l=>money(l.loan_amount_requested)},
  {key:'principal_amount',label:'Sanctioned Amt',defaultHidden:true,render:l=>money(l.principal_amount)},
  {key:'interest_rate',label:'Rate %',defaultHidden:true},
  {key:'interest_amount',label:'Total Interest',defaultHidden:true,render:l=>money(l.interest_amount)},
  {key:'emi_amount',label:'EMI',defaultHidden:true,render:l=>money(l.emi_amount)},
  {key:'emi_no',label:'EMI No.',defaultHidden:true},
  {key:'tenure_months',label:'Tenure',defaultHidden:true},
  {key:'application_status',label:'Loan Stage',defaultHidden:true,render:l=>String(l.application_status||'—').replaceAll('_',' ')},
  {key:'case_received_date',label:'Case Received',defaultHidden:true,render:l=>dt(l.case_received_date)},
  {key:'fi_send_date',label:'FI Send',defaultHidden:true,render:l=>dt(l.fi_send_date)},
  {key:'fi_received_date',label:'FI Received',defaultHidden:true,render:l=>dt(l.fi_received_date)},
  {key:'fi_status',label:'FI Status',defaultHidden:true},
  {key:'fi_executive_name',label:'FI Executive',defaultHidden:true},
  {key:'sanction_date',label:'Sanction Date',defaultHidden:true,render:l=>dt(l.sanction_date)},
  {key:'approved_by',label:'Approved By',defaultHidden:true},
  {key:'approved_at',label:'Approved At',defaultHidden:true,render:l=>dt(l.approved_at)},
  {key:'approval_valid_until',label:'Approval Valid Till',defaultHidden:true,render:l=>dt(l.approval_valid_until)},
  {key:'file_received_date',label:'File Received',defaultHidden:true,render:l=>dt(l.file_received_date)},
  {key:'file_check_date',label:'File Check',defaultHidden:true,render:l=>dt(l.file_check_date)},
  {key:'vehicle_registration_date',label:'Vehicle Reg. Date',defaultHidden:true,render:l=>dt(l.vehicle_registration_date)},
  {key:'disbursement_date',label:'Disbursed On',defaultHidden:true,render:l=>dt(l.disbursement_date)},
  {key:'disbursed_amount',label:'Disbursed Amt',defaultHidden:true,render:l=>money(l.disbursed_amount)},
  {key:'case_status',label:'Loan Status',render:l=><span className="role-pill admin">{caseStatusLabel(l.case_status)}</span>},
  {key:'repo',label:'Repo',render:l=>{const r=l.vehicle_repossessions?.[0];return r?<><span className="role-pill admin">{REPO_STATUS[r.resale_status]||'Hold'}</span><div className="muted">{dt(r.repo_date)}{r.repo_by?` · ${r.repo_by}`:''}</div></>:<span className="muted">—</span>}},
  {key:'repo_date',label:'Repo Date',defaultHidden:true,render:l=>dt(l.vehicle_repossessions?.[0]?.repo_date)},
  {key:'repo_by',label:'Repo By',defaultHidden:true,render:l=>l.vehicle_repossessions?.[0]?.repo_by||'—'},
  {key:'actions',label:'Action',locked:true,render:l=><div style={{display:'flex',gap:6,flexWrap:'wrap'}}><button className="admin-btn small" onClick={()=>openPreview(l)}>View / Print</button><button className="admin-btn small secondary" onClick={()=>editRow(l)}>Edit</button><button className="admin-btn small secondary" onClick={()=>setDocsLoan(l)}>Documents</button></div>},
 ];
 return <div className="admin-page">
   <div className="admin-page-head"><div><div className="admin-eyebrow">LOAN CASE MANAGEMENT</div><h1>Loan Cases</h1><p>Click a Loan No. to see the complete details in the side panel and print them.</p></div><div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}><input className="admin-search" value={list.q} onChange={e=>list.setQ(e.target.value)} placeholder="🔎 Search loan / customer / mobile / vehicle / ledger" style={{width:340,maxWidth:'100%'}}/><button className="admin-btn secondary" onClick={load}>↻ Refresh</button><Link className="admin-btn" to="/app/admin/create-loan">＋ Create Loan</Link><button className="admin-btn secondary" onClick={downloadTemplate}>⬇ Excel Template</button><label className="admin-btn" style={{cursor:importing?'wait':'pointer',opacity:importing?.65:1}}>{importing?'Importing…':'⬆ Import Loan Cases'}<input type="file" accept=".xlsx,.xls,.csv" onChange={importFile} disabled={importing} style={{display:'none'}}/></label></div></div>
   {tabSlot&&createPortal(<nav className="admin-subnav" aria-label="Loan status">{statusTabs.map(([v,t,n])=><a key={v||'all'} href="#loan-status" className={statusFilter===v?'active':''} aria-current={statusFilter===v?'page':undefined} onClick={e=>{e.preventDefault();setStatusFilter(v)}}>{t}<span style={{marginLeft:6,opacity:.8,fontWeight:700}}>{n}</span></a>)}</nav>,tabSlot)}
   {(error||list.error)&&<div className="admin-alert error">⚠ {error||list.error}</div>}{message&&<div className="admin-alert success">✓ {message}</div>}
   {importResult&&<div className="admin-alert success">✓ Import complete: {importResult.created} created, {importResult.updated} updated, {importResult.failed} failed. {importResult.failed>0&&<details style={{marginTop:8}}><summary>View failed rows</summary><div style={{marginTop:8,maxHeight:180,overflow:'auto'}}>{importResult.results.filter(r=>r.status==='error').map(r=><div key={r.row}>Row {r.row} — {r.loan_account_no||'—'}: {r.error}</div>)}</div></details>}</div>}
   <PersonSearch onCase={no=>{setStatusFilter('');list.setQ(no||'');if(no)openByNo(no)}}/>
  <section className="admin-card staff-list-card"><DataTable storageKey="chfpl:cols:loan-cases" columns={columns.map(c=>SORT_KEYS[c.key]?{...c,sortKey:SORT_KEYS[c.key]}:c)} sort={sort} onSort={onSort} rows={loans} loading={loading} page={list.page} totalPages={list.totalPages} total={list.total} limit={list.limit} setPage={list.setPage} setLimit={list.setLimit} emptyText="No created loan accounts yet."/>
   </section>
   {docsLoan&&<div className="admin-modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&setDocsLoan(null)}><section className="admin-modal large">
     <div className="admin-modal-head"><div><h2>{docsLoan.loan_account_no}</h2><div className="muted">{docsLoan.customer_profiles?.full_name||''}</div></div><button type="button" className="admin-btn secondary" onClick={()=>setDocsLoan(null)}>✕ Close</button></div>
     <LoanDocsPanel loanId={docsLoan.id} loadProfile={getLoanProfile} uploadDoc={uploadLoanProfileDocument} parties={['vehicle']}/>
   </section></div>}
   {editing&&<div className="admin-modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&setEditing(null)}><section className="admin-modal loan-edit-modal">
    <div className="loan-edit-hero"><div className="admin-modal-head"><div><div className="admin-eyebrow">LOAN CASE · EDIT</div><h2>{editing.loan_account_no||editing.application_no||'Loan Case'}</h2><div className="muted">{editing.customer_profiles?.full_name||editing.customer_name||'Applicant'} {editing.customer_profiles?.phone||editing.customer_phone?` · ${editing.customer_profiles?.phone||editing.customer_phone}`:''}</div><div className="loan-edit-id">✎ Edit existing loan record</div></div><button type="button" className="admin-btn secondary" aria-label="Close" onClick={()=>setEditing(null)}>✕</button></div></div>
    <form className="loan-edit-body" onSubmit={save}>
      {(()=>{
        const E=editing, up=(k,fmt)=>e=>setEditing({...E,[k]:fmt?fmt(e.target.value):e.target.value});
        const txt=(label,k,props={})=><div><label>{label}</label><input value={E[k]??''} onChange={up(k,props.upper?v=>v.toUpperCase():null)} placeholder={props.ph||label}/></div>;
        const num=(label,k)=><div><label>{label}</label><input type="number" min="0" step="any" value={E[k]??''} onChange={up(k)}/></div>;
        const dat=(label,k)=><div><label>{label}</label><input type="date" value={E[k]??''} onChange={up(k)}/></div>;
        const sel=(label,k,opts)=><div><label>{label}</label><select value={E[k]??''} onChange={up(k)}><option value="">Select…</option>{opts.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></div>;
        const sec=(icon,title,children,note)=><div className="loan-edit-section"><div className="loan-edit-section-title"><span className="section-icon">{icon}</span> {title}</div>{note&&<div className="muted" style={{marginBottom:10,fontSize:12}}>{note}</div>}<div className="form-grid cols-4">{children}</div></div>;
        const hpNames=hpList.map(h=>h.hp_name);
        return <>
          {sec('👤','Customer Login Details',<>
            <div><label>Mobile No.</label><input type="tel" inputMode="numeric" maxLength={10} value={E.customer_phone??''} onChange={e=>setEditing({...E,customer_phone:e.target.value.replace(/\D/g,'').slice(0,10)})} placeholder="10-digit mobile"/></div>
            {txt('PAN No.','customer_pan',{upper:true,ph:'ABCDE1234F'})}
          </>,'Mobile No. is required for customer login, along with a correctly filled PAN or Vehicle No. (either one).')}
          {sec('🚗','Vehicle & File Details',<>
            {txt('Vehicle No.','vehicle_no',{upper:true,ph:'e.g. DL10ER1697'})}
            {txt('Chassis No.','chassis_no',{upper:true})}
            {txt('Engine No.','engine_no',{upper:true})}
            {txt('Ledger / Physical Register No.','ledger_no',{upper:true})}
            {txt('File No.','file_no')}
            {txt('File Record No.','file_record_no')}
            <div><label>Cheques Qty</label><input type="number" min="0" value={E.cheques_qty} onChange={up('cheques_qty')}/></div>
            {dat('Vehicle Registration Date','vehicle_registration_date')}
          </>)}
          {sec('🏷️','Loan Classification',<>
            <div><label>HP / Financer</label><select value={E.hypothecation??''} onChange={up('hypothecation')}><option value="">Select HP…</option>{E.hypothecation&&!hpNames.includes(E.hypothecation)&&<option value={E.hypothecation}>{E.hypothecation}</option>}{hpNames.map(n=><option key={n} value={n}>{n}</option>)}</select></div>
            {txt('D.O No.','do_no')}
            {txt('Branch (State)','branch')}
            {sel('Loan Type','security_type',[['secure','Secure'],['unsecure','Unsecure']])}
            {sel('Type of Loan','loan_product',['Rickshaw','Loader','3 Wheeler','Personal','Property'].map(v=>[v,v]))}
            {sel('Case Type','case_type',[['new','New'],['old','Old']])}
            {sel('Priority','priority',[['normal','Normal'],['high','High']])}
          </>)}
          {sec('💰','Loan Terms',<>
            {num('Vehicle Price','vehicle_price')}
            {num('Down Payment','down_payment')}
            {num('Loan Amount','loan_amount_requested')}
            {num('Principal (Sanctioned)','principal_amount')}
            {num('Tenure (Months)','tenure_months')}
            {num('Interest % (yearly)','interest_rate')}
            {num('Total Interest','interest_amount')}
            {num('EMI Amount','emi_amount')}
            {num('EMI No. (count)','emi_no')}
          </>,'For loans whose EMI schedule has already been created, amount / tenure / interest / EMI cannot be changed here (a message will appear on save). Everything else can be edited.')}
          {sec('📅','Case, FI & Approval Dates',<>
            {dat('Case Received','case_received_date')}
            {dat('FI Send Date','fi_send_date')}
            {dat('FI Received Date','fi_received_date')}
            {txt('FI Status','fi_status')}
            {txt('FI Executive','fi_executive_name')}
            {dat('Sanction Date','sanction_date')}
            {txt('Approved By','approved_by')}
            {dat('Approval Valid Till','approval_valid_until')}
            {dat('File Received','file_received_date')}
            {dat('File Check','file_check_date')}
          </>)}
          <div className="loan-edit-section"><div className="loan-edit-section-title"><span className="section-icon">📌</span> Loan & Case Status</div><div className="form-grid cols-4">
            <div><label>Loan Stage</label><select value={E.loan_status} onChange={up('loan_status')}><option value="sanctioned">Sanctioned</option><option value="disbursed">Disbursed</option></select></div>
            <div><label>Loan Status</label><select value={E.case_status} onChange={up('case_status')}>{CASE_STATUS.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></div>
            <div><label>CIBIL</label><select value={E.cibil_report?'yes':'no'} onChange={e=>setEditing({...E,cibil_report:e.target.value==='yes'})}><option value="yes">Yes</option><option value="no">No</option></select></div>
            {dat('Disbursement Date','disbursement_date')}
            {num('Disbursed Amount','disbursed_amount')}
            <div className="full" style={{gridColumn:'1/-1'}}><label>Remarks</label><input value={E.loan_remarks??''} onChange={up('loan_remarks')} placeholder="Remarks"/></div>
          </div></div>
          <div className="loan-edit-section loan-edit-readonly"><div className="loan-edit-section-title"><span className="section-icon">👤</span> Applicant Summary</div><div className="detail-grid">
            <div><small>Application</small><strong>{E.application_no||'—'}</strong></div><div><small>Loan Account</small><strong>{E.loan_account_no||'—'}</strong></div>
            <div><small>Customer</small><strong>{E.customer_profiles?.full_name||E.customer_name||'—'}</strong></div><div><small>Mobile</small><strong>{E.customer_profiles?.phone||E.customer_phone||'—'}</strong></div>
            <div><small>Address</small><strong>{[E.customer_profiles?.address,E.customer_profiles?.city,E.customer_profiles?.state,E.customer_profiles?.pincode].filter(Boolean).join(', ')||'—'}</strong></div>
            <div><small>Dealer</small><strong>{E.dealer_master?.dealer_name||E.vehicle_repossessions?.[0]?.dealer_master?.dealer_name||'—'}</strong></div>
            <div><small>Vehicle Model</small><strong>{E.vehicle_model_master?.model_name||'—'}</strong></div>
            {E.source==='salaryking'&&<div><small>Source</small><strong>Salary King</strong></div>}
          </div></div>
        </>;
      })()}
      <div className="loan-edit-footer"><button type="button" className="admin-btn secondary" onClick={()=>setEditing(null)}>Cancel</button><button className="admin-btn" disabled={saving}>{saving?'Saving…':'✓ Save Changes'}</button></div>
    </form>
   </section></div>}
   {preview&&<div style={{position:'fixed',inset:0,zIndex:120,background:'rgba(0,0,0,.35)'}} onMouseDown={e=>{if(e.target===e.currentTarget)setPreview(null)}}>
     <aside style={{position:'absolute',right:0,top:0,height:'100%',width:'min(520px,96vw)',background:'var(--surface)',boxShadow:'-8px 0 30px rgba(0,0,0,.18)',overflowY:'auto',padding:24}}>
       <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:15,borderBottom:'1px solid var(--line)',paddingBottom:16}}><div><div className="admin-eyebrow">LOAN DETAIL</div><h2 style={{margin:'5px 0 0',fontSize:24}}>{preview.loan.loan_account_no||'Loan'}</h2><div className="muted">{preview.loan.customer_profiles?.full_name||preview.loan.customer_name||'—'}</div></div><button className="admin-btn secondary" onClick={()=>setPreview(null)}>✕ Close</button></div>
       <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12,marginTop:20}}>{loanDetailFields(preview.loan).map(([k,v])=><div key={k} style={{border:'1px solid var(--line)',borderRadius:10,padding:12}}><div style={{fontSize:11,color:'var(--ink-soft)',textTransform:'uppercase'}}>{k}</div><strong style={{display:'block',marginTop:5}}>{v||'—'}</strong></div>)}</div>
       <div style={{marginTop:20,padding:14,borderRadius:10,background:'var(--orange-light)',border:'1px solid var(--line)'}}><strong>Receipts</strong><div style={{marginTop:5}}>{previewLoading?'Loading receipts…':`${preview.receipts.length} receipt${preview.receipts.length===1?'':'s'} · ${money(preview.receipts.reduce((n,r)=>n+Number(r.amount||0),0))} received`}</div></div>
       <div style={{marginTop:12,padding:14,borderRadius:10,background:'var(--bg)',border:'1px solid var(--line)'}}>
         <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:10}}><div><strong>Incidental Charges & Expenses</strong><div className="muted" style={{marginTop:4}}>{ledgerExtras.charges.length} charge(s) · {ledgerExtras.expenses.length} expense(s)</div></div><button className="admin-btn small secondary" onClick={()=>{setChargeEditId(null);setChargeForm(blankCharge());setChargeOpen(true)}}>+ Add Charge</button></div>
         {ledgerExtras.summary&&ledgerExtras.charges.length>0&&<div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:8,marginTop:10}}>{[['Charges',ledgerExtras.summary.total],['Paid',ledgerExtras.summary.paid],['Due',ledgerExtras.summary.due]].map(([k,v])=><div key={k} style={{border:'1px solid var(--line)',borderRadius:8,padding:8}}><div style={{fontSize:11,color:'var(--ink-soft)',textTransform:'uppercase'}}>{k}</div><strong style={{color:k==='Due'&&v>0?'#b42318':undefined}}>{money(v)}</strong></div>)}</div>}
         {(ledgerExtras.charges.length||ledgerExtras.expenses.length)?<div style={{marginTop:10}}>
           {ledgerExtras.charges.map(c=><div key={c.id} style={{display:'flex',justifyContent:'space-between',gap:8,alignItems:'center',padding:'7px 0',borderTop:'1px solid var(--line)',opacity:c.status==='waived'?.6:1}}>
             <span style={{textDecoration:c.status==='waived'?'line-through':'none'}}>{c.charge_name||'Charge'}{c.emi_no?` · EMI ${c.emi_no}`:''} <small className="muted">{c.charge_date}</small>{c.remarks&&<small style={{display:'block'}} className="muted">{c.remarks}</small>}{c.status==='waived'&&<small style={{display:'block'}} className="muted">Waived{c.waive_reason?`: ${c.waive_reason}`:''}</small>}</span>
             <span style={{display:'flex',gap:8,alignItems:'center'}}><b>{money(c.amount)}</b>{c.status==='waived'?<button type="button" className="admin-btn small secondary" onClick={()=>restoreCharge(c)}>Restore</button>:<><button type="button" className="admin-btn small secondary" onClick={()=>openEditCharge(c)}>Edit</button><button type="button" className="admin-btn small secondary" onClick={()=>waiveCharge(c)}>Waive</button></>}</span></div>)}
           {ledgerExtras.expenses.map(x=><div key={x.id} style={{display:'flex',justifyContent:'space-between',padding:'7px 0',borderTop:'1px solid var(--line)'}}><span>Expense · {x.expense_master?.expense_name||'Expense'} <small className="muted">{x.expense_date}</small></span><b>{money(x.amount)}</b></div>)}
         </div>:<div className="muted" style={{marginTop:10}}>No charges or expenses added yet.</div>}
       </div>
       <div style={{display:'flex',gap:10,marginTop:22}}><button className="admin-btn" disabled={previewLoading} onClick={()=>printLoanDetail(preview.loan,preview.receipts,ledgerExtras)}>🖨 Print Loan Detail / PDF</button><button className="admin-btn secondary" onClick={()=>setEditing(toEdit(preview.loan))}>Edit Case</button></div>
     </aside>
   </div>}
   {chargeOpen&&<div className="admin-modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&!chargeSaving&&setChargeOpen(false)}><form className="admin-modal" onSubmit={addCharge}><div className="admin-modal-head"><div><div className="admin-eyebrow">LOAN LEDGER</div><h2>{chargeEditId?'Edit Charge':'Add Charge'}</h2><span>{preview?.loan?.loan_account_no||preview?.loan?.application_no||'Loan'}</span></div><button type="button" className="admin-btn secondary" onClick={()=>setChargeOpen(false)}>✕</button></div><div className="form-grid charge-form">
     <div><label>Charge Type</label><select value={chargeForm.charge_type} onChange={e=>setChargeForm({...chargeForm,charge_type:e.target.value})}>{CHARGE_TYPES.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></div>
     <div><label>Charge Date</label><input type="date" value={chargeForm.date} onChange={e=>setChargeForm({...chargeForm,date:e.target.value})} required/></div>
     <div><label>Amount (₹)</label><input type="number" min="0.01" step="0.01" value={chargeForm.amount} onChange={e=>setChargeForm({...chargeForm,amount:e.target.value})} required={chargeForm.charge_type!=='bounce'||!!chargeEditId} placeholder={chargeForm.charge_type==='bounce'&&ledgerExtras.bounce_charge_flat?`Default ₹${ledgerExtras.bounce_charge_flat}`:''}/>{chargeForm.charge_type==='bounce'&&<small className="muted">If left empty, the flat bounce charge from Collection & Risk will apply{ledgerExtras.bounce_charge_flat?` (₹${ledgerExtras.bounce_charge_flat})`:''}.</small>}</div>
     <div><label>EMI No. (optional)</label><input type="number" min="1" step="1" value={chargeForm.emi_no} onChange={e=>setChargeForm({...chargeForm,emi_no:e.target.value})} placeholder="Konsi EMI ka charge"/></div>
     <div className="full"><label>Remarks / Narration</label><textarea rows="3" value={chargeForm.remarks} onChange={e=>setChargeForm({...chargeForm,remarks:e.target.value})} placeholder="e.g. NORMAL NOTICE"/></div></div><div className="admin-modal-actions"><button type="button" className="admin-btn secondary" onClick={()=>setChargeOpen(false)}>Cancel</button><button className="admin-btn" disabled={chargeSaving}>{chargeSaving?'Saving…':chargeEditId?'✓ Save Changes':'✓ Add Charge'}</button></div></form></div>}
 </div>
}
