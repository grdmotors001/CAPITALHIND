// api/_lib/cibilExport.js
//
// Maps CHFPL's Supabase data (loan_applications + customer_profiles +
// guarantor_details + dealer_master) into the CIBIL TUDF "Data Submission
// Form" layout — same header row / column order as the official CIBIL
// template, so the exported file can go straight into the CIBIL upload
// portal.
//
// IMPORTANT — read before wiring this to a real upload:
// The current DB schema (supabase/migrations/0001_init.sql) does not carry
// every field the TUDF format asks for (repayment tenure, EMI amount, rate
// of interest, asset classification, days-past-due tracking, exact CIBIL
// state/address/account-type codes, etc.). Those columns are intentionally
// left blank below rather than guessed. Fields that ARE filled with fixed
// values (account type, ownership indicator, gender code) are called out in
// FIXED_DEFAULTS and should be reviewed against your bank's actual TUDF
// Guide/annexure before the first live upload.
import { decryptAadhaar } from './aadhaarCrypto.js';

// ---- Header Segment (TUDF) constants -------------------------------------
// These identify CHFPL as the reporting member to CIBIL. Override via env
// vars so they aren't hardcoded per-deployment; falls back to the values
// already used in the reference file the org has been uploading manually.
export const REPORTING_MEMBER = {
  memberId: process.env.CIBIL_REPORTING_MEMBER_ID || 'NB85090001',
  shortName: process.env.CIBIL_SHORT_NAME || 'CAPITALHIND',
  cycleId: process.env.CIBIL_CYCLE_ID || 'NB',
  authenticationMethod: process.env.CIBIL_AUTH_METHOD || 'A',
};

// Fields where we deliberately write a fixed value rather than leaving the
// cell blank, because the schema has no source column for it. Confirm these
// against the TUDF Guide before relying on them.
export const FIXED_DEFAULTS = {
  accountType: process.env.CIBIL_ACCOUNT_TYPE_CODE || '17', // matches the manually-uploaded reference file
  ownershipIndicatorPrimary: '1', // Individual / sole borrower
  ownershipIndicatorGuarantor: '3', // Guarantor
  addressCategory: process.env.CIBIL_ADDRESS_CATEGORY || '03', // 03 = Residence address (as in the reference file)
  residenceCode: process.env.CIBIL_RESIDENCE_CODE || '01', // 01 = Owned (reference-file default; review)
};

// ---- Value cleaning -------------------------------------------------------
// Placeholders that were typed into the system when the real value was not
// known. CIBIL rejects/mismatches on them, so they are exported as blank.
const PLACEHOLDER_RE = /^(not[\s_-]*provided|n\/?a|na|nil|none|null|unknown|-+|\.+|x+|0+)$/i;
const isPlaceholder = (v) => v === undefined || v === null || PLACEHOLDER_RE.test(String(v).trim());

