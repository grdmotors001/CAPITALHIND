// GET/POST /api/admin/loan-cases — manage active/suit-filed/seized case status and loan-entry fields.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError } from '../_lib/auth.js';
import { parsePaging, cleanSearch, customerIdsMatching, dealerIdsMatching } from './_paging.js';
// Allowed columns for header sorting.
const SORTABLE=new Set(['loan_account_no','vehicle_no','chassis_no','ledger_no','file_no','cheques_qty','hypothecation','do_no','loan_amount_requested','principal_amount','interest_rate','interest_amount','emi_amount','emi_no','tenure_months','application_status','case_received_date','fi_send_date','fi_received_date','fi_status','fi_executive_name','sanction_date','approved_by','approved_at','approval_valid_until','file_received_date','file_check_date','vehicle_registration_date','disbursement_date','disbursed_amount','case_status']);
export default async function handler(req,res){
 const session=requireAdminAuth(req,res); if(!session)return; const s=getSupabase();
 try{
  if(req.method==='GET'){
   // ?page=1&limit=25&q=text&case_status=active
   // No `page` param => old behaviour (first 500 rows) so nothing else breaks.
   // ?counts=1 => { counts: { active: 120, theft: 3, ... }, total } (for the header tabs; only statuses that have cases are counted)
   if(req.query?.counts){
    const STATUSES=['active','hold','theft','recovery','suit_filed','closed','written_off','settled','termination','vehicle_seized','rejected'];
    const results=await Promise.all(STATUSES.map(async st=>{const {count,error}=await s.from('loan_applications').select('id',{count:'exact',head:true}).not('loan_account_no','is',null).eq('case_status',st);if(error)throw error;return [st,count||0];}));
    const counts=Object.fromEntries(results.filter(([,n])=>n>0));
    // Salary King loans (needs migration 0057; 0 until then). Used for the extra header tab.
    const sk=await s.from('loan_applications').select('id',{count:'exact',head:true}).not('loan_account_no','is',null).eq('source','salaryking');
    const rp=await s.from('loan_applications').select('id,vehicle_repossessions!inner(id)',{count:'exact',head:true}).not('loan_account_no','is',null);
    return res.status(200).json({success:true,counts,total:results.reduce((n,[,c])=>n+c,0),source_counts:{salaryking:sk.error?0:(sk.count||0)},repo_count:rp.error?0:(rp.count||0)});
   }
   const pg=parsePaging(req.query,{defaultLimit:25,maxLimit:200});
   const q=cleanSearch(req.query?.q);
   const caseStatus=String(req.query?.case_status||'').trim();
   const BASE_COLS=`id,application_no,loan_account_no,application_status,case_status,cibil_report,vehicle_no,chassis_no,ledger_no,file_no,file_record_no,cheques_qty,approved_at,approval_valid_until,disbursement_date,disbursed_amount,
      hypothecation,do_no,engine_no,loan_remarks,security_type,loan_product,case_type,priority,branch,vehicle_price,down_payment,case_received_date,fi_send_date,fi_received_date,fi_status,fi_executive_name,sanction_date,approved_by,file_received_date,file_check_date,
      interest_rate,interest_amount,principal_amount,emi_no,emi_amount,vehicle_registration_date,
      loan_amount_requested,tenure_months,created_at,customer_profiles(id,full_name,phone,pan,address,city,state,pincode),dealer_master(dealer_name),vehicle_model_master(model_name),vehicle_repossessions(id,repo_date,repo_time,resale_status,repo_fe_name,seized_by_fe_id,vehicle_no,battery_available,battery_no,rc_available,charger_available,remarks,seized_by_fe_id,battery_master(battery_name),dealer_master(dealer_name))`;
   const sourceRaw=String(req.query?.source||'').toLowerCase();
   const sourceFilter=['salaryking','grd','manual'].includes(sourceRaw)?sourceRaw:'';
   const ids=q?await customerIdsMatching(s,q):[];
   const dealerIds=q?await dealerIdsMatching(s,q):[];
   const repoOnly=String(req.query?.repo||'')==='1';
   const build=(cols)=>{
    if(repoOnly)cols=cols.replace('vehicle_repossessions(','vehicle_repossessions!inner(');
    let query=s.from('loan_applications').select(cols,{count:'exact'}).not('loan_account_no','is',null);
    if(caseStatus)query=query.eq('case_status',caseStatus);
    if(sourceFilter)query=query.eq('source',sourceFilter);
    if(q){
     const parts=[`loan_account_no.ilike.%${q}%`,`application_no.ilike.%${q}%`,`vehicle_no.ilike.%${q}%`,`ledger_no.ilike.%${q}%`,`chassis_no.ilike.%${q}%`];
     if(ids.length)parts.push(`customer_id.in.(${ids.join(',')})`);
     if(dealerIds.length)parts.push(`dealer_id.in.(${dealerIds.join(',')})`);
     query=query.or(parts.join(','));
    }
    const sort=String(req.query?.sort||'');
    const ascending=String(req.query?.dir||'')!=='desc';
    if(sort==='customer')query=query.order('customer_profiles(full_name)',{ascending,nullsFirst:false});
    else if(SORTABLE.has(sort))query=query.order(sort,{ascending,nullsFirst:false});
    query=query.order('created_at',{ascending:false}).order('id',{ascending:false});
    return pg.hasPage?query.range(pg.from,pg.to):query.limit(500);
   };
   // `source` needs migration 0057; until it is run, retry without it so Loan Cases keeps working.
   let {data,count,error}=await build(BASE_COLS+',source');
   if(error&&/column|does not exist|schema cache/i.test(error.message||''))({data,count,error}=await build(BASE_COLS));
   if(error){console.error('[admin/loan-cases]',error.message);return sendError(res,500,'Could not load loan cases.');}
   // loan_application_id is unique, so Supabase returns repo as an object (not an array). Make it an array for the UI.
   const list=(data||[]).map(l=>({...l,vehicle_repossessions:[l.vehicle_repossessions].flat().filter(Boolean)}));
   const feIds=[...new Set(list.map(l=>l.vehicle_repossessions[0]?.seized_by_fe_id).filter(Boolean))];
   if(feIds.length){
    const {data:users}=await s.from('users').select('id,full_name,role').in('id',feIds);
    const fe=new Map((users||[]).filter(u=>u.role==='field_executive').map(u=>[u.id,u.full_name]));
    // If no FE is linked (admin remained in the import), use the name from the sheet.
    list.forEach(l=>{const r=l.vehicle_repossessions[0];if(r)r.repo_by=fe.get(r.seized_by_fe_id)||r.repo_fe_name||null;});
   }
   return res.status(200).json({success:true,loans:list,total:count??list.length,page:pg.hasPage?pg.page:1,limit:pg.hasPage?pg.limit:(data||[]).length});
  }
  if(req.method!=='POST')return sendError(res,405,'Method not allowed');
  const {loan_application_id,case_status,loan_status,vehicle_no,chassis_no,ledger_no,file_no,file_record_no,cheques_qty,disbursement_date,disbursed_amount}=req.body||{};
  if(!loan_application_id||!case_status)return sendError(res,422,'Loan and case status are required.');
  if(!['active','hold','theft','recovery','suit_filed','closed','written_off','settled','termination','vehicle_seized','rejected'].includes(case_status))return sendError(res,422,'Invalid case status.');
  const update={case_status,vehicle_no:vehicle_no||null,chassis_no:chassis_no||null,ledger_no:ledger_no?String(ledger_no).trim().toUpperCase():null,file_no:file_no||null,file_record_no:file_record_no||null,cheques_qty:Math.max(0,Number(cheques_qty||0)),disbursement_date:disbursement_date||null,disbursed_amount:disbursed_amount!==''&&disbursed_amount!=null?Number(disbursed_amount):null};
  if (['sanctioned','disbursed'].includes(loan_status)) update.application_status = loan_status;
  if (loan_status === 'disbursed' && !update.disbursement_date) update.disbursement_date = new Date().toISOString().slice(0,10);
  if(case_status==='vehicle_seized')update.vehicle_seized_at=new Date().toISOString(); else update.vehicle_seized_at=null;
  if(typeof req.body.cibil_report==='boolean')update.cibil_report=req.body.cibil_report;
  if(ledger_no)update.physical_register_serial_no=String(ledger_no).trim().toUpperCase().replace(/^((DL|UP)-(NEW|OLD)-.+)\/\d+$/,'$1').replace(/^([A-Z]+\/\d+)-\d+$/,'$1');
  // ---- Extra loan details (only fields present in the body are updated) ----
  const b=req.body||{}, has=(k)=>Object.prototype.hasOwnProperty.call(b,k);
  const TEXT=['hypothecation','do_no','fi_status','fi_executive_name','approved_by','branch','engine_no','loan_remarks','loan_product'];
  const DATES=['case_received_date','fi_send_date','fi_received_date','sanction_date','approval_valid_until','file_received_date','file_check_date','vehicle_registration_date'];
  const NUMS=['loan_amount_requested','vehicle_price','down_payment','tenure_months','interest_rate','interest_amount','principal_amount','emi_amount','emi_no'];
  const ENUMS={security_type:['secure','unsecure'],case_type:['new','old'],priority:['normal','high']};
  for(const k of TEXT) if(has(k)){const v=String(b[k]??'').trim();update[k]=v?(k==='engine_no'?v.toUpperCase():v):null;}
  for(const k of DATES) if(has(k)){const v=String(b[k]??'').trim();if(v&&!/^\d{4}-\d{2}-\d{2}$/.test(v))return sendError(res,422,`Invalid date: ${k}`);update[k]=v||null;}
  for(const k of NUMS) if(has(k)){const raw=b[k];if(raw===''||raw==null){update[k]=null;continue;}const n=Number(raw);if(!Number.isFinite(n)||n<0)return sendError(res,422,`Invalid number: ${k}`);update[k]=n;}
  for(const [k,allowed] of Object.entries(ENUMS)) if(has(k)){const v=String(b[k]??'').trim();if(v&&!allowed.includes(v))return sendError(res,422,`Invalid ${k}`);update[k]=v||null;}
  // Loan terms cannot be changed here once the EMI schedule has been created (the schedule would no longer match).
  const TERM_KEYS=['loan_amount_requested','tenure_months','interest_rate','interest_amount','principal_amount','emi_amount','emi_no'];
  const touched=TERM_KEYS.filter(k=>k in update);
  if(touched.length){
   const {data:cur,error:ce}=await s.from('loan_applications').select(TERM_KEYS.join(',')).eq('id',loan_application_id).maybeSingle();
   if(ce||!cur)return sendError(res,500,'Could not load loan.');
   const changed=touched.filter(k=>Number(cur[k]??NaN)!==Number(update[k]??NaN)&&!(cur[k]==null&&update[k]==null));
   if(changed.length){
    const {count}=await s.from('emi_schedule').select('id',{count:'exact',head:true}).eq('loan_application_id',loan_application_id);
    if(count>0)return sendError(res,422,'The EMI schedule for this loan has already been created, so loan amount / tenure / interest / EMI cannot be changed here.');
   }
  }
  // ---- Customer mobile / PAN (customer_profiles) — these details are needed for login ----
  if(has('customer_phone')||has('customer_pan')){
   const cp={};
   if(has('customer_phone')&&String(b.customer_phone||'').trim()){const ph=String(b.customer_phone??'').replace(/\D/g,'').slice(-10);if(!/^[6-9]\d{9}$/.test(ph))return sendError(res,422,'Please enter a valid 10-digit mobile number.');cp.phone=ph;}
   if(has('customer_pan')){const pn=String(b.customer_pan??'').trim().toUpperCase();if(pn&&!/^[A-Z]{5}\d{4}[A-Z]$/.test(pn))return sendError(res,422,'Invalid PAN format (e.g. ABCDE1234F).');cp.pan=pn||null;}
   const {data:ln,error:le}=await s.from('loan_applications').select('customer_id').eq('id',loan_application_id).maybeSingle();
   if(le||!ln?.customer_id)return sendError(res,500,'Could not load customer.');
   const {error:ce2}=await s.from('customer_profiles').update(cp).eq('id',ln.customer_id);
   if(ce2){console.error('[admin/loan-cases] customer update',ce2.message);return sendError(res,500,'Could not update customer mobile / PAN.');}
  }
  const {data,error}=await s.from('loan_applications').update(update).eq('id',loan_application_id).not('loan_account_no','is',null).select('id,loan_account_no,case_status,ledger_no,vehicle_seized_at').single();
  if(error)return sendError(res,500,'Could not update loan case.');
  await s.from('application_status_history').insert({loan_application_id,from_status:null,to_status:case_status,changed_by:session.user_id,changed_by_type:'admin',remarks:`Loan case status updated to ${case_status}`});
  return res.status(200).json({success:true,loan:data,message:'Loan case updated.'});
 }catch(e){console.error('[admin/loan-cases]',e);return sendError(res,500,'Could not process loan case.');}
}
