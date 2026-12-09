import CollectionActivity from '../../components/CollectionActivity';
import { useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { clearCurrentUser } from '../../utils/session';
import { getPreferredTheme, getStoredSidebarCollapsed, setSidebarCollapsed, setTheme } from '../../utils/theme';
import { clearAdminToken, exportCibilData, getDashboardStats, getPaymentReceivable } from './api';
import ManageAccounts from './ManageAccounts';
import AssignApplications from './AssignApplications';
import CreateLoan from './CreateLoan';
import MastersHome from './masters/MastersHome';
import ManageHP from './masters/ManageHP';
import ManageOEM from './masters/ManageOEM';
import ManageBatteries from './masters/ManageBatteries';
import Receipts from './Receipts';
import PaymentVouchers from './PaymentVouchers';
import LoanCases from './LoanCases';
import Applicants from './Applicants';
import RepoCases from './RepoCases';
import Reports from './Reports';
import AdminTools from './AdminTools';
import CollectionRisk from './CollectionRisk';
import ManualCreateLoan from './ManualCreateLoan';
import LoanApplications from './LoanApplications';
import PaymentReceivable from './PaymentReceivable';
import AdminHeader from './AdminHeader';
import ProfilePage from './ProfilePage';
import AttendanceView from '../../components/AttendanceView';
import Icon from './Icon';
import { HRAttendancePage } from './hr/HRAttendancePage';
import { HRTabContext } from './hr/hrTabContext';
import { HR_TAB_KEYS, HR_BASE } from './hr/hrTabs';
import useAdminProfile from './useAdminProfile';

export default function AdminDashboard() {
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(getStoredSidebarCollapsed());
  const path = location.pathname;
  const is = (p) => path === p || path.startsWith(p + '/');
  const paymentsActive = ['payment-receivable', 'payment-vouchers', 'receipts'].some((x) => is('/app/admin/' + x));
  const mastersActive = ['masters/oem', 'masters/hp', 'masters/batteries'].some((x) => is('/app/admin/' + x)) || is('/app/accounting/expense-management');
  const hrActive = is(HR_BASE);
  const [openGroups, setOpenGroups] = useState({ masters: mastersActive });
  useEffect(() => {
    setOpenGroups((g) => ({ masters: g.masters || mastersActive }));
  }, [mastersActive]);
  const [colorId, setColorId] = useState(readSidebarColor);
  const [colorOpen, setColorOpen] = useState(false);
  const palette = SIDEBAR_COLORS.find((c) => c.id === colorId) || SIDEBAR_COLORS[0];
  function pickColor(id) {
    setColorId(id);
    try { localStorage.setItem(SIDEBAR_COLOR_KEY, id); } catch { /* storage unavailable */ }
  }
  const toggleGroup = (key) => setOpenGroups((g) => ({ ...g, [key]: !g[key] }));

  function toggleCollapsed() {
    setCollapsed((c) => {
      const next = !c;
      setSidebarCollapsed(next);
      return next;
    });
  }

  function logout() {
    // Admin auth is now a stateless JWT (see src/apps/admin/api.js), not a
    // PHP session cookie, so logout is just discarding the token client-side.
    clearAdminToken();
    clearCurrentUser();
    navigate('/login', { replace: true });
  }

  return (
    <div className="admin-shell">
      <aside className={`admin-sidebar sb${collapsed ? ' collapsed' : ''}`} style={{ '--sb-a': palette.a, '--sb-b': palette.b }}>
        <div className="sb-brand">
          <img src="/logo.png" alt="Capital Hind Finance" />
          <div className="sb-brand-text"><strong>Capital Hind</strong><span>Finance</span></div>
          <button type="button" className="sb-collapse" onClick={toggleCollapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            <Icon name={collapsed ? 'chevronRight' : 'chevronLeft'} size={18} />
          </button>
        </div>
        <div className="sb-scroll">
          <div className="sb-label">Menu</div>
          <div className="sb-nav">
            <SbLink to="/app/admin" icon="dashboard" label="Dashboard" active={path === '/app/admin'} />
            <SbLink to="/app/admin/accounts" icon="users" label="Manage Accounts" active={is('/app/admin/accounts')} />
            <SbLink to="/app/admin/assign" icon="send" label="Assign Applications" active={is('/app/admin/assign')} />
            <SbLink to="/app/admin/create-loan" icon="filePlus" label="Create Loan" active={is('/app/admin/create-loan')} />
            <SbLink to="/app/admin/manual-create-loan" icon="plusCircle" label="Manual Create Loan" active={is('/app/admin/manual-create-loan')} />
            {/* Payments: its 3 pages (Receivable / Vouchers / Receipts) are tabs in the top header */}
            <SbLink to="/app/admin/payment-receivable" icon="card" label="Payments" active={paymentsActive} />
            <SbLink to="/app/admin/import" icon="upload" label="Data Import" active={is('/app/admin/import')} />
            <SbLink to="/app/admin/applicants" icon="userCircle" label="Applicants" active={is('/app/admin/applicants')} />
            <SbLink to="/app/admin/loan-applications" icon="clipboard" label="Loan Application" active={is('/app/admin/loan-applications')} />
            <SbLink to="/app/admin/loan-cases" icon="briefcase" label="Loan Cases" active={is('/app/admin/loan-cases')} />
            <SbLink to="/app/admin/repo-cases" icon="car" label="Repo" active={is('/app/admin/repo-cases')} />
            <SbLink to="/app/admin/reports" icon="chart" label="Reports" active={is('/app/admin/reports')} />
            <SbLink to="/app/admin/collection-risk" icon="alert" label="Collection & Risk" active={is('/app/admin/collection-risk')} />
            <SbGroup icon="database" label="Masters" open={openGroups.masters} active={mastersActive} onToggle={() => toggleGroup('masters')}>
              <SbLink sub to="/app/admin/masters/oem" icon="factory" label="OEM" active={is('/app/admin/masters/oem')} />
              <SbLink sub to="/app/admin/masters/hp" icon="scale" label="Hypothecation" active={is('/app/admin/masters/hp')} />
              <SbLink sub to="/app/admin/masters/batteries" icon="battery" label="Battery Master" active={is('/app/admin/masters/batteries')} />
              <SbLink sub to="/app/accounting/expense-management" icon="wallet" label="Expense Master" active={is('/app/accounting/expense-management')} />
            </SbGroup>
            <SbLink to={`${HR_BASE}/dashboard`} icon="users" label="HR" active={hrActive} />
            <SbLink to="/app/admin/attendance" icon="calendar" label="My Attendance" active={is('/app/admin/attendance')} />
            <SbLink to="/app/accounting" icon="calculator" label="Accounting" active={false} />
          </div>
        </div>
        <div className="sb-foot">
          {colorOpen && (
            <div className="sb-swatches" role="radiogroup" aria-label="Sidebar color">
              {SIDEBAR_COLORS.map((c) => (
                <button key={c.id} type="button" role="radio" aria-checked={c.id === palette.id} aria-label={c.label}
                  className={c.id === palette.id ? 'on' : ''} style={{ background: c.a }} onClick={() => pickColor(c.id)}>
                  {c.id === palette.id && <Icon name="check" size={20} />}
                </button>
              ))}
            </div>
          )}
          <button type="button" className="sb-color-btn" onClick={() => setColorOpen((v) => !v)} aria-expanded={colorOpen} title="Sidebar Color">
            <Icon name="palette" size={19} /><span>Sidebar Color</span>
          </button>
          <div className="sb-divider" />
          <SbTheme />
          <div className="sb-divider" />
          <SbUser onLogout={logout} />
        </div>
      </aside>
      <nav className="admin-mobile-nav" aria-label="Admin mobile navigation">
        <Link to="/app/admin">⌂<span>Home</span></Link>
        <Link to="/app/admin/accounts">♟<span>Accounts</span></Link>
        <Link to="/app/admin/assign">➤<span>Assign</span></Link>
        <Link to="/app/admin/payment-receivable">▤<span>Payments</span></Link>
        <Link to="/app/admin/profile">◉<span>Profile</span></Link>
      </nav>
      <main className="admin-main">
        <AdminHeader />
        <Routes>
          <Route index element={<AdminHome />} />
          <Route path="accounts" element={<ManageAccounts />} />
          <Route path="assign" element={<AssignApplications />} />
          <Route path="create-loan" element={<CreateLoan />} />
          <Route path="manual-create-loan" element={<ManualCreateLoan />} />
          <Route path="payment-receivable" element={<PaymentReceivable />} />
          <Route path="payment-vouchers" element={<PaymentVouchers />} />
          <Route path="receipts" element={<Receipts />} />
          <Route path="import" element={<AdminTools />} />
          <Route path="applicants" element={<Applicants />} />
          <Route path="loan-applications" element={<LoanApplications />} />
          <Route path="loan-cases" element={<LoanCases />} />
          <Route path="repo-cases" element={<RepoCases />} />
          <Route path="reports" element={<Reports />} />
          <Route path="collection-risk" element={<CollectionRisk />} />
          <Route path="masters" element={<MastersHome />} />
          <Route path="masters/oem" element={<ManageOEM />} />
          <Route path="masters/hp" element={<ManageHP />} />
          <Route path="masters/batteries" element={<ManageBatteries />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="hr" element={<Navigate to="dashboard" replace />} />
          <Route path="hr/:tab" element={<HRPage />} />
          <Route path="attendance" element={<div className="admin-page"><div className="admin-page-head"><div><h1>My Attendance</h1><p>Your punch-in and punch-out record from the HR system.</p></div></div><AttendanceView /></div>} />
        </Routes>
      </main>
    </div>
  );
}

// HR module: the tab comes from the URL and is switched from the header tab bar.
function HRPage() {
  const { tab } = useParams();
  const navigate = useNavigate();
  if (!HR_TAB_KEYS.includes(tab)) return <Navigate to={`${HR_BASE}/dashboard`} replace />;
  return (
    <HRTabContext.Provider value={{ tab, setTab: (t) => navigate(`${HR_BASE}/${t}`) }}>
      <div className="admin-page hr-page"><HRAttendancePage /></div>
    </HRTabContext.Provider>
  );
}

const SIDEBAR_COLOR_KEY = 'chfpl_sidebar_color';
const SIDEBAR_COLORS = [
  { id: 'purple', label: 'Purple', a: '#7c3aed', b: '#4c1d95' },
  { id: 'blue', label: 'Blue', a: '#2563eb', b: '#1e3a8a' },
  { id: 'green', label: 'Green', a: '#16a34a', b: '#14532d' },
  { id: 'red', label: 'Red', a: '#dc2626', b: '#7f1d1d' },
  { id: 'gold', label: 'Gold', a: '#ca8a04', b: '#713f12' },
  { id: 'navy', label: 'Navy', a: '#1e293b', b: '#0b1220' },
];
function readSidebarColor() {
  try { return localStorage.getItem(SIDEBAR_COLOR_KEY) || 'purple'; } catch { return 'purple'; }
}

function SbLink({ to, icon, label, active, sub }) {
  return (
    <Link className={`sb-link${sub ? ' sub' : ''}${active ? ' active' : ''}`} to={to} title={label}>
      <Icon name={icon} size={sub ? 18 : 20} /><span>{label}</span>
    </Link>
  );
}

function SbGroup({ icon, label, open, active, onToggle, children }) {
  return (
    <div className={`sb-group${open ? ' open' : ''}${active ? ' has-active' : ''}`}>
      <button type="button" className="sb-link sb-group-toggle" onClick={onToggle} aria-expanded={open} title={label}>
        <Icon name={icon} /><span>{label}</span><em className="sb-chev"><Icon name="chevronDown" size={16} /></em>
      </button>
      <div className="sb-group-items">{children}</div>
    </div>
  );
}

function SbTheme() {
  const [theme, setThemeState] = useState(getPreferredTheme());
  useEffect(() => { setTheme(theme); }, [theme]);
  const dark = theme === 'dark';
  return (
    <div className="sb-theme">
      <Icon name="sun" size={16} />
      <button type="button" className={`sb-switch${dark ? ' on' : ''}`} role="switch" aria-checked={dark}
        aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} onClick={() => setThemeState(dark ? 'light' : 'dark')}>
        <i />
      </button>
      <Icon name="moon" size={16} />
    </div>
  );
}

function SbUser({ onLogout }) {
  const profile = useAdminProfile();
  const name = profile.full_name || profile.name || 'Admin';
  return (
    <div className="sb-user">
      <Link to="/app/admin/profile" className="sb-avatar" title="My profile">
        {profile.profile_photo ? <img src={profile.profile_photo} alt="" /> : <span>{name.trim().charAt(0).toUpperCase()}</span>}
      </Link>
      <div className="sb-user-text">
        <strong title={name}>{name}</strong>
        <div><Link to="/app/admin/profile">Profile</Link><button type="button" onClick={onLogout}>Logout</button></div>
      </div>
    </div>
  );
}

function AdminHome() {
  const [data,setData]=useState(null),[receivable,setReceivable]=useState(null),[error,setError]=useState('');
  async function load(){
    setError('');
    try{
      const [d,r]=await Promise.all([getDashboardStats(),getPaymentReceivable()]);
      setData(d); setReceivable(r);
    }catch(e){setError(e.message||'Could not load dashboard');}
  }
  useEffect(()=>{load()},[]);
  const cards=[
    ['loan-applications','📋','Loan Applications','Complete application pipeline and current workflow status.'],
    ['assign','➤','Assign Applications','Assign FI/Field Executive and continue the approval workflow.'],
    ['payment-receivable','₹','Payment Receivable','Outstanding EMI, overdue and today\'s receivable amount.'],
    ['receipts','▤','Receipts','Record customer payments and print receipts.'],
    ['payment-vouchers','₹','Payment Vouchers','Record staff incentives and other payment vouchers.'],
    ['loan-cases','▤','Loan Cases','Manage active cases, file/ledger and collection status.'],
    ['repo-cases','🚗','Repo','Manage vehicle repossession records.'],
    ['reports','▤','Reports','Day Book, collections, expenses, NOC and loan ledger reports.'],
    ['collection-risk','⚠','Collection & Risk','Ageing, penal/bounce and collection-risk controls.'],
    ['hr/dashboard','👥','HR','Employees, attendance, outlet punches, department timing and salary.'],
    ['attendance','🗓','My Attendance','Your daily punch-in, punch-out and monthly attendance summary.'],
    ['accounts','♟','Manage Accounts','Manage dealers, admin and operational users.'],
    ['masters','☰','Masters','OEM, HP, battery and vehicle master data.'],
  ];
  return <div className="admin-page">
    <div className="admin-page-head">
      <div><div className="admin-eyebrow">CONTROL CENTER</div><h1>CHFPL Operations Dashboard</h1><p>One place for loan workflow, collections, receivables and daily operations.</p></div>
      <button className="admin-btn" onClick={load}>↻ Refresh</button>
    </div>
    {error&&<div className="admin-alert error">⚠ {error}</div>}
    <div className="dealer-kpis">
      <div className="dealer-kpi"><span>Total Applications</span><strong>{data?.total_applications??'—'}</strong><small>All loan applications</small></div>
      <div className="dealer-kpi"><span>Approved</span><strong>{data?.approved_total??'—'}</strong><small>Currently approved</small></div>
      <div className="dealer-kpi"><span>Disbursed</span><strong>{data?.disbursed_total??'—'}</strong><small>Active loan accounts</small></div>
      <div className="dealer-kpi"><span>Overdue Receivable</span><strong>{receivable?('₹'+Number(receivable.totals.overdue||0).toLocaleString('en-IN')):'—'}</strong><small>Past-due EMI balance</small></div>
    </div>
    <section className="admin-card" style={{marginTop:24}}>
      <div className="admin-card-title"><div><h2>Operations</h2><span>Open the module you need without going through multiple screens.</span></div></div>
      <div className="admin-home-grid" style={{marginTop:16}}>
        {cards.map(([to,icon,title,desc])=><Link key={to} to={to} className="admin-home-card"><span>{icon}</span><div><h3>{title}</h3><p>{desc}</p></div><b>→</b></Link>)}
        <Link to="/app/accounting" className="admin-home-card"><span>▦</span><div><h3>Accounting & Finance</h3><p>Open the finance workspace and accounting reports.</p></div><b>→</b></Link>
      </div>
    </section>
    <section className="admin-card" style={{marginTop:24}}>
      <div className="admin-card-title"><div><h2>Receivable Snapshot</h2><span>Based on the EMI schedule and recorded receipts.</span></div><Link className="admin-btn secondary" to="payment-receivable">Open Register</Link></div>
      <div className="dealer-kpis" style={{marginTop:16}}>
        <div className="dealer-kpi"><span>Outstanding</span><strong>{receivable?('₹'+Number(receivable.totals.outstanding||0).toLocaleString('en-IN')):'—'}</strong><small>Total unpaid EMI balance</small></div>
        <div className="dealer-kpi"><span>Overdue</span><strong>{receivable?('₹'+Number(receivable.totals.overdue||0).toLocaleString('en-IN')):'—'}</strong><small>Past due date</small></div>
        <div className="dealer-kpi"><span>Due Today</span><strong>{receivable?('₹'+Number(receivable.totals.due_today||0).toLocaleString('en-IN')):'—'}</strong><small>Today\'s scheduled amount</small></div>
        <div className="dealer-kpi"><span>Receipts Recorded</span><strong>{receivable?('₹'+Number(receivable.totals.received||0).toLocaleString('en-IN')):'—'}</strong><small>Receipt entries</small></div>
      </div>
    </section>
  </div>;
}

function AdminCharts({ months }) {
  const max = Math.max(1, ...(months || []).map(m => Math.max(m.applied || 0, m.approved || 0, m.disbursement || 0)));
  const last = months?.[months.length - 1] || {};
  const applied = Number(last.applied || 0), approved = Number(last.approved || 0), disbursed = Number(last.disbursement || 0);
  const points = (months || []).map((m, i) => {
    const x = months.length <= 1 ? 50 : (i / (months.length - 1)) * 100;
    const y = 92 - (Number(m.disbursement || 0) / max) * 78;
    return `${x},${y}`;
  }).join(' ');
  const circumference = 2 * Math.PI * 38;
  const donutTotal = Math.max(1, applied + approved + disbursed);
  const approvedPct = (approved / donutTotal) * 100;
  const disbursedPct = (disbursed / donutTotal) * 100;
  return <div className="admin-chart-grid">
    <section className="admin-chart-card"><div className="admin-chart-head"><div><h3>Monthly Applications</h3><span>Applied vs approved</span></div><b>{applied}</b></div><div className="bar-chart">{(months || []).map(m => <div className="bar-group" key={m.month}><div className="bar-pair"><i style={{height:`${Math.max(4,(Number(m.applied||0)/max)*100)}%`}}></i><em style={{height:`${Math.max(4,(Number(m.approved||0)/max)*100)}%`}}></em></div><small>{m.month.split(' ')[0]}</small></div>)}</div><div className="chart-legend"><span><i className="legend-a"/>Applied</span><span><i className="legend-b"/>Approved</span></div></section>
    <section className="admin-chart-card"><div className="admin-chart-head"><div><h3>Disbursement Trend</h3><span>Month-wise disbursed cases</span></div><b>{disbursed}</b></div><div className="line-chart"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="Disbursement trend"><polyline points="0,92 100,92" fill="none" stroke="currentColor" strokeOpacity=".12" strokeWidth="1"/><polyline points={points || '0,92 100,92'} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/></svg><div className="line-labels">{(months || []).map(m=><span key={m.month}>{m.month.split(' ')[0]}</span>)}</div></div></section>
    <section className="admin-chart-card"><div className="admin-chart-head"><div><h3>Loan Status Mix</h3><span>Latest month composition</span></div><b>{donutTotal}</b></div><div className="donut-wrap"><div className="donut" style={{background:`conic-gradient(var(--maroon) 0 ${approvedPct}%, var(--orange) ${approvedPct}% ${approvedPct+disbursedPct}%, #e9e2df ${approvedPct+disbursedPct}% 100%)`}}><strong>{approved + disbursed}</strong><small>approved + disbursed</small></div><div className="donut-list"><span><i className="dot-a"/>Approved <b>{approved}</b></span><span><i className="dot-b"/>Disbursed <b>{disbursed}</b></span><span><i className="dot-c"/>Applied / other <b>{Math.max(0,donutTotal-approved-disbursed)}</b></span></div></div></section>
  </div>;
}

function todayISO() {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function ExportCibilCard() {
  const [asOnDate, setAsOnDate] = useState(todayISO());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function handleExport(e) {
    e.preventDefault();
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const { filename } = await exportCibilData({ asOnDate });
      setMessage(`Downloaded ${filename}`);
    } catch (err) {
      setError(err.message || 'Export failed. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="admin-card" style={{ marginTop: 24 }}>
      <div className="admin-card-title">
        <h2>Export CIBIL Data</h2>
        <span>Live loan applications, in CIBIL TUDF upload format</span>
      </div>
      <form className="staff-form" onSubmit={handleExport}>
        {error && <div className="admin-alert error">{error}</div>}
        {message && <div className="admin-alert success">{message}</div>}
        <div className="form-grid">
          <div>
            <label htmlFor="as-on-date">As on Date <span>(becomes CIBIL "Date Reported")</span></label>
            <input
              id="as-on-date"
              type="date"
              value={asOnDate}
              onChange={(e) => setAsOnDate(e.target.value)}
              required
            />
          </div>
        </div>
        <button type="submit" className="admin-btn" disabled={loading}>
          {loading ? 'Exporting…' : '⭳ Export CIBIL Data (.xlsx)'}
        </button>
      </form>
    </div>
  );
}
