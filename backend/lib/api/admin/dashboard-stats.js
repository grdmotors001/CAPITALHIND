// GET /api/admin/dashboard-stats — dashboard KPIs and monthly workflow/collection stats.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError, methodGuard } from '../_lib/auth.js';
export default async function handler(req,res){
  if(!methodGuard(req,res,'GET')) return; const session=requireAdminAuth(req,res); if(!session)return;
  try{
    const s=getSupabase();
    const {data:rows,error}=await s.from('loan_applications').select('id,application_status,created_at,submitted_at,approval_valid_until,approved_at,sanction_date,disbursement_date,case_status,vehicle_seized_at,loan_amount_requested,disbursed_amount');
    if(error)return sendError(res,500,'Could not load dashboard stats.');
    const list=rows||[]; const now=new Date();
    // ---- Today (IST) ----
    const istDay=(d)=>d?new Date(new Date(d).getTime()+330*60000).toISOString().slice(0,10):null;
    const today=istDay(now);
    const fetchAll=async(table,cols,apply)=>{const out=[];for(let from=0;;from+=1000){let q=s.from(table).select(cols).range(from,from+999);if(apply)q=apply(q);const {data,error:e}=await q;if(e)return null;out.push(...(data||[]));if(!data||data.length<1000)break;}return out;};
    const todayStats={
      date:today,
      new_loans:list.filter(r=>istDay(r.submitted_at||r.created_at)===today).length,
      approved:list.filter(r=>r.application_status!=='rejected'&&istDay(r.approved_at)===today).length,
      sanctioned:list.filter(r=>(r.sanction_date&&String(r.sanction_date).slice(0,10)===today)).length,
      collection:null,
      cash_at_field_executive:null,
    };
    const todayReceipts=await fetchAll('loan_receipts','amount',q=>q.eq('receipt_date',today));
    if(todayReceipts)todayStats.collection=todayReceipts.reduce((t,r)=>t+Number(r.amount||0),0);
    // Same definition as the cashier dashboard: FE receipts minus cash handed over to cashier.
    const {data:fes}=await s.from('users').select('id').eq('role','field_executive');
    const feIds=new Set((fes||[]).map(x=>x.id));
    const feReceipts=await fetchAll('loan_receipts','entered_by,amount');
    const handovers=await fetchAll('cash_handovers','fe_user_id,amount');
    if(feReceipts&&handovers){const held=new Map();feReceipts.forEach(r=>{if(feIds.has(r.entered_by))held.set(r.entered_by,(held.get(r.entered_by)||0)+Number(r.amount||0));});handovers.forEach(h=>{if(feIds.has(h.fe_user_id))held.set(h.fe_user_id,(held.get(h.fe_user_id)||0)-Number(h.amount||0));});todayStats.cash_at_field_executive=[...held.values()].reduce((t,v)=>t+Math.max(0,v),0);}
    const months=[]; for(let i=5;i>=0;i--){const d=new Date(now.getFullYear(),now.getMonth()-i,1); const y=d.getFullYear(),m=d.getMonth(); const label=d.toLocaleString('en-IN',{month:'short',year:'numeric'}); const inMonth=(date)=>{if(!date)return false;const x=new Date(date);return x.getFullYear()===y&&x.getMonth()===m;}; months.push({month:label,applied:list.filter(r=>inMonth(r.submitted_at||r.created_at)).length,approved:list.filter(r=>r.application_status==='approved'&&inMonth(r.approved_at)).length,rejected:list.filter(r=>r.application_status==='rejected'&&inMonth(r.created_at)).length,disbursement:list.filter(r=>r.application_status==='disbursed'&&inMonth(r.disbursement_date||r.created_at)).length,seized:list.filter(r=>r.vehicle_seized_at&&inMonth(r.vehicle_seized_at)).length});}
    return res.status(200).json({success:true,today:todayStats,months,active_cases:list.filter(r=>r.case_status==='active').length,vehicle_seized_total:list.filter(r=>r.case_status==='vehicle_seized').length,total_applications:list.length,approved_total:list.filter(r=>r.application_status==='approved').length,disbursed_total:list.filter(r=>r.application_status==='disbursed').length});
  }catch(e){console.error('[admin/dashboard-stats]',e);return sendError(res,500,'Could not load dashboard stats.');}
}