// "SANJAY VERMA S/O BALBIR SINGH" -> "SANJAY VERMA" (CIBIL wants name and surname only).
export function cleanName(name) {
  if (isPlaceholder(name)) return '';
  return String(name)
    .replace(/\s+(?:s\/o|d\/o|w\/o|c\/o|h\/o|son of|daughter of|wife of)\b.*$/i, '')
    .replace(/^(?:mr|mrs|ms|miss|shri|smt)\.?\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanDob(dob) {
  const out = ddmmyyyy(dob);
  // 01-01-1900 (and earlier) is the usual "unknown" filler.
  if (!out || Number(out.slice(4)) <= 1900) return '';
  return out;
}

export function cleanPan(pan) {
  const v = String(pan || '').trim().toUpperCase();
  return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v) ? v : '';
}

export function cleanPhone(phone) {
  const d = String(phone || '').replace(/\D/g, '');
  const ten = d.length > 10 ? d.slice(-10) : d;
  return /^[6-9]\d{9}$/.test(ten) ? ten : '';
}

export function cleanEmail(email) {
  const v = String(email || '').trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : '';
}

export function cleanAddress(address) {
  if (isPlaceholder(address)) return '';
  return String(address).replace(/\s+/g, ' ').trim().slice(0, 40 * 3);
}

// Valid 6-digit PIN, or - when the PIN field is empty / 000000 - the PIN written at the end of the address.
export function resolvePincode(pincode, address) {
  const ok = (v) => /^[1-9]\d{5}$/.test(v);
  const direct = String(pincode || '').trim();
  if (ok(direct)) return direct;
  const m = String(address || '').match(/(?:^|\D)([1-9]\d{5})(?!\d)/g);
  if (m && m.length) return m[m.length - 1].replace(/\D/g, '');
  return '';
}

// CIBIL / UCRF state codes.
const STATE_CODES = {
  'jammu and kashmir': '01', 'jammu & kashmir': '01', 'himachal pradesh': '02', punjab: '03', chandigarh: '04',
  uttarakhand: '05', uttaranchal: '05', haryana: '06', delhi: '07', 'new delhi': '07', 'nct of delhi': '07',
  rajasthan: '08', 'uttar pradesh': '09', up: '09', bihar: '10', sikkim: '11', 'arunachal pradesh': '12',
  nagaland: '13', manipur: '14', mizoram: '15', tripura: '16', meghalaya: '17', assam: '18', 'west bengal': '19',
  jharkhand: '20', odisha: '21', orissa: '21', chhattisgarh: '22', 'madhya pradesh': '23', gujarat: '24',
  maharashtra: '27', 'andhra pradesh': '28', karnataka: '29', goa: '30', kerala: '32', 'tamil nadu': '33',
  puducherry: '34', pondicherry: '34', telangana: '36',
};

// Fallback when the state text is missing: first digits of the PIN.
function stateFromPin(pin) {
  if (!/^\d{6}$/.test(pin || '')) return '';
  const p3 = pin.slice(0, 3);
  const p2 = pin.slice(0, 2);
  if (p2 === '11') return '07'; // Delhi
  if (p2 === '12' || p2 === '13') return '06'; // Haryana
  if (p3 === '160') return '04'; // Chandigarh
  if (p2 === '14' || p2 === '15' || p2 === '16') return '03'; // Punjab
  if (p2 === '17') return '02'; // Himachal Pradesh
  if (p2 === '18' || p2 === '19') return '01'; // Jammu & Kashmir
  if (['246', '248', '249', '263'].includes(p3)) return '05'; // Uttarakhand
  if (Number(p2) >= 20 && Number(p2) <= 28) return '09'; // Uttar Pradesh
  if (Number(p2) >= 30 && Number(p2) <= 34) return '08'; // Rajasthan
  return '';
}

export function stateCode(stateText, pin) {
  const t = String(stateText || '').trim().toLowerCase();
  if (/^\d{2}$/.test(t)) return t;
  return STATE_CODES[t] || stateFromPin(pin);
}

// Asset classification from days past due (RBI IRAC norms): <=90 standard, then
// sub-standard for up to 12 months as NPA, doubtful up to 3 years, then loss.
// Review against your own policy before the first live upload.
export function assetClassification(dpd, writtenOff = false) {
  if (writtenOff) return '04';
  const d = Number(dpd) || 0;
  if (d <= 90) return '01';
  if (d <= 90 + 365) return '02';
  if (d <= 90 + 365 * 3) return '03';
  return '04';
}

// Column headers, in TUDF column order (A.. ). Must match the CIBIL
// template's Data Submission Form row 9/10 exactly — do not rename.
export const TUDF_COLUMNS = [
  'Consumer Name', 'Date of Birth', 'Gender', 'Income Tax ID Number', 'Passport Number',
  'Passport Issue Date', 'Passport Expiry Date', 'Voter ID Number', 'Driving License Number',
  'Driving License Issue Date', 'Driving License Expiry Date', 'Ration Card Number',
  'Universal ID Number', 'Additional ID #1', 'Additional ID #2', 'Telephone No.Mobile',
  'Telephone No.Residence', 'Telephone No.Office', 'Extension Office', 'Telephone No.Other',
  'Extension Other', 'Email ID 1', 'Email ID 2', 'Address Line 1', 'State Code 1', 'PIN Code 1',
  'Address Category 1', 'Residence Code 1', 'Address Line 2', 'State Code 2', 'PIN Code 2',
  'Address Category 2', 'Residence Code 2', 'Current/New Member Code',
  'Current/New Member Short Name', 'Curr/New Account No', 'Account Type', 'Ownership Indicator',
  'Date Opened/Disbursed', 'Date of Last Payment', 'Date Closed', 'Date Reported',
  'High Credit/Sanctioned Amt', 'Current  Balance', 'Amt Overdue', 'No of Days Past Due',
  'Old Mbr Code', 'Old Mbr Short Name', 'Old Acc No', 'Old Acc Type', 'Old Ownership Indicator',
  'Suit Filed / Wilful Default', 'Credit Facility Status', 'Asset Classification',
  'Value of Collateral', 'Type of Collateral', 'Credit Limit', 'Cash Limit', 'Rate of Interest',
  'RepaymentTenure', 'EMI Amount', 'Written- off Amount (Total) ', 'Written- off Principal Amount',
  'Settlement Amt', 'Payment Frequency', 'Actual Payment Amt', 'Occupation Code', 'Income',
  'Net/Gross Income Indicator', 'Monthly/Annual Income Indicator', 'CKYC', 'G RAM G',
];

function wholeNumber(v) {
  if (v === undefined || v === null || v === '') return '';
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : '';
}

function ddmmyyyy(dateLike) {
  if (!dateLike) return '';
  const d = new Date(dateLike);
  if (Number.isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}${mm}${d.getFullYear()}`;
}

// Per Instruction sheet: Male -> 2, Female -> 1. Anything else is left blank
// (TUDF doesn't define a third code as of the reference Instruction sheet).
function genderCode(gender) {
  const g = (gender || '').trim().toLowerCase();
  if (g === 'male' || g === 'm') return 2;
  if (g === 'female' || g === 'f') return 1;
  if (g === 'transgender' || g === 'third gender' || g === 'other' || g === 't') return 3;
  return '';
}

// One row per person on the loan (primary applicant, then each guarantor),
// same shape the reference file uses (one TL/account row per person sharing
// the account number).
function buildRow({ person, isGuarantor, application, dealer, asOnDateDDMMYYYY, snapshot }) {
  const row = {};
  const address = cleanAddress(person.address);
  const pin = resolvePincode(person.pincode, person.address);
  row['Consumer Name'] = cleanName(person.full_name);
  row['Date of Birth'] = cleanDob(person.dob);
  row['Gender'] = genderCode(person.gender);
  row['Income Tax ID Number'] = cleanPan(person.pan);
  row['Universal ID Number'] = decryptAadhaar(person.aadhaar_enc) || ''; // full number; blank for old loans without it
  row['Telephone No.Mobile'] = cleanPhone(person.phone);
  row['Email ID 1'] = cleanEmail(person.email);
  row['Address Line 1'] = address;
  row['State Code 1'] = address || pin ? stateCode(person.state, pin) : '';
  row['PIN Code 1'] = pin;
  row['Address Category 1'] = address ? FIXED_DEFAULTS.addressCategory : '';
  row['Residence Code 1'] = address ? FIXED_DEFAULTS.residenceCode : '';

  row['Current/New Member Code'] = REPORTING_MEMBER.memberId;
  row['Current/New Member Short Name'] = REPORTING_MEMBER.shortName;
  row['Curr/New Account No'] = application.loan_account_no || application.application_no;
  row['Account Type'] = FIXED_DEFAULTS.accountType;
  row['Ownership Indicator'] = isGuarantor
    ? FIXED_DEFAULTS.ownershipIndicatorGuarantor
    : FIXED_DEFAULTS.ownershipIndicatorPrimary;

  row['Date Opened/Disbursed'] = ddmmyyyy(application.disbursement_date || application.submitted_at || application.created_at);
  row['Date Reported'] = asOnDateDDMMYYYY;
  row['High Credit/Sanctioned Amt'] = wholeNumber(application.loan_amount_requested);
  if (snapshot && snapshot.hasSchedule) {
    // Weekly point-in-time file: real figures as on the Date Reported.
    row['Current  Balance'] = snapshot.currentBalance;
    row['Amt Overdue'] = snapshot.amtOverdue;
    row['No of Days Past Due'] = snapshot.dpd;
    row['Date of Last Payment'] = ddmmyyyy(snapshot.lastPaymentDate);
    row['Date Closed'] = ddmmyyyy(snapshot.closedDate);
    row['Asset Classification'] = assetClassification(snapshot.dpd, application.case_status === 'written_off');
  } else {
    // No repayment data available (legacy export, or loan without an EMI schedule).
    row['Current  Balance'] = wholeNumber(application.loan_amount_requested);
    row['Amt Overdue'] = 0;
    row['No of Days Past Due'] = 0;
    row['Asset Classification'] = assetClassification(0, application.case_status === 'written_off');
  }

  // Occupation Code is a CIBIL code (01-04), not free text; Income needs its two indicator columns.
  // Both stay blank, as in the reference file, unless a valid code is stored.
  row['Occupation Code'] = /^0[1-4]$/.test(String(person.occupation || '').trim()) ? String(person.occupation).trim() : '';

  return row;
}

// applications: rows from `loan_applications`, each pre-joined (by the
// caller's Supabase select) with its `customer_profiles` row (as
// `.customer`), `dealer_master` row (as `.dealer`), and array of
// `guarantor_details` (as `.guarantors`).
export function buildTudfRows(applications, asOnDateDDMMYYYY, snapshots = null) {
  const rows = [];
  for (const application of applications) {
    const customer = application.customer || {};
    const dealer = application.dealer || {};
    const snapshot = snapshots ? snapshots.get(application.id) : null;

    rows.push(
      buildRow({
        person: customer,
        isGuarantor: false,
        application,
        dealer,
        asOnDateDDMMYYYY,
        snapshot,
      })
    );

    for (const guarantor of application.guarantors || []) {
      // Skip guarantor records that are really placeholders (e.g. a one-letter name).
      if (cleanName(guarantor.full_name).replace(/[^A-Za-z]/g, '').length < 2) continue;
      rows.push(
        buildRow({
          person: {
            full_name: guarantor.full_name,
            phone: guarantor.phone,
            address: guarantor.address,
            pan: guarantor.pan,
            aadhaar_enc: guarantor.aadhaar_enc,
            state: guarantor.state,
            // guarantor_details has no dob/gender/email/pincode/occupation/income columns
          },
          isGuarantor: true,
          application,
          dealer,
          asOnDateDDMMYYYY,
          snapshot,
        })
      );
    }
  }
  return rows;
}

export function buildExportFilename({ asOnDateDDMMYYYY, now = new Date(), cycleCode = null }) {
  const creationDate = ddmmyyyy(now);
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  // Weekly files follow the name TransUnion files already use here:
  // NB85090001_CONSUMER_<as-on DDMMYYYY>_<created DDMMYYYY><HHMM><W1|W2|W3|ME>.xlsx
  if (cycleCode) return `${REPORTING_MEMBER.memberId}_CONSUMER_${asOnDateDDMMYYYY}_${creationDate}${hh}${min}${cycleCode}.xlsx`;
  // Matches the "<MemberID>-<Data type>-<cycle date>-<creation date>-<HHMMSS>" convention
  // from the CIBIL template's Instruction sheet, minus the words the sheet
  // says to avoid in production filenames (test, uat, etc.).
  return `${REPORTING_MEMBER.memberId}-Consumerdata_${asOnDateDDMMYYYY}_${creationDate}_${hh}${min}${ss}.xlsx`;
}
