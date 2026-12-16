// Customer-side receipt: HTML builder used for the on-page preview (iframe) and for Print / Save as PDF.
const esc = (v) => String(v ?? '—').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const money = (v) => Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// payment_mode is 'other' for Cashfree payments (DB only allows cash/upi/bank/cheque/other) -> show a friendly name.
export function modeLabel(r) {
  if (String(r?.receipt_no || '').startsWith('ONL-') || /cashfree|online/i.test(String(r?.remarks || ''))) return 'Online (Cashfree)';
  const m = String(r?.payment_mode || '').toLowerCase();
  if (!m) return '—';
  return m === 'upi' ? 'UPI' : m.charAt(0).toUpperCase() + m.slice(1);
}

export function buildReceiptHtml({ receipt, loan, customerName }) {
  const dt = receipt.receipt_date ? String(receipt.receipt_date).slice(0, 10).split('-').reverse().join('-') : '—';
  const vehicle = loan?.vehicle_no || loan?.chassis_no || '—';
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Receipt ${esc(receipt.receipt_no)}</title><style>
*{box-sizing:border-box}body{margin:0;background:#eee;font-family:Arial,Helvetica,sans-serif;color:#222}
.receipt{width:190mm;max-width:100%;margin:12px auto;background:#fff;padding:12mm;border:1px solid #ddd}
.head{display:flex;align-items:center;justify-content:space-between;border-bottom:3px solid #8d1f24;padding-bottom:10px;gap:10px}
.head img{max-width:240px;max-height:64px}.company{text-align:right}.company strong{display:block;font-size:18px;color:#8d1f24}.company span{font-size:11px;color:#666}
.title{text-align:center;margin:20px 0 16px}.title h1{margin:0;color:#8d1f24;font-size:22px}.title p{margin:5px 0;color:#666;font-size:11px}
.meta{display:grid;grid-template-columns:1fr 1fr;gap:10px}.box{border:1px solid #ddd;border-radius:8px;padding:10px}
.label{font-size:10px;color:#777;text-transform:uppercase}.value{font-weight:700;font-size:14px;margin-top:5px;overflow-wrap:anywhere}
.amount{margin:16px 0;padding:16px;text-align:center;background:#fdf1eb;border:1px solid #e7cfc2;border-radius:10px}.amount small{display:block;color:#777}.amount strong{font-size:28px;color:#8d1f24}
.paid{display:inline-block;margin-top:6px;padding:3px 12px;border-radius:99px;background:#e4f4ec;color:#17815e;font-size:11px;font-weight:800}
.sign{margin-top:46px;display:flex;justify-content:space-between;font-size:11px}.line{border-top:1px solid #777;width:170px;padding-top:6px;text-align:center}
.foot{margin-top:26px;padding-top:10px;border-top:1px solid #ddd;text-align:center;font-size:10px;color:#777}
@media print{body{background:#fff}.receipt{margin:0;border:0;width:190mm}}
</style></head><body><div class="receipt">
<div class="head"><img src="${location.origin}/capital-hind-logo.png" alt="Capital Hind Finance"><div class="company"><strong>CAPITAL HIND FINANCE</strong><span>PRIVATE LIMITED</span></div></div>
<div class="title"><h1>PAYMENT RECEIPT</h1><p>Official payment receipt</p></div>
<div class="meta">
<div class="box"><div class="label">Receipt No.</div><div class="value">${esc(receipt.receipt_no)}</div></div>
<div class="box"><div class="label">Receipt Date</div><div class="value">${esc(dt)}</div></div>
<div class="box"><div class="label">Loan No.</div><div class="value">${esc(loan?.loan_account_no || loan?.application_no)}</div></div>
<div class="box"><div class="label">Customer Name</div><div class="value">${esc(customerName)}</div></div>
<div class="box"><div class="label">Vehicle / Chassis No.</div><div class="value">${esc(vehicle)}</div></div>
<div class="box"><div class="label">Payment Mode</div><div class="value">${esc(modeLabel(receipt))}</div></div>
</div>
<div class="amount"><small>AMOUNT RECEIVED</small><strong>₹${money(receipt.amount)}</strong><br><span class="paid">PAID</span></div>
<div class="box"><div class="label">Reference No.</div><div class="value">${esc(receipt.reference_no || '—')}</div>
<div class="label" style="margin-top:12px">Remarks</div><div class="value">${esc(receipt.remarks || '—')}</div></div>
<div class="sign"><div class="line">Customer Signature</div><div class="line">Authorized Signature</div></div>
<div class="foot">CAPITAL HIND FINANCE PRIVATE LIMITED · This is a computer generated receipt.</div>
</div></body></html>`;
}
