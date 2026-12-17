// POST /api/dealer/grd-submit-loan
// Private bridge used by GRD Motors. Authenticates with X-GRD-BRIDGE-SECRET
// and creates the loan application directly in CHFPL's Supabase database.

import { getSupabase } from '../_lib/supabase.js';
import { sendError, methodGuard } from '../_lib/auth.js';
import { notifyGrdLoanStatus } from '../_lib/grd-loan-webhook.js';
import bcrypt from 'bcryptjs';
import { aadhaarColumns } from '../_lib/aadhaarCrypto.js';


function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function text(value) {
  const s = String(value ?? '').trim();
  return s || null;
}

function digits(value) {
  return String(value ?? '').replace(/\D/g, '');
}

async function findVehicleModel(supabase, vehicleLoan) {
  const grdModelId = Number(vehicleLoan.grd_model_id);
  const grdModelCode = text(vehicleLoan.grd_model_code);
  const modelName = text(vehicleLoan.grd_model_name);

  // GRD may submit the application before a vehicle model is selected.
  // CHFPL's loan_applications.vehicle_model_id is NOT NULL, so use one
  // explicit placeholder master row. The real model can be assigned later
  // without inventing a real vehicle/model identity.
  if (!Number.isFinite(grdModelId) || grdModelId <= 0 || !modelName) {
    const pendingModelName = 'MODEL_PENDING_GRD';
    const { data: pending, error: pendingErr } = await supabase
      .from('vehicle_model_master')
      .upsert({
        model_name: pendingModelName,
        vehicle_type: text(vehicleLoan.vehicle_type) || '3W',
        ex_showroom_price: 0,
        is_active: true
      }, { onConflict: 'model_name' })
      .select('id, model_name, grd_model_id, grd_model_code')
      .single();
    if (pendingErr) throw pendingErr;
    return pending;
  }

  // GRD is the source of truth. The immutable GRD Product ID is the
  // primary identity; CHFPL never selects a model by name alone.
  const { data: existing, error: lookupErr } = await supabase
    .from('vehicle_model_master')
    .select('id, model_name, grd_model_id, grd_model_code')
    .eq('grd_model_id', grdModelId)
    .maybeSingle();
  if (lookupErr) throw lookupErr;

  if (existing) {
    const { data: updated, error: updateErr } = await supabase
      .from('vehicle_model_master')
      .update({ grd_model_code: grdModelCode, model_name: modelName })
      .eq('id', existing.id)
      .select('id, model_name, grd_model_id, grd_model_code')
      .single();
    if (updateErr) throw updateErr;
    return updated;
  }

  // During migration, link an existing legacy row by the exact GRD model
  // code. We do not use name-only matching because names are not unique IDs.
  if (grdModelCode) {
    const { data: byCode, error: codeErr } = await supabase
      .from('vehicle_model_master')
      .select('id, model_name, grd_model_id, grd_model_code')
      .eq('grd_model_code', grdModelCode)
      .maybeSingle();
    if (codeErr) throw codeErr;

    if (byCode) {
      const { data: linked, error: linkErr } = await supabase
        .from('vehicle_model_master')
        .update({ grd_model_id: grdModelId, model_name: modelName })
        .eq('id', byCode.id)
        .select('id, model_name, grd_model_id, grd_model_code')
        .single();
      if (linkErr) throw linkErr;
      return linked;
    }
  }

  // New model: create the CHFPL mirror. The UNIQUE GRD model ID constraint
  // prevents duplicate mirrors on concurrent submissions.
  const { data: created, error: createErr } = await supabase
    .from('vehicle_model_master')
    .upsert({
      grd_model_id: grdModelId,
      grd_model_code: grdModelCode,
      model_name: modelName,
      vehicle_type: text(vehicleLoan.vehicle_type) || '3W',
      ex_showroom_price: num(vehicleLoan.vehicle_price)
    }, { onConflict: 'grd_model_id' })
    .select('id, model_name, grd_model_id, grd_model_code')
    .single();
  if (createErr) throw createErr;
  return created;
}

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'POST')) return;

  const expected = String(process.env.CHFPL_GRD_BRIDGE_SECRET || '');
  const supplied = String(req.headers['x-grd-bridge-secret'] || '');
  if (!expected || !supplied || supplied !== expected) {
    return sendError(res, 401, 'Invalid GRD bridge secret');
  }

  const body = req.body || {};
  const borrower = body.borrower || {};
  const guarantor = body.guarantor || {};
  const coBorrower = body.co_borrower || {};
  const vehicleLoan = body.vehicle_loan || {};
  const dealerInfo = body.dealer || {};

  if (!borrower.full_name || !borrower.phone) {
    return sendError(res, 422, 'Borrower name and phone are required');
  }

  if (!/^\d{12}$/.test(String(borrower.aadhaar || ''))) {
    return sendError(res, 422, '12-digit Aadhaar is required');
  }

  if (!dealerInfo.grd_dealer_id || (!dealerInfo.code && !dealerInfo.login_id)) {
    return sendError(res, 422, 'GRD dealer identification is required');
  }

  const supabase = getSupabase();

  try {
    // GRD is the source of truth for dealer identity. The immutable GRD
    // dealer ID is the primary identity used to mirror the dealer into CHFPL.
    const grdDealerId = Number(dealerInfo.grd_dealer_id);
    const dealerCode = text(dealerInfo.code) || text(dealerInfo.login_id);
    const dealerName = text(dealerInfo.name) || dealerCode || 'GRD Dealer';
    const dealerMobile = text(dealerInfo.mobile);
    const dealerLoginId = text(dealerInfo.login_id);

    if (!Number.isInteger(grdDealerId) || grdDealerId <= 0) {
      return sendError(res, 422, 'GRD dealer ID is required');
    }
    if (!dealerCode) {
      return sendError(res, 422, 'GRD dealer code/login ID is required');
    }

    let dealer = null;

    // First resolve by the immutable GRD ID.
    const { data: byGrdId, error: grdDealerLookupErr } = await supabase
      .from('dealer_master')
      .select('id, dealer_name, dealer_code, grd_dealer_id')
      .eq('grd_dealer_id', grdDealerId)
      .maybeSingle();
    if (grdDealerLookupErr) throw grdDealerLookupErr;
    dealer = byGrdId;

    // During migration, link an existing legacy row by the exact GRD dealer
    // code. Name/mobile are not used as identity keys.
    if (!dealer) {
      const { data: byCode, error: codeErr } = await supabase
        .from('dealer_master')
        .select('id, dealer_name, dealer_code, grd_dealer_id')
        .eq('dealer_code', dealerCode)
        .maybeSingle();
      if (codeErr) throw codeErr;
      dealer = byCode;
      if (dealer) {
        const { data: linked, error: linkErr } = await supabase
          .from('dealer_master')
          .update({ grd_dealer_id: grdDealerId, dealer_name: dealerName })
          .eq('id', dealer.id)
          .select('id, dealer_name, dealer_code, grd_dealer_id')
          .single();
        if (linkErr) throw linkErr;
        dealer = linked;
      }
    }

    // New GRD dealer: the database UNIQUE constraint on grd_dealer_id prevents
    // duplicate mirrors when concurrent submissions use the same dealer.
    if (!dealer) {
      const { data: createdDealer, error: dealerCreateErr } = await supabase
        .from('dealer_master')
        .upsert({
          grd_dealer_id: grdDealerId,
          dealer_code: dealerCode,
          dealer_name: dealerName
        }, { onConflict: 'grd_dealer_id' })
        .select('id, dealer_name, dealer_code, grd_dealer_id')
        .single();
      if (dealerCreateErr) throw dealerCreateErr;
      dealer = createdDealer;
    } else if (dealerName && dealer.dealer_name !== dealerName) {
      const { data: updatedDealer, error: dealerUpdateErr } = await supabase
        .from('dealer_master')
        .update({ dealer_name: dealerName })
        .eq('id', dealer.id)
        .select('id, dealer_name, dealer_code, grd_dealer_id')
        .single();
      if (dealerUpdateErr) throw dealerUpdateErr;
      dealer = updatedDealer;
    }

    // A bridge submission also bootstraps the matching CHFPL dealer user.
    // The user is created inactive only if no usable phone/login identity is
    // supplied; otherwise it is active and can own the submitted application.
    const dealerUserPhone = dealerMobile || dealerLoginId || dealerCode;
    if (!dealerUserPhone) {
      return sendError(res, 422, 'Dealer mobile/login identity is required');
    }

    const { data: existingDealerUser, error: dealerUserLookupErr } = await supabase
      .from('dealer_users')
      .select('id, dealer_id, full_name, phone, is_active')
      .eq('dealer_id', dealer.id)
      .maybeSingle();
    if (dealerUserLookupErr) throw dealerUserLookupErr;

    let dealerUser = existingDealerUser;
    if (!dealerUser) {
      const passwordHash = await bcrypt.hash(
        `GRD-BRIDGE-${dealerCode}-${process.env.CHFPL_GRD_BRIDGE_SECRET || 'bridge'}`,
        10
      );
      const { data: createdDealerUser, error: dealerUserCreateErr } = await supabase
        .from('dealer_users')
        .insert({
          dealer_id: dealer.id,
          full_name: dealerName,
          phone: dealerUserPhone,
          password_hash: passwordHash,
          role: 'dealer',
          is_active: true
        })
        .select('id, dealer_id, full_name, phone, is_active')
        .single();
      if (dealerUserCreateErr) throw dealerUserCreateErr;
      dealerUser = createdDealerUser;
    } else if (!dealerUser.is_active) {
      const { data: activatedDealerUser, error: activateErr } = await supabase
        .from('dealer_users')
        .update({ is_active: true, full_name: dealerName })
        .eq('id', dealerUser.id)
        .select('id, dealer_id, full_name, phone, is_active')
        .single();
      if (activateErr) throw activateErr;
      dealerUser = activatedDealerUser;
    }

    const vehicleModel = await findVehicleModel(supabase, vehicleLoan);

    const { data: customerRow, error: customerErr } = await supabase
      .from('customer_profiles')
      .insert({
        full_name: text(borrower.full_name),
        father_name: text(borrower.father_name),
        phone: text(borrower.phone),
        email: text(borrower.email),
        dob: borrower.dob || null,
        gender: text(borrower.gender),
        address: text(borrower.address) || 'Not provided',
        city: text(borrower.city),
        state: text(borrower.state),
        pincode: text(borrower.pincode) || '000000',
        pan: text(borrower.pan) || 'NOT-PROVIDED',
        ...aadhaarColumns(borrower.aadhaar),
        occupation: text(borrower.occupation),
        monthly_income: num(borrower.monthly_income) || null,
        created_by_dealer_id: dealer.id
      })
      .select('id')
      .single();
    if (customerErr) throw customerErr;

    const { data: applicationNo, error: applicationNoErr } = await supabase
      .rpc('next_chf_application_no');
    if (applicationNoErr) throw applicationNoErr;

    const { data: application, error: applicationErr } = await supabase
      .from('loan_applications')
      .insert({
        application_no: applicationNo,
        dealer_id: dealer.id,
        dealer_user_id: dealerUser.id,
        customer_id: customerRow.id,
        vehicle_model_id: vehicleModel?.id || null,
        vehicle_price: num(vehicleLoan.vehicle_price),
        down_payment: num(vehicleLoan.down_payment),
        loan_amount_requested: num(vehicleLoan.loan_amount_requested),
        tenure_months: Math.max(1, Math.round(num(vehicleLoan.tenure_months))),
        physical_register_serial_no: text(body.dealer_register_page_no),
        application_status: 'submitted',
        vehicle_condition: ['new','old'].includes(vehicleLoan.vehicle_condition) ? vehicleLoan.vehicle_condition : null,
        submitted_at: new Date().toISOString()
      })
      .select('id, application_no, application_status')
      .single();
    if (applicationErr) throw applicationErr;

    const guarantorName = text(guarantor.full_name);
    if (guarantorName) {
      const { error } = await supabase.from('guarantor_details').insert({
        loan_application_id: application.id,
        full_name: guarantorName,
        father_name: text(guarantor.father_name),
        relation_with_customer: text(guarantor.relation_with_customer),
        phone: text(guarantor.phone) || 'NOT-PROVIDED',
        address: text(guarantor.address),
        pan: text(guarantor.pan),
        ...aadhaarColumns(guarantor.aadhaar)
      });
      if (error) throw error;
    }

    const coName = text(coBorrower.full_name);
    if (coName) {
      const { error } = await supabase.from('co_borrower_details').insert({
        loan_application_id: application.id,
        full_name: coName,
        father_name: text(coBorrower.father_name),
        relation_with_customer: text(coBorrower.relation_with_customer),
        phone: text(coBorrower.phone),
        email: text(coBorrower.email),
        dob: coBorrower.dob || null,
        gender: text(coBorrower.gender),
        address: text(coBorrower.address),
        city: text(coBorrower.city),
        state: text(coBorrower.state),
        pincode: text(coBorrower.pincode),
        pan: text(coBorrower.pan),
        ...aadhaarColumns(coBorrower.aadhaar),
        occupation: text(coBorrower.occupation),
        monthly_income: num(coBorrower.monthly_income) || null
      });
      if (error) throw error;
    }

    const { error: historyErr } = await supabase
      .from('application_status_history')
      .insert({
        loan_application_id: application.id,
        from_status: 'draft',
        to_status: 'submitted',
        changed_by: dealerUser.id,
        changed_by_type: 'dealer_user',
        remarks: 'Submitted from GRD Motors dealer system'
      });
    if (historyErr) throw historyErr;

    // Notify GRD immediately after the CHFPL application exists. The
    // grd_submission_ref lets GRD link the event to the exact local row even
    // before the synchronous POST response is processed.
    await notifyGrdLoanStatus({
      chfplLoanId: application.id,
      status: application.application_status,
      grdSubmissionRef: body.grd_submission_ref,
    });

    return res.status(200).json({
      success: true,
      application_id: application.id,
      application_no: application.application_no,
      status: application.application_status,
      dealer_id: dealer.id,
      customer_id: customerRow.id,
      vehicle_model: vehicleModel?.model_name || null,
      grd_submission_ref: text(body.grd_submission_ref)
    });
  } catch (err) {
    console.error('[grd-submit-loan]', err);
    return sendError(res, 500, 'Could not create GRD loan application in CHFPL');
  }
}
