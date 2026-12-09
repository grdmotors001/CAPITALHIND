import { Link, useLocation } from 'react-router-dom';
import useAdminProfile from './useAdminProfile';
import { HR_TABS, HR_BASE } from './hr/hrTabs';

// Sections whose pages are switched from tabs in the header (instead of a sidebar dropdown).
const HEADER_TABS = {
  Payments: [
    ['/app/admin/payment-receivable', 'Payment Receivable'],
    ['/app/admin/payment-vouchers', 'Payment Vouchers'],
    ['/app/admin/receipts', 'Receipts'],
  ],
  HR: HR_TABS.map(([k, label]) => [`${HR_BASE}/${k}`, label]),
};

// [route prefix, section, page title] — first match wins, so longer prefixes come first.
const PAGES = [
  ['/app/admin/payment-receivable', 'Payments', 'Payment Receivable'],
  ['/app/admin/payment-vouchers', 'Payments', 'Payment Vouchers'],
  ['/app/admin/receipts', 'Payments', 'Receipts'],
  ...HR_TABS.map(([k, label]) => [`${HR_BASE}/${k}`, 'HR', label]),
  ['/app/admin/masters/oem', 'Masters', 'OEM'],
  ['/app/admin/masters/hp', 'Masters', 'HP (Hypothecation)'],
  ['/app/admin/masters/batteries', 'Masters', 'Battery Master'],
  ['/app/admin/masters', 'Masters', 'All Masters'],
  ['/app/admin/accounts', null, 'Manage Accounts'],
  ['/app/admin/assign', null, 'Assign Applications'],
  ['/app/admin/create-loan', null, 'Create Loan'],
  ['/app/admin/manual-create-loan', null, 'Manual Create Loan'],
  ['/app/admin/import', null, 'Data Import'],
  ['/app/admin/applicants', null, 'Applicants'],
  ['/app/admin/loan-applications', null, 'Loan Application'],
  ['/app/admin/loan-cases', null, 'Loan Cases'],
  ['/app/admin/repo-cases', null, 'Repo'],
  ['/app/admin/reports', null, 'Reports'],
  ['/app/admin/collection-risk', null, 'Collection & Risk'],
  ['/app/admin/profile', null, 'My Profile'],
  ['/app/admin/attendance', null, 'My Attendance'],
];

function resolvePage(pathname) {
  const hit = PAGES.find(([prefix]) => pathname === prefix || pathname.startsWith(prefix + '/'));
  return hit ? { section: hit[1], title: hit[2] } : { section: null, title: 'Dashboard' };
}

export default function AdminHeader() {
  const { pathname } = useLocation();
  const { section, title } = resolvePage(pathname);
  const profile = useAdminProfile();
  const tabs = HEADER_TABS[section] || null;
  const name = profile.full_name || profile.name || 'Admin';
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <header className="admin-header">
      <div className="admin-topbar">
        <nav className="admin-crumbs" aria-label="Breadcrumb">
          <Link to="/app/admin">Capital Hind</Link>
          {section && <><i aria-hidden="true">/</i><span>{section}</span></>}
          <i aria-hidden="true">/</i>
          <strong aria-current="page">{title}</strong>
        </nav>
        <div className="admin-topbar-right">
          <span className="admin-topbar-date">{today}</span>
          <Link to="/app/admin/profile" className="admin-topbar-user" title="Open my profile">
            {profile.profile_photo
              ? <img src={profile.profile_photo} alt="" />
              : <span className="admin-topbar-initial">{name.trim().charAt(0).toUpperCase()}</span>}
            <span className="admin-topbar-name">{name}</span>
          </Link>
        </div>
      </div>
      {tabs && (
        <nav className="admin-subnav" aria-label={`${section} menu`}>
          <span className="admin-subnav-label">{section}</span>
          {tabs.map(([to, label]) => {
            const on = pathname === to || pathname.startsWith(to + '/');
            return <Link key={to} to={to} className={on ? 'active' : ''} aria-current={on ? 'page' : undefined}>{label}</Link>;
          })}
        </nav>
      )}
    </header>
  );
}
