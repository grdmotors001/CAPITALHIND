// Single source of truth for the admin navigation.
// Each section = one sidebar link; its pages are tabs in the top header (AdminHeader).
import { HR_TABS, HR_BASE } from './hr/hrTabs';

const A = '/app/admin';

export const NAV_SECTIONS = [
  {
    key: 'accounts', label: 'Manage Accounts', icon: 'users', base: `${A}/accounts`,
    tabs: [
      [`${A}/accounts/all`, 'All'],
      [`${A}/accounts/admin`, 'Admin'],
      [`${A}/accounts/team-leader`, 'Team Leader'],
      [`${A}/accounts/field-executive`, 'Field Executive'],
      [`${A}/accounts/tele-caller`, 'Tele Caller'],
      [`${A}/accounts/do`, 'Disbursement Officer'],
      [`${A}/accounts/cashiers`, 'Cashier'],
      [`${A}/accounts/staff`, 'Staff'],
      [`${A}/accounts/customer`, 'Customer'],
      [`${A}/accounts/dealers`, 'Dealer'],
    ],
  },
  {
    key: 'loan-applications', label: 'Loan Application', icon: 'file', base: null,
    tabs: [
      [`${A}/loan-applications`, 'New Applications'],
      [`${A}/applicants`, 'Edit Applicants'],
      [`${A}/assign`, 'Re-assign FE'],
    ],
  },
  {
    key: 'customer-requests', label: 'Customer Requests', icon: 'users', base: `${A}/customer-requests`,
    tabs: [
      [`${A}/customer-requests/login`, 'Login Approvals'],
      [`${A}/customer-requests/loans`, 'New Loan Requests'],
    ],
  },
  {
    key: 'loans', label: 'Loans', icon: 'briefcase', base: null,
    // Create Loan is no longer a header tab: it opens from the "+ Create Loan" button on the Loan Cases page.
    // The page attaches the Loan Cases status tabs (All / Running / Theft / Legal...) in the header itself.
    tabs: [
      [`${A}/loan-cases`, 'Loan Cases'],
    ],
    extra: [[`${A}/create-loan`, 'Create Loan'], [`${A}/manual-create-loan`, 'New Application']],
  },
  {
    key: 'repo', label: 'Repo', icon: 'car', base: `${A}/repo-cases`,
    tabs: [
      [`${A}/repo-cases/all`, 'All', 'ALL'],
      [`${A}/repo-cases/hold`, 'Hold', 'SEIZED'],
      [`${A}/repo-cases/available`, 'Available for Sale', 'AVAILABLE_FOR_SALE'],
      [`${A}/repo-cases/sold`, 'Sold', 'SOLD'],
    ],
  },
  {
    key: 'payments', label: 'Payments', icon: 'card', base: null,
    tabs: [[`${A}/payment-receivable`, 'Payment Receivable'], [`${A}/payment-vouchers`, 'Payment Vouchers'], [`${A}/receipts`, 'Receipts']],
  },
  {
    key: 'import', label: 'Data Import', icon: 'upload', base: `${A}/import`,
    tabs: [[`${A}/import/applicant`, 'Applicant Import'], [`${A}/import/receipt`, 'Receipt Import']],
  },
  {
    key: 'reports', label: 'Reports', icon: 'chart', base: `${A}/reports`,
    tabs: [
      [`${A}/reports/daybook`, 'Day Book'],
      [`${A}/reports/collections`, 'Collection Report'],
      [`${A}/reports/expenses`, 'Expense / NOC'],
      [`${A}/reports/repo`, 'Repo Report'],
      [`${A}/reports/loan-ledger`, 'Loan Ledger'],
      [`${A}/reports/cibil`, 'CIBIL Report'],
      [`${A}/reports/team`, 'Staff & Dealer'],
    ],
  },
  {
    key: 'risk', label: 'Collection & Risk', icon: 'alert', base: `${A}/collection-risk`,
    tabs: [[`${A}/collection-risk/fe-cash`, 'FE Cash in Hand'], [`${A}/collection-risk/fe-timeline`, 'FE Timeline'], [`${A}/collection-risk/npa`, 'NPA Ageing'], [`${A}/collection-risk/requests`, 'Restructure Requests'], [`${A}/collection-risk/config`, 'Risk Config']],
  },
  {
    key: 'masters', label: 'Masters', icon: 'database', base: `${A}/masters`,
    tabs: [
      [`${A}/masters/party`, 'Party Master'],
      [`${A}/masters/oem`, 'OEM'],
      [`${A}/masters/hp`, 'Hypothecation'],
      [`${A}/masters/registers`, 'Registers'],
      [`${A}/masters/batteries`, 'Battery Master'],
      [`${A}/masters/expense`, 'Expense Master'],
      [`${A}/masters/bank`, 'Bank Master'],
    ],
  },
  {
    key: 'accounting', label: 'Accounting', icon: 'calculator', base: `${A}/accounting`,
    tabs: [
      [`${A}/accounting/chart-of-accounts`, 'Chart of Accounts'],
      [`${A}/accounting/cash-book`, 'Cash Book'],
      [`${A}/accounting/bank-book`, 'Bank Book'],
      [`${A}/accounting/journal-entry`, 'Journal Entry'],
      [`${A}/accounting/expense-management`, 'Expense Management'],
      [`${A}/accounting/income-entry`, 'Income Entry'],
      [`${A}/accounting/gst-reports`, 'GST Reports'],
      [`${A}/accounting/profit-loss`, 'Profit & Loss'],
      [`${A}/accounting/balance-sheet`, 'Balance Sheet'],
    ],
  },
  {
    key: 'hr', label: 'HR', icon: 'users', base: HR_BASE,
    tabs: HR_TABS.map(([k, label]) => [`${HR_BASE}/${k}`, label]),
  },
];

