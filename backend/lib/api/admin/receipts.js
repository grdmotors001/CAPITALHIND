// GET /api/admin/receipts — receipt register.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
export default async function handler(req,res){
  if(!methodGuard(req,res,'GET'))return; const session=requireAdminAuth(req,res); if(!session)return;
  try{
    const sb=getSupabase();
    const one=Number(req.query?.loan_application_id)||0;
    const cols='id, loan_application_id, receipt_no, receipt_date, amount, payment_mode, reference_no, remarks, created_at,';
    const loanCols='loan_applications(application_no,loan_account_no,vehicle_no,customer_profiles(full_name,phone))';
    const run=(sel)=>sb.from('loan_receipts').select(sel).match(one?{loan_application_id:one}:{}).order('receipt_date',{ascending:false}).order('created_at',{ascending:false}).limit(500);
    // Newest columns first; fall back if a migration has not been run yet.
    let data,error;
    const geo=' collection_source, collected_at, entered_by, collect_latitude, collect_longitude, collect_accuracy_m, collect_location_status,';
    for(const sel of [`${cols}${geo} applies_to, bank_account_id, bank_accounts(bank_name,account_last4), ${loanCols}`,`${cols} applies_to, bank_account_id, bank_accounts(bank_name,account_last4), ${loanCols}`,`${cols} bank_account_id, bank_accounts(bank_name,account_last4), ${loanCols}`,`${cols} ${loanCols}`]){
      ({data,error}=await run(sel)); if(!error)break;
    }
    if(error){console.error('[admin/receipts]',error.message);return sendError(res,500,'Could not load receipts.');}
    const ids=[...new Set((data||[]).map(r=>r.entered_by).filter(Boolean))];
    let names={};
    if(ids.length){const {data:us}=await sb.from('users').select('id, full_name').in('id',ids);names=Object.fromEntries((us||[]).map(u=>[u.id,u.full_name]));}
    return res.status(200).json({success:true,receipts:(data||[]).map(r=>({...r,collected_by:names[r.entered_by]||null}))});
  }catch(e){console.error('[admin/receipts] unhandled',e);return sendError(res,500,'Could not load receipts.');}
}
