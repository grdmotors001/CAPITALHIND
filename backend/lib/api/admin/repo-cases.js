// GET /api/admin/repo-cases — vehicle repossession register with search/filter.
import { getSupabase } from '../_lib/supabase.js';
import { requireAdminAuth, sendError } from '../_lib/auth.js';
import { resolveParkedDealer } from '../_lib/grd.js';
import { fetchGrdMasters, sendRepoVehicleWebhook } from '../_lib/grd.js';
import { parsePaging, cleanSearch, customerIdsMatching } from './_paging.js';

const norm = (v) => String(v || '').trim().toLowerCase();

export default async function handler(req,res){
  if(!['GET','POST'].includes(req.method)){
    res.setHeader('Allow','GET, POST');
    return sendError(res,405,'Method not allowed');
  }
  const session=requireAdminAuth(req,res); if(!session)return;
  try{
    const s=getSupabase();

    if(req.method==='POST'){
      const id=String(req.body?.id||'').trim();
      if(!id) return sendError(res,400,'Repo id is required.');

      const patch={};
      if(req.body && Object.prototype.hasOwnProperty.call(req.body,'resale_status')){
        const status=String(req.body.resale_status||'').trim().toUpperCase();
        const allowed=['SEIZED','AVAILABLE_FOR_SALE','ALLOCATED_TO_GRD','SOLD'];
        if(!allowed.includes(status)) return sendError(res,400,'Invalid resale status.');
        patch.resale_status=status;
      }

      if(req.body && Object.prototype.hasOwnProperty.call(req.body,'parked_dealer_id')){
        const raw=req.body.parked_dealer_id;
        const dealerInput=raw===null || raw==='' ? 'factory' : String(raw).trim();
        try{
          const dealer=await resolveParkedDealer(s,dealerInput);
          if(!dealer?.id) return sendError(res,404,'Dealer not found.');
          patch.parked_dealer_id=dealer.id;
        }catch(err){
          console.error('[admin/repo-cases dealer]',err.message||err);
          return sendError(res,404,err.message||'Dealer not found.');
        }
      }
      if(req.body && Object.prototype.hasOwnProperty.call(req.body,'seized_by_fe_id')){
        const feId=String(req.body.seized_by_fe_id||'').trim();
        if(!feId) return sendError(res,400,'Field Executive is required.');
        const {data:feRow}=await s.from('users').select('id,role').eq('id',feId).maybeSingle();
        if(!feRow || feRow.role!=='field_executive') return sendError(res,404,'Field Executive not found.');
        patch.seized_by_fe_id=feId;
      }
      if(req.body && Object.prototype.hasOwnProperty.call(req.body,'refinance_ledger_no')){
        const led=String(req.body.refinance_ledger_no||'').replace(/\s+/g,' ').trim().toUpperCase();
        if(led.length>40) return sendError(res,400,'Ledger no. too long.');
        patch.refinance_ledger_no=led||null;
      }
      if(!Object.keys(patch).length) return sendError(res,400,'No Repo changes supplied.');
      const touchesStockState=Object.prototype.hasOwnProperty.call(patch,'resale_status') || Object.prototype.hasOwnProperty.call(patch,'parked_dealer_id');

      const {data:errorCheck,error:preloadError}=await s.from('vehicle_repossessions')
        .select(`id,vehicle_no,model_name,colour,toolkit,battery_available,battery_no,repo_date,resale_status,parked_dealer_id,battery_master(battery_name),dealer_master(dealer_name,dealer_code,grd_dealer_id)`)
        .eq('id',id)
        .maybeSingle();
      if(preloadError || !errorCheck) return sendError(res,404,'Repo record not found.');
      const effectiveDealerId=Object.prototype.hasOwnProperty.call(patch,'parked_dealer_id') ? patch.parked_dealer_id : errorCheck.parked_dealer_id;
      const effectiveStatus=Object.prototype.hasOwnProperty.call(patch,'resale_status') ? patch.resale_status : errorCheck.resale_status;
      if(effectiveStatus==='AVAILABLE_FOR_SALE' && effectiveDealerId){
        const dealerCheck=await s.from('dealer_master').select('dealer_code').eq('id',effectiveDealerId).maybeSingle();
        if(String(dealerCheck.data?.dealer_code||'').trim().toUpperCase()==='GRD-FACTORY'){
          return sendError(res,409,Object.prototype.hasOwnProperty.call(patch,'parked_dealer_id')
            ? 'A vehicle that is Available for Sale cannot be parked at the GRD Factory. The Factory is only for HOLD vehicles; set the status to HOLD first.'
            : 'A vehicle parked at the Factory cannot be Available for Sale. Please select a showroom/dealer first.');
        }
      }

      const {data,error}=await s.from('vehicle_repossessions')
        .update(patch).eq('id',id)
        .select('id,resale_status,parked_dealer_id,seized_by_fe_id,refinance_ledger_no')
        .single();

      if(error){
        console.error('[admin/repo-cases POST]',error.message,error.code||'');
        if(error.code==='23503'){
          return sendError(res,409,'Dealer is not available in CHFPL dealer master. Please sync this dealer from GRD first.');
        }
        return sendError(res,500,'Could not update Repo record.');
      }
      // Keep GRD's resale/stock state in sync whenever the status or parked
      // dealer changes. The webhook is deliberately best-effort: CHFPL's
      // local Repo update remains authoritative, while the response exposes
      // the bridge result so the UI can report a sync problem.
      let webhook={ok:true};
      // These two were referenced below but never declared, so the webhook always threw a ReferenceError
      // (swallowed by the catch) and GRD never received Available for Sale / Hold updates.
      const finalDealerId=effectiveDealerId;
      const finalStatus=effectiveStatus;
      if(!touchesStockState) return res.status(200).json({success:true,repo:data,webhook:{ok:true,skipped:true}});
      try{
        const dealerRow=finalDealerId
          ? await s.from('dealer_master').select('dealer_name,dealer_code,grd_dealer_id').eq('id',finalDealerId).maybeSingle()
          : {data:null};
        const dealer=dealerRow.data;
        webhook=await sendRepoVehicleWebhook({
          id:errorCheck.id,
          vehicle_no:errorCheck.vehicle_no,
          model_name:errorCheck.model_name,
          colour:errorCheck.colour,
          toolkit:errorCheck.toolkit,
          battery_available:errorCheck.battery_available,
          battery_no:errorCheck.battery_no,
          battery_maker:errorCheck.battery_master?.battery_name,
          repo_date:errorCheck.repo_date,
          resale_status:finalStatus,
          dealer_code:dealer?.dealer_code || '',
          dealer_name:dealer?.dealer_name || 'GRD Factory',
          grd_dealer_id:dealer?.grd_dealer_id || null,
        });
      }catch(err){
        console.error('[admin/repo-cases webhook]',err.message||err);
        webhook={ok:false,error:err.message||'GRD Repo webhook failed'};
      }
      return res.status(200).json({success:true,repo:data,webhook});
    }

    // ?page=1&limit=25&q=text&status=ALL|SEIZED|AVAILABLE_FOR_SALE|SOLD  (no `page` => old behaviour, first 500)
    const pg=parsePaging(req.query,{defaultLimit:25,maxLimit:200});
    const q=cleanSearch(req.query?.q);
    const statusParam=String(req.query?.status||'ALL').toUpperCase();
    const statusSets={SEIZED:['SEIZED','ALLOCATED_TO_GRD'],AVAILABLE_FOR_SALE:['AVAILABLE_FOR_SALE'],SOLD:['SOLD']};

    let query=s.from('vehicle_repossessions').select(`
      id, loan_application_id, repo_date, repo_time, seized_by_fe_id, vehicle_no, resale_status,
      sheet_status, repo_fe_name, factory_slip_no, branch_name, refinance_ledger_no,
      model_name, colour, toolkit,
      sold_customer_name, sold_date, sold_amount, sold_loan_amount, sold_balance_amount, sold_ledger_no, sold_do_no,
      battery_available, battery_no, battery_master_id, rc_available, charger_available,
      parked_dealer_id, remarks, created_at,
      loan_applications(application_no,loan_account_no,application_status,case_status,dealer_id,ledger_no,customer_profiles(full_name,phone)),
      battery_master(battery_name), dealer_master(dealer_name,dealer_code,grd_dealer_id)
    `,{count:'exact'});

    if(statusSets[statusParam])query=query.in('resale_status',statusSets[statusParam]);

    if(q){
      const custIds=await customerIdsMatching(s,q);
      const [loanRes,dealerRes,feRes]=await Promise.all([
        s.from('loan_applications').select('id').or([`loan_account_no.ilike.%${q}%`,`application_no.ilike.%${q}%`,custIds.length?`customer_id.in.(${custIds.join(',')})`:null].filter(Boolean).join(',')).limit(500),
        s.from('dealer_master').select('id').ilike('dealer_name',`%${q}%`).limit(200),
        s.from('users').select('id').ilike('full_name',`%${q}%`).limit(200),
      ]);
      const parts=[`vehicle_no.ilike.%${q}%`,`factory_slip_no.ilike.%${q}%`,`repo_fe_name.ilike.%${q}%`,`branch_name.ilike.%${q}%`];
      const loanIds=(loanRes.data||[]).map(r=>r.id);if(loanIds.length)parts.push(`loan_application_id.in.(${loanIds.join(',')})`);
      const dIds=(dealerRes.data||[]).map(r=>r.id);if(dIds.length)parts.push(`parked_dealer_id.in.(${dIds.join(',')})`);
      const fIds=(feRes.data||[]).map(r=>r.id);if(fIds.length)parts.push(`seized_by_fe_id.in.(${fIds.join(',')})`);
      query=query.or(parts.join(','));
    }

    query=query.order('repo_date',{ascending:false}).order('repo_time',{ascending:false}).order('created_at',{ascending:false});
    query=pg.hasPage?query.range(pg.from,pg.to):query.limit(500);
    const {data,count,error}=await query;

    // tab badge counts (head-only), only for paginated calls
    let counts=null;
    if(pg.hasPage){
      const head=()=>s.from('vehicle_repossessions').select('id',{count:'exact',head:true});
      const [all,hold,avail,sold]=await Promise.all([head(),head().in('resale_status',statusSets.SEIZED),head().eq('resale_status','AVAILABLE_FOR_SALE'),head().eq('resale_status','SOLD')]);
      counts={ALL:all.count||0,SEIZED:hold.count||0,AVAILABLE_FOR_SALE:avail.count||0,SOLD:sold.count||0};
    }

    if(error){console.error('[admin/repo-cases]',error.message);return sendError(res,500,'Could not load Repo register.');}

    const feIds=[...new Set((data||[]).map(r=>r.seized_by_fe_id).filter(Boolean))];
    const dealerIds=[...new Set((data||[]).map(r=>r.loan_applications?.dealer_id).filter(Boolean).map(Number))];
    let loanDealerMap={};
    if(dealerIds.length){
      const {data:loanDealers}=await s.from('dealer_master').select('id,dealer_name,dealer_code').in('id',dealerIds);
      loanDealerMap=Object.fromEntries((loanDealers||[]).map(d=>[String(d.id),d]));
    }

    let feMap={};
    if(feIds.length){
      const {data:fe}=await s.from('users').select('id,full_name,phone').in('id',feIds);
      feMap=Object.fromEntries((fe||[]).map(u=>[u.id,u]));
    }

    const {data:feList}=await s.from('users').select('id,full_name,is_active').eq('role','field_executive').order('full_name',{ascending:true}).limit(2000);
    return res.status(200).json({
      success:true,
      field_executives:(feList||[]).map(u=>({id:u.id,full_name:u.full_name,is_active:u.is_active})),
      total:count??(data||[]).length,page:pg.hasPage?pg.page:1,limit:pg.hasPage?pg.limit:(data||[]).length,counts,
      repossessions:(data||[]).map(r=>({...r,resale_status:String(r.resale_status||'SEIZED').toUpperCase()==='ALLOCATED_TO_GRD'?'SEIZED':(r.resale_status||'SEIZED'),field_executive:feMap[r.seized_by_fe_id]||null,loan_applications:r.loan_applications?{...r.loan_applications,dealer_master:loanDealerMap[String(r.loan_applications.dealer_id)]||null,dealer_name:loanDealerMap[String(r.loan_applications.dealer_id)]?.dealer_name||null}:r.loan_applications}))
    });
  }catch(e){
    console.error('[admin/repo-cases] unhandled',e);
    return sendError(res,500,e.message||'Could not load Repo register.');
  }
}