// Pages that sit outside the tabbed sections: [route prefix, page title].
export const SINGLE_PAGES = [
  [`${A}/profile`, 'My Profile'],
  [`${A}/attendance`, 'My Attendance'],
];

export const isPath = (pathname, p) => pathname === p || pathname.startsWith(p + '/');

// Longer prefixes first so "masters/oem" wins over "masters".
export function resolvePage(pathname) {
  for (const s of NAV_SECTIONS) {
    const hit = s.tabs.find(([to]) => isPath(pathname, to));
    if (hit) return { section: s, tab: hit, title: hit[1] };
    const ex = s.extra?.find(([to]) => isPath(pathname, to));
    if (ex) return { section: s, tab: null, title: ex[1] };
    if (s.base && isPath(pathname, s.base)) return { section: s, tab: null, title: s.label };
  }
  const single = SINGLE_PAGES.find(([p]) => isPath(pathname, p));
  if (single) return { section: null, tab: null, title: single[1] };
  return { section: null, tab: null, title: 'Dashboard' };
}

export const sectionActive = (s, pathname) => resolvePage(pathname).section === s;
export const sectionHome = (s) => s.tabs[0][0];

// Selected sidebar colour -> accent used by the whole admin portal (header, buttons, cards, tables...).
// l = light-mode tokens, d = dark-mode tokens.
export const SIDEBAR_COLORS = [
  { id: 'purple', label: 'Purple', a: '#7c3aed', b: '#4c1d95',
    l: { accent: '#5b21b6', accent2: '#7c3aed', heading: '#3f1782', tint: '#ede4fd', bg: '#f6f3fe', page: '#f5f2fb', line: '#e6e0f5' },
    d: { accent: '#a78bfa', accent2: '#b18cf7', heading: '#c9a8f5', tint: '#2c2050', bg: '#141116', page: '#111013', line: '#3a3035' } },
  { id: 'blue', label: 'Blue', a: '#2563eb', b: '#1e3a8a',
    l: { accent: '#1d4ed8', accent2: '#2563eb', heading: '#1e3a8a', tint: '#dfe9fd', bg: '#f3f6fe', page: '#f1f5fc', line: '#dbe5f7' },
    d: { accent: '#7aa2ff', accent2: '#8db0ff', heading: '#b4cbff', tint: '#1b2a52', bg: '#11141b', page: '#0e1117', line: '#2b3447' } },
  { id: 'green', label: 'Green', a: '#16a34a', b: '#14532d',
    l: { accent: '#15803d', accent2: '#16a34a', heading: '#14532d', tint: '#dcf5e4', bg: '#f2faf5', page: '#f0f8f3', line: '#d6eadc' },
    d: { accent: '#4ade80', accent2: '#5be58f', heading: '#a3f0c0', tint: '#173a26', bg: '#101612', page: '#0d120f', line: '#2a3a2f' } },
  { id: 'red', label: 'Red', a: '#dc2626', b: '#7f1d1d',
    l: { accent: '#b91c1c', accent2: '#dc2626', heading: '#7f1d1d', tint: '#fde4e4', bg: '#fef4f4', page: '#fcf1f1', line: '#f3d9d9' },
    d: { accent: '#f87171', accent2: '#fb8a8a', heading: '#fdb4b4', tint: '#40181b', bg: '#161112', page: '#121010', line: '#3d2c2e' } },
  { id: 'gold', label: 'Gold', a: '#ca8a04', b: '#713f12',
    l: { accent: '#a16207', accent2: '#ca8a04', heading: '#713f12', tint: '#fbefc8', bg: '#fdf9ec', page: '#faf6e8', line: '#ecdfb8' },
    d: { accent: '#facc15', accent2: '#fcd34d', heading: '#fde68a', tint: '#3a2e10', bg: '#16130d', page: '#12100b', line: '#3d3522' } },
  { id: 'navy', label: 'Navy', a: '#1e293b', b: '#0b1220',
    l: { accent: '#1e293b', accent2: '#334155', heading: '#0f172a', tint: '#e2e8f0', bg: '#f4f6f9', page: '#f1f4f8', line: '#dde3ec' },
    d: { accent: '#94a3b8', accent2: '#a5b4c8', heading: '#cbd5e1', tint: '#222c3c', bg: '#12151a', page: '#0e1115', line: '#2d3544' } },
];

export const SIDEBAR_COLOR_KEY = 'chfpl_sidebar_color';
export function readSidebarColor() {
  try { return localStorage.getItem(SIDEBAR_COLOR_KEY) || 'purple'; } catch { return 'purple'; }
}

// CSS custom properties for .admin-shell (consumed by the "theme tokens" block in styles.css).
export function themeVars(p) {
  const v = { '--sb-a': p.a, '--sb-b': p.b };
  for (const [mode, t] of [['l', p.l], ['d', p.d]]) {
    for (const k of Object.keys(t)) v[`--t${mode}-${k}`] = t[k];
  }
  return v;
}
