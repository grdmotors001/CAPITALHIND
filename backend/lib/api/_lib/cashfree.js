// Cashfree PG helpers. Env (Vercel):
//   CASHFREE_APP_ID, CASHFREE_SECRET_KEY
//   CASHFREE_ENV=PROD  (anything else = sandbox)
//   APP_BASE_URL=https://login.chfpl.com   (used for return_url / notify_url)
import { getSupabase } from './supabase.js';

const API_VERSION = '2023-08-01';
export const isProd = () => String(process.env.CASHFREE_ENV || '').toUpperCase() === 'PROD';
const base = () => (isProd() ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg');

function headers() {
  const id = process.env.CASHFREE_APP_ID, secret = process.env.CASHFREE_SECRET_KEY;
  if (!id || !secret) throw new Error('CASHFREE_APP_ID / CASHFREE_SECRET_KEY env vars are not set');
  return { 'x-client-id': id, 'x-client-secret': secret, 'x-api-version': API_VERSION, 'Content-Type': 'application/json' };
}

export async function cfCreateOrder(body) {
  const r = await fetch(`${base()}/orders`, { method: 'POST', headers: headers(), body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || 'Cashfree order create failed');
  return j;
}

async function cfOrder(orderId) {
  const r = await fetch(`${base()}/orders/${encodeURIComponent(orderId)}`, { headers: headers() });
  return r.ok ? r.json().catch(() => ({})) : {};
}

async function cfPayments(orderId) {
  const r = await fetch(`${base()}/orders/${encodeURIComponent(orderId)}/payments`, { headers: headers() });
  const j = await r.json().catch(() => []);
  return r.ok && Array.isArray(j) ? j : [];
}

// Single source of truth: asks Cashfree for the real status (never trusts the browser or webhook body),
// then posts ONE receipt into loan_receipts. Safe to call many times (webhook + return page + retries).
export async function reconcileOrder(orderId) {
  const s = getSupabase();
  const { data: order } = await s.from('online_payment_orders').select('*').eq('order_id', orderId).maybeSingle();
  if (!order) return { found: false };
  if (order.status === 'PAID') return { found: true, status: 'PAID', order };

  const payments = await cfPayments(orderId);
  const ok = payments.find((p) => p.payment_status === 'SUCCESS');
  if (!ok) {
    const co = await cfOrder(orderId);
    const expired = co.order_status === 'EXPIRED' || co.order_status === 'TERMINATED';
    if (expired && order.status !== 'FAILED') await s.from('online_payment_orders').update({ status: 'FAILED' }).eq('order_id', orderId).eq('status', 'CREATED');
    return { found: true, status: expired ? 'FAILED' : 'PENDING', order };
  }

  // Amount must match what we asked for.
  if (Math.abs(Number(ok.payment_amount) - Number(order.amount)) > 0.01) {
    console.error('[cashfree] amount mismatch', orderId, ok.payment_amount, order.amount);
    return { found: true, status: 'PENDING', order };
  }

  // Claim the order (only one caller wins) -> then insert the receipt.
  const receiptNo = `ONL-${orderId}`;
  const { data: claimed } = await s.from('online_payment_orders')
    .update({ status: 'PAID', cf_payment_id: String(ok.cf_payment_id || ''), receipt_no: receiptNo, gateway_response: ok, paid_at: new Date().toISOString() })
    .eq('order_id', orderId).neq('status', 'PAID').select('id').maybeSingle();
  if (claimed) {
    // Link the receipt to the Cashfree settlement bank (if one is set up in Bank Book; ignored otherwise).
    const { data: settleBank } = await s.from('bank_accounts').select('id').eq('is_cashfree_settlement', true).eq('is_active', true).limit(1).maybeSingle();
    const { error } = await s.from('loan_receipts').insert({
      loan_application_id: order.loan_application_id, receipt_no: receiptNo,
      receipt_date: new Date().toISOString().slice(0, 10), amount: Number(order.amount),
      payment_mode: 'other', reference_no: String(ok.cf_payment_id || ''), remarks: 'Online payment (Cashfree)',
      ...(settleBank?.id ? { bank_account_id: settleBank.id } : {}),
    });
    if (error && !String(error.message).includes('duplicate')) {
      console.error('[cashfree] receipt insert failed', orderId, error.message);
      await s.from('online_payment_orders').update({ status: 'CREATED' }).eq('order_id', orderId); // retry on next call
      return { found: true, status: 'PENDING', order };
    }
  }
  const { data: fresh } = await s.from('online_payment_orders').select('*').eq('order_id', orderId).maybeSingle();
  return { found: true, status: 'PAID', order: fresh || order };
}

// ───────── eNACH (Cashfree Subscriptions) ─────────
// Needs "Subscriptions" enabled on the Cashfree merchant account.
// Optional env: CASHFREE_SUBS_API_VERSION (default 2026-01-01)
const subsHeaders = () => ({ ...headers(), 'x-api-version': process.env.CASHFREE_SUBS_API_VERSION || '2026-01-01' });

export async function cfCreateSubscription(body) {
  const r = await fetch(`${base()}/subscriptions`, { method: 'POST', headers: subsHeaders(), body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(j.message || 'Cashfree subscription create failed');
    err.cashfree = { http: r.status, code: j.code, type: j.type, message: j.message, env: isProd() ? 'PROD' : 'SANDBOX' };
    throw err;
  }
  return j;
}

async function cfGetSubscription(subscriptionId) {
  const r = await fetch(`${base()}/subscriptions/${encodeURIComponent(subscriptionId)}`, { headers: subsHeaders() });
  return r.ok ? r.json().catch(() => null) : null;
}

// Cashfree status -> our mandate_status
function mapMandateStatus(sub) {
  const st = String(sub?.subscription_status || '').toUpperCase();
  if (st === 'ACTIVE') return 'ACTIVE';
  if (['BANK_APPROVAL_PENDING', 'PENDING'].includes(st)) return 'PENDING';
  if (['CANCELLED', 'COMPLETED', 'EXPIRED'].includes(st)) return st;
  if (['CUSTOMER_PAUSED', 'ON_HOLD', 'CUSTOMER_CANCELLED'].includes(st)) return st === 'CUSTOMER_CANCELLED' ? 'CANCELLED' : 'ON_HOLD';
  if (String(sub?.authorization_details?.authorization_status || '').toUpperCase() === 'FAILED') return 'FAILED';
  return 'INITIATED';
}

// Asks Cashfree for the real mandate status (never trusts browser/webhook body) and stores it.
export async function reconcileMandate(subscriptionId) {
  const s = getSupabase();
  const { data: rec } = await s.from('emandate_records').select('*').eq('subscription_id', subscriptionId).maybeSingle();
  if (!rec) return { found: false };
  const sub = await cfGetSubscription(subscriptionId);
  if (!sub) return { found: true, status: rec.mandate_status, record: rec };
  const status = mapMandateStatus(sub);
  const patch = { mandate_status: status, gateway_response: sub, updated_at: new Date().toISOString() };
  if (sub.cf_subscription_id) patch.cf_subscription_id = String(sub.cf_subscription_id);
  if (status === 'ACTIVE' && !rec.activation_date) patch.activation_date = new Date().toISOString();
  if (status === 'FAILED') patch.failure_reason = sub.authorization_details?.authorization_status || 'Authorization failed';
  await s.from('emandate_records').update(patch).eq('subscription_id', subscriptionId);
  return { found: true, status, record: { ...rec, ...patch } };
}
