// GET /api/(tele-caller|team-leader)/receipts?loan_application_id= — ek loan ki saari receipts.
import { getSupabase } from './supabase.js';
import { requireUserAuth, sendError, methodGuard } from './auth.js';
import { fetchAllRows, fetchByIds } from './fetchAllRows.js';

export default async function handler(req, res) {
  if (!methodGuard(req, res, 'GET')) return;
  const session = requireUserAuth(req, res, ['tele_caller', 'team_leader']);
  if (!session) return;
  try {
    const id = Number(req.query?.loan_application_id);
    if (!Number.isInteger(id) || id <= 0) return sendError(res, 422, 'Please select a loan');
    const s = getSupabase();
    const { data: loan, error } = await s.from('loan_applications').select('id, physical_register_serial_no').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!loan) return sendError(res, 404, 'Loan not found');
    // A Tele Caller can only see loans of their own assigned registers.
    if (session.role === 'tele_caller') {
      const registers = await fetchAllRows(() => s.from('telecaller_registers').select('id, register_serial_no').eq('assigned_telecaller_id', session.user_id).eq('is_active', true).order('id'));
      const serial = String(loan.physical_register_serial_no || '').trim().toUpperCase();
      if (!serial || !registers.some(r => String(r.register_serial_no || '').trim().toUpperCase() === serial)) return sendError(res, 403, 'This loan is not assigned to you');
    }
    const rows = await fetchAllRows(() => s.from('loan_receipts').select('id, receipt_no, receipt_date, amount, payment_mode, remarks, entered_by')
      .eq('loan_application_id', id).order('receipt_date', { ascending: false }).order('id'));
    const users = await fetchByIds([...new Set(rows.map(r => r.entered_by).filter(Boolean))], c => s.from('users').select('id, full_name').in('id', c).order('id'));
    const names = Object.fromEntries(users.map(u => [u.id, u.full_name]));
    return res.status(200).json({ success: true, receipts: rows.map(r => ({ ...r, collected_by: names[r.entered_by] || null })) });
  } catch (err) {
    console.error('[loan-receipts]', err);
    return sendError(res, 500, 'Could not load receipts');
  }
}
