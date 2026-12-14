// GET/POST /api/admin/loan-cases — manage active/suit-filed/seized case status and loan-entry fields.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError } from '../_lib/auth.js';
import { parsePaging, cleanSearch, customerIdsMatching } from './_paging.js';
export default async function handler(req,res){
 const session=requireAdminAuth(req,res); if(!session)return; const s=getSupabase();
 try{
  if(req.method==='GET'){
   // ?page=1&limit=25&q=text&case_status=active
   // No `page` param => old behaviour (first 500 rows) so nothing else breaks.
   // ?counts=1 => { counts: { active: 120, theft: 3, ... }, total } (header tabs ke liye; sirf jin status me case hain unka count aata hai)
   if(req.query?.counts){
    const STATUSES=['active','hold','theft','recovery','suit_filed','closed','written_off','settled','termination','vehicle_seized','rejected'];
    const results=await Promise.all(STATUSES.map(async st=>{const {count,error}=await s.from('loan_applications').select('id',{count:'exact',head:true}).not('loan_account_no','is',null).eq('case_status',st);if(error)throw error;return [st,count||0];}));
    const counts=Object.fromEntries(results.filter(([,n])=>n>0));
    return res.status(200).json({success:true,counts,total:results.reduce((n,[,c])=>n+c,0)});
   }
   const pg=parsePaging(req.query,{defaultLimit:25,maxLimit:200});
   const q=cleanSearch(req.query?.q);
   const caseStatus=String(req.query?.case_status||'').trim();
   let query=s.from('loan_applications').select(`id,application_no,loan_account_no,application_status,case_status,cibil_report,vehicle_no,chassis_no,ledger_no,file_no,file_record_no,cheques_qty,approved_at,approval_valid_until,disbursement_date,disbursed_amount,
      hypothecation,do_no,case_received_date,fi_send_date,fi_received_date,fi_status,fi_executive_name,sanction_date,approved_by,file_received_date,file_check_date,
      interest_rate,interest_amount,principal_amount,emi_no,emi_amount,vehicle_registration_date,
      loan_amount_requested,tenure_months,created_at,customer_profiles(full_name,phone),dealer_master(dealer_name),vehicle_model_master(model_name),vehicle_repossessions(id,repo_date,repo_time,vehicle_no,battery_available,battery_no,rc_available,charger_available,remarks,seized_by_fe_id,battery_master(battery_name),dealer_master(dealer_name))`,{count:'exact'}).not('loan_account_no','is',null);
   if(caseStatus)query=query.eq('case_status',caseStatus);
   if(q){
    const ids=await customerIdsMatching(s,q);
    const parts=[`loan_account_no.ilike.%${q}%`,`application_no.ilike.%${q}%`,`vehicle_no.ilike.%${q}%`,`ledger_no.ilike.%${q}%`,`chassis_no.ilike.%${q}%`];
    if(ids.length)parts.push(`customer_id.in.(${ids.join(',')})`);
    query=query.or(parts.join(','));
   }
   query=query.order('created_at',{ascending:false});
   query=pg.hasPage?query.range(pg.from,pg.to):query.limit(500);
   const {data,count,error}=await query;
   if(error){console.error('[admin/loan-cases]',error.message);return sendError(res,500,'Could not load loan cases.');}
   return res.status(200).json({success:true,loans:data||[],total:count??(data||[]).length,page:pg.hasPage?pg.page:1,limit:pg.hasPage?pg.limit:(data||[]).length});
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
  const {data,error}=await s.from('loan_applications').update(update).eq('id',loan_application_id).not('loan_account_no','is',null).select('id,loan_account_no,case_status,ledger_no,vehicle_seized_at').single();
  if(error)return sendError(res,500,'Could not update loan case.');
  await s.from('application_status_history').insert({loan_application_id,from_status:null,to_status:case_status,changed_by:session.user_id,changed_by_type:'admin',remarks:`Loan case status updated to ${case_status}`});
  return res.status(200).json({success:true,loan:data,message:'Loan case updated.'});
 }catch(e){console.error('[admin/loan-cases]',e);return sendError(res,500,'Could not process loan case.');}
}
