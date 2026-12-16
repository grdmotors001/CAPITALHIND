// Incidental charges helpers. Charges are separate from the EMI schedule:
//   charges due = active (not waived) charges - receipts with applies_to = 'charges'.
// EMI balance logic (emiAllocation.js) ignores charge receipts, so the two never mix.
const r2 = (n) => Math.round(n * 100) / 100;

export const CHARGE_TYPES = {
  noc: 'NOC Charges',
  bounce: 'Bank Bounce',
  notice: 'Notice',
  legal_notice: 'Legal Notice',
  bank_charge: 'Bank Charge',
  visit: 'Visit Charge',
  other: 'Other Charge',
};

export function chargeTotals(charges, receipts) {
  const active = (charges || []).filter((c) => (c.status || 'active') === 'active');
  const total = active.reduce((n, c) => n + Number(c.amount || 0), 0);
  const waived = (charges || []).filter((c) => c.status === 'waived').reduce((n, c) => n + Number(c.amount || 0), 0);
  const paid = (receipts || []).filter((r) => r.applies_to === 'charges').reduce((n, r) => n + Number(r.amount || 0), 0);
  return { total: r2(total), waived: r2(waived), paid: r2(paid), due: r2(Math.max(0, total - paid)) };
}

// Fetch totals for one loan straight from the DB (used when saving a charge receipt).
export async function loanChargeTotals(s, loanId) {
  const [{ data: charges, error: cErr }, { data: receipts, error: rErr }] = await Promise.all([
    s.from('loan_charges').select('amount,status').eq('loan_application_id', loanId),
    s.from('loan_receipts').select('amount,applies_to').eq('loan_application_id', loanId).eq('applies_to', 'charges'),
  ]);
  if (cErr) throw cErr;
  if (rErr) throw rErr;
  return chargeTotals(charges, receipts);
}
