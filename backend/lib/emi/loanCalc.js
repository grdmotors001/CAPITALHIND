// Loan calculation — used by both the form (preview) and the server (EMI schedule).
const PER_YEAR = { M: 12, W: 52, D: 365 };
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

export function dueDate(start, i, frequency) {
  const [y, m, d] = start.split('-').map(Number);
  if (frequency !== 'M') return new Date(Date.UTC(y, m - 1, d + i * (frequency === 'W' ? 7 : 1))).toISOString().slice(0, 10);
  const last = new Date(Date.UTC(y, m + i, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + i, Math.min(d, last))).toISOString().slice(0, 10);
}

function irr(principal, amounts, advance) {
  const npv = (r) => amounts.reduce((s, a, i) => s + a / (1 + r) ** (advance ? i : i + 1), 0) - principal;
  if (npv(0) <= 0) return 0;
  let lo = 0; let hi = 1;
  for (let k = 0; k < 100; k += 1) { const mid = (lo + hi) / 2; if (npv(mid) > 0) lo = mid; else hi = mid; }
  return lo;
}

export function calculateLoan({ loan_amount, interest_rate, duration, frequency = 'M', method = 'F', finance_type = 'ARREARS', first_emi_amount, other_emi_amount, last_emi_amount, first_emi_date, insurance_amount }) {
  const P = Number(loan_amount); const n = Number(duration); const annual = Number(interest_rate);
  const per = PER_YEAR[frequency];
  if (!(P > 0) || !Number.isInteger(n) || n < 1 || n > 3660 || !(annual >= 0) || !per) return null;
  const r = annual / 100 / per;
  // Insurance renewal: 7000 on loans longer than 12 months (can be changed). No interest on it; it is only split across the EMIs.
  const insurance = insurance_amount === '' || insurance_amount == null ? (frequency === 'M' && n > 12 ? 7000 : 0) : Number(insurance_amount);
  if (!(insurance >= 0)) return null;
  const advance = finance_type === 'ADVANCE';
  let base = method === 'R' && r > 0
    ? (P * r * (1 + r) ** n) / ((1 + r) ** n - 1) / (advance ? 1 + r : 1) + insurance / n
    : (P + (method === 'F' ? P * r * n : 0) + insurance) / n;
  base = Math.floor(r2(base)); // like the old software: drop the paise
  const chosen = (v) => (v === '' || v == null ? base : Number(v));
  const amounts = Array.from({ length: n }, (_, i) => (i === 0 ? chosen(first_emi_amount) : i === n - 1 ? chosen(last_emi_amount) : chosen(other_emi_amount)));
  if (amounts.some((a) => !(a > 0))) return null;

  // With very low/0% interest, rounding can leave a few rupees short: add them to the last EMI.
  const short = r2(P + insurance - amounts.reduce((s, a) => s + a, 0));
  if (method === 'F' && short > 0 && short < n && (last_emi_amount === '' || last_emi_amount == null)) amounts[n - 1] = r2(amounts[n - 1] + short);

  const rows = [];
  let balance = P;
  const totalPayable = r2(amounts.reduce((s, a) => s + a, 0));
  const flatInterest = r2(totalPayable - P - insurance);
  if (method === 'F' && flatInterest < 0) return null;
  let interestLeft = flatInterest;
  let insuranceLeft = insurance;
  for (let i = 0; i < n; i += 1) {
    const isLast = i === n - 1;
    let amount = amounts[i];
    let interest;
    const ins = isLast ? r2(insuranceLeft) : r2(method === 'F' ? (insurance * amount) / totalPayable : insurance / n);
    if (method === 'F') interest = isLast ? r2(interestLeft) : r2((flatInterest * amount) / totalPayable);
    else interest = advance && i === 0 ? 0 : r2(balance * r);
    // In reducing balance, the last EMI clears the remaining balance.
    if (method === 'R' && isLast) amount = r2(balance + interest + ins);
    const principal = isLast ? r2(balance) : r2(amount - interest - ins);
    if (principal < 0 || principal > balance + 0.01) return null;
    rows.push({ emi_no: i + 1, due_date: first_emi_date ? dueDate(first_emi_date, i, frequency) : null, emi_amount: r2(amount), principal_amount: principal, interest_amount: interest, insurance_amount: ins, opening_balance: r2(balance), closing_balance: r2(balance - principal) });
    balance = r2(balance - principal);
    interestLeft = r2(interestLeft - interest);
    insuranceLeft = r2(insuranceLeft - ins);
  }
  const total = r2(rows.reduce((s, x) => s + x.emi_amount, 0));
  return {
    rows,
    total_amount: total,
    interest_amount: r2(total - P - insurance),
    insurance_amount: insurance,
    first_emi_amount: rows[0].emi_amount,
    other_emi_amount: n > 2 ? rows[1].emi_amount : base,
    last_emi_amount: rows[n - 1].emi_amount,
    final_date: rows[n - 1].due_date,
    irr: irr(P, rows.map((x) => x.emi_amount), advance) * per * 100,
  };
}
