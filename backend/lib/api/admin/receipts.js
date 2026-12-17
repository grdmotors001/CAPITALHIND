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
    for(const sel of [`${cols} applies_to, bank_account_id, bank_accounts(bank_name,account_last4), ${loanCols}`,`${cols} bank_account_id, bank_accounts(bank_name,account_last4), ${loanCols}`,`${cols} ${loanCols}`]){
      ({data,error}=await run(sel)); if(!error)break;
    }
    if(error){console.error('[admin/receipts]',error.message);return sendError(res,500,'Could not load receipts.');}
    return res.status(200).json({success:true,receipts:data||[]});
  }catch(e){console.error('[admin/receipts] unhandled',e);return sendError(res,500,'Could not load receipts.');}
}
