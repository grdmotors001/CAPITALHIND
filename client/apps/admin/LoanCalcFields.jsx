import { calculateLoan } from '../../../backend/lib/emi/loanCalc';

export const calcDefaults = {
  asset_cost: '', loan_amount: '', duration: '', ex_duration: 0, frequency: 'M', method: 'F', finance_type: 'ARREARS',
  pay_mode: 'Cash', first_emi_amount: '', other_emi_amount: '', last_emi_amount: '', tds_percent: 0, od_basis: 'D',
  od_interest: 3, incd_interest: 0, commission_percent: 0, other_amount: 0, other_emi_1: 0, other_emi_2: 0,
  other_emi_3: 0, process_fee_percent: 0, process_fee: 0, insurance_amount: '', other_irr: 0, multi_emi: false, multi_charge: false,
};

export default function LoanCalcFields({ entry, setEntry }) {
  const c = calculateLoan(entry);
  const set = (key, value) => setEntry({ ...entry, [key]: value });
  const num = (label, key, props = {}) => (
    <div><label>{label}</label><input type="number" min="0" step="any" value={entry[key]} onChange={(e) => set(key, e.target.value)} {...props} /></div>
  );
  // Khaali chhodne par EMI apne aap calculate hoti hai.
  const emi = (label, key, props = {}) => num(label, key, { value: entry[key] === '' ? (c?.[key] ?? '') : entry[key], ...props });
  const pick = (label, key, options) => (
    <div><label>{label}</label><select value={entry[key]} onChange={(e) => set(key, e.target.value)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
  );
  const show = (label, value) => <div><label>{label}</label><input readOnly value={value ?? ''} /></div>;
  const fee = (key, value) => {
    const amount = Number(entry.loan_amount) || 0;
    const other = key === 'process_fee'
      ? { process_fee_percent: amount ? +((value / amount) * 100).toFixed(2) : 0 }
      : { process_fee: Math.round((amount * value) / 100) };
    setEntry({ ...entry, [key]: value, ...other });
  };
  const ltv = Number(entry.asset_cost) > 0 ? ((Number(entry.loan_amount) / Number(entry.asset_cost)) * 100).toFixed(2) : '';
  const net = (base, extra) => (c ? (base + Number(extra || 0)).toFixed(2) : '');

  return (
    <>
      <div className="form-grid">
        <div><label>Disbursement Date *</label><input required type="date" value={entry.disbursement_date} onChange={(e) => set('disbursement_date', e.target.value)} /></div>
        {pick('Finance Type', 'finance_type', [['ARREARS', 'Arrears'], ['ADVANCE', 'Advance']])}
        {num('Assets Cost *', 'asset_cost', { required: true })}
        {num('Loan Amount *', 'loan_amount', { required: true, min: 1 })}
        {show('LTV %', ltv)}
        {pick('M/D/W', 'frequency', [['M', 'Monthly'], ['D', 'Daily'], ['W', 'Weekly']])}
        {num('Duration (EMI count) *', 'duration', { required: true, min: 1, step: 1 })}
        {num('Ex Duration', 'ex_duration')}
        {pick('Flat / Reducing', 'method', [['F', 'Flat'], ['R', 'Reducing']])}
        {num('Interest % (yearly) *', 'interest_rate', { required: true })}
        {emi('Insurance Renewal (bina interest)', 'insurance_amount')}
        {show('Interest Amount', c?.interest_amount)}
        {show('Total Amount', c?.total_amount)}
        <div><label>EMI Start Date *</label><input required type="date" value={entry.first_emi_date} onChange={(e) => set('first_emi_date', e.target.value)} /></div>
        {show('Final Date', c?.final_date)}
        {pick('Pay Mode', 'pay_mode', ['Cash', 'Cheque', 'NACH', 'UPI', 'Bank Transfer'].map((v) => [v, v]))}
        {emi('First EMI Amount *', 'first_emi_amount')}
        {emi('Other EMI Amount *', 'other_emi_amount')}
        {emi('Last EMI Amount *', 'last_emi_amount', entry.method === 'R' ? { readOnly: true, value: c?.last_emi_amount ?? '' } : {})}
        {num('TDS %', 'tds_percent')}
        {pick('OD M/D', 'od_basis', [['D', 'Daily'], ['M', 'Monthly']])}
        {num('OD Intr %', 'od_interest')}
        {num('Incd Intr %', 'incd_interest')}
        {num('Com %', 'commission_percent')}
        {show('IRR %', c ? c.irr.toFixed(4) : '')}
        {num('Other Amount', 'other_amount')}
        {num('Other EMI Amount 1', 'other_emi_1')}
        {num('Other EMI Amount 2', 'other_emi_2')}
        {num('Other EMI Amount 3', 'other_emi_3')}
        {show('Net EMI Amount 1', net(c?.first_emi_amount, entry.other_emi_1))}
        {show('Net EMI Amount 2', net(c?.other_emi_amount, entry.other_emi_2))}
        {show('Net EMI Amount 3', net(c?.last_emi_amount, entry.other_emi_3))}
        {num('Process Fee %', 'process_fee_percent', { onChange: (e) => fee('process_fee_percent', e.target.value) })}
        {num('Process Fee', 'process_fee', { onChange: (e) => fee('process_fee', e.target.value) })}
        {num('Other IRR %', 'other_irr')}
        <label><input type="checkbox" checked={entry.multi_emi} onChange={(e) => set('multi_emi', e.target.checked)} /> MultiEMI</label>
        <label><input type="checkbox" checked={entry.multi_charge} onChange={(e) => set('multi_charge', e.target.checked)} /> Multi Charge</label>
      </div>
      {!c && entry.loan_amount && entry.duration && entry.interest_rate !== '' && <div className="admin-alert error">EMI amounts aur loan amount match nahi kar rahe. Values check karein.</div>}
    </>
  );
}
