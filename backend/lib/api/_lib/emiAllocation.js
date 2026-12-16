// Receipts -> EMI schedule allocation (computed, nothing is written to the DB).
//
// emi_schedule.paid_amount is not updated by any receipt flow (admin receipt, cash collection,
// online Cashfree payment, import), so balances never went down after a payment. Instead of
// patching every flow, balance / overdue / next-due are derived from the receipts themselves:
// all receipts of a loan are applied to its EMIs oldest-first (FIFO).
//
// totalPaid = max(sum of stored paid_amount, sum of receipts)  -> never lower than what the
// schedule already records (legacy data), and never double counts.
const r2 = (n) => Math.round(n * 100) / 100;

export function allocateReceipts(emis, receiptsTotal) {
  const rows = [...(emis || [])].sort((a, b) =>
    (Number(a.emi_no) || 0) - (Number(b.emi_no) || 0) || String(a.due_date).localeCompare(String(b.due_date)));
  const stored = rows.reduce((n, e) => n + Number(e.paid_amount || 0), 0);
  let left = Math.max(stored, Number(receiptsTotal || 0));
  return rows.map((e) => {
    const due = Number(e.emi_amount || 0);
    const paid = Math.min(due, Math.max(0, left));
    left = r2(left - paid);
    return { ...e, paid_amount: r2(paid) };
  });
}

// Receipts paid towards incidental charges (applies_to = 'charges') never reduce EMI balance.
export const sumReceipts = (list) => (list || []).reduce((n, r) => (r.applies_to === 'charges' ? n : n + Number(r.amount || 0)), 0);
