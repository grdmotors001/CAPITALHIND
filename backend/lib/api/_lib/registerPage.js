// Page number: register_page_no, otherwise from the Ledger No. (ER/152-091 or DL-NEW-12/45).
export function registerPage(loan) {
  if (loan.register_page_no) return Number(loan.register_page_no);
  const ledger = String(loan.ledger_no || '').trim().toUpperCase();
  const m = ledger.match(/^[A-Z]+\/\d+\s*-\s*(\d+)$/) || ledger.match(/^(?:DL|UP)-(?:NEW|OLD)-.+\/(\d+)$/);
  return m ? Number(m[1]) : null;
}
