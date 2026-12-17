import CollectionActivity from '../../components/CollectionActivity';
import { useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { clearCurrentUser } from '../../utils/session';
import { getPreferredTheme, getStoredSidebarCollapsed, setSidebarCollapsed, setTheme } from '../../utils/theme';
import { clearAdminToken, exportCibilData, getCibilSchedule, getDashboardStats, getPaymentReceivable, getMyPermissions } from './api';
import ManageAccounts from './ManageAccounts';
import CustomerRequests from './CustomerRequests';
import AssignApplications from './AssignApplications';
import CreateLoan from './CreateLoan';
import MastersHome from './masters/MastersHome';
import ManageHP from './masters/ManageHP';
import PartyMaster from './masters/PartyMaster';
import ManageRegisters from './masters/ManageRegisters';
import ManageOEM from './masters/ManageOEM';
import ManageBatteries from './masters/ManageBatteries';
import Receipts from './Receipts';
import TeamReport from './TeamReport';
import FeTimeline from './FeTimeline';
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
import ChartOfAccounts from '../../pages/accounting/ChartOfAccounts';
import CashBook from '../../pages/accounting/CashBook';
import BankBook, { BankMaster } from '../../pages/accounting/BankBook';
import JournalEntry from '../../pages/accounting/JournalEntry';
import ExpenseManagement from '../../pages/accounting/ExpenseManagement';
import IncomeEntry from '../../pages/accounting/IncomeEntry';
import GSTReports from '../../pages/accounting/GSTReports';
import ProfitLoss from '../../pages/accounting/ProfitLoss';
import BalanceSheet from '../../pages/accounting/BalanceSheet';
import AttendanceView from '../../components/AttendanceView';
import Icon from './Icon';
import { HRAttendancePage } from './hr/HRAttendancePage';
import { HRTabContext } from './hr/hrTabContext';
import { HR_TAB_KEYS, HR_BASE } from './hr/hrTabs';
import { NAV_SECTIONS, SIDEBAR_COLORS, SIDEBAR_COLOR_KEY, readSidebarColor, themeVars, sectionActive, sectionHome } from './adminNav';
import useAdminProfile from './useAdminProfile';

export default function AdminDashboard() {
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(getStoredSidebarCollapsed());
  const [hoverMode, setHoverMode] = useState(() => { try { return localStorage.getItem('chfpl_sidebar_hover') === '1'; } catch { return false; } });
  const [hovering, setHovering] = useState(false);
  const mini = collapsed && !(hoverMode && hovering);
  function toggleHover() {
    const next = !hoverMode;
    setHoverMode(next); setHovering(false);
    try { localStorage.setItem('chfpl_sidebar_hover', next ? '1' : '0'); } catch { /* storage unavailable */ }
    if (next !== collapsed) toggleCollapsed();
  }
  const path = location.pathname;
  // A module whose View is disabled will not appear in the menu (the server blocks it too).
  const [denied, setDenied] = useState([]);
  useEffect(() => { getMyPermissions().then((d) => setDenied(d.denied || [])).catch(() => {}); }, []);
  const moduleOf = { 'loan-applications': 'loan_applications', risk: 'collection_risk' };
  const sections = NAV_SECTIONS.filter((sec) => !denied.includes(`${moduleOf[sec.key] || sec.key}.view`));
  const is = (p) => path === p || path.startsWith(p + '/');
  const [colorId, setColorId] = useState(readSidebarColor);
  const [colorOpen, setColorOpen] = useState(false);
  const palette = SIDEBAR_COLORS.find((c) => c.id === colorId) || SIDEBAR_COLORS[0];
  function pickColor(id) {
    setColorId(id);
    setColorOpen(false);
    try { localStorage.setItem(SIDEBAR_COLOR_KEY, id); } catch { /* storage unavailable */ }
  }

  // Close the colour picker on an outside click or Escape.
  useEffect(() => {
    if (!colorOpen) return undefined;
    const close = (e) => {
      if (e.type === 'keydown' ? e.key === 'Escape' : !e.target.closest('.sb-swatches, .sb-color-btn')) setColorOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [colorOpen]);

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
    <div className="admin-shell" style={themeVars(palette)} data-accent={palette.id}>
      <aside onMouseEnter={() => setHovering(true)} onMouseLeave={() => setHovering(false)} className={`admin-sidebar sb${mini ? ' collapsed' : ''}${hoverMode && hovering ? ' hovering' : ''}`} style={{ '--sb-a': palette.a, '--sb-b': palette.b }}>
        <div className="sb-brand">
          <img className="sb-logo-full" src="/capital-hind-logo.png" alt="Capital Hind Finance Private Limited" />
          <img className="sb-logo-icon" src="/logo.png" alt="Capital Hind Finance" />
          <button type="button" className="sb-collapse" onClick={toggleCollapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            <Icon name={collapsed ? 'chevronRight' : 'chevronLeft'} size={18} />
          </button>
          <button type="button" className="sb-hover-btn" onClick={toggleHover} aria-pressed={hoverMode}
            title={hoverMode ? 'Turn off hover mode' : 'Hover mode: mouse le jaane par sidebar khulega'}>{hoverMode ? '◉' : '○'}{!mini && ' Hover'}</button>
        </div>
        <div className="sb-scroll">
          <div className="sb-label">Menu</div>
          <div className="sb-nav">
            <SbLink to="/app/admin" icon="dashboard" label="Dashboard" active={path === '/app/admin'} />
            {/* Each section's pages are tabs in the top header (see adminNav.js) */}
            {sections.map((sec) => (
              <SbLink key={sec.key} to={sectionHome(sec)} icon={sec.icon} label={sec.label} active={sectionActive(sec, path)} />
            ))}
            <SbLink to="/app/admin/attendance" icon="calendar" label="My Attendance" active={is('/app/admin/attendance')} />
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
          <div className="sb-theme-row">
            <SbTheme />
            <button type="button" className="sb-color-btn" onClick={() => setColorOpen((v) => !v)} aria-expanded={colorOpen} aria-label="Sidebar color" title="Sidebar color">
              <Icon name="palette" size={19} />
            </button>
          </div>
          <div className="sb-divider" />
          <SbUser onLogout={logout} />
        </div>
      </aside>
      <nav className="admin-mobile-nav" aria-label="Admin mobile navigation">
        <Link to="/app/admin">⌂<span>Home</span></Link>
        <Link to="/app/admin/accounts/all">♟<span>Accounts</span></Link>
        <Link to="/app/admin/assign">➤<span>Assign</span></Link>
        <Link to="/app/admin/payment-receivable">▤<span>Payments</span></Link>
        <Link to="/app/admin/profile">◉<span>Profile</span></Link>
      </nav>
      <main className="admin-main">
        <AdminHeader />
        <Routes>
          <Route index element={<AdminHome />} />
          <Route path="accounts" element={<Navigate to="all" replace />} />
          <Route path="accounts/:tab" element={<TabGuard keys={['all', 'admin', 'team-leader', 'field-executive', 'tele-caller', 'do', 'cashiers', 'staff', 'customer', 'dealers']} fallback="/app/admin/accounts/all"><ManageAccounts /></TabGuard>} />
          <Route path="customer-requests" element={<Navigate to="login" replace />} />
          <Route path="customer-requests/:tab" element={<TabGuard keys={['login', 'loans']} fallback="/app/admin/customer-requests/login"><CustomerRequests /></TabGuard>} />
          <Route path="assign" element={<AssignApplications />} />
          <Route path="create-loan" element={<CreateLoan />} />
          <Route path="manual-create-loan" element={<ManualCreateLoan />} />
          <Route path="payment-receivable" element={<PaymentReceivable />} />
          <Route path="payment-vouchers" element={<PaymentVouchers />} />
          <Route path="receipts" element={<Receipts />} />
          <Route path="import" element={<Navigate to="applicant" replace />} />
          <Route path="import/:tab" element={<TabGuard keys={['applicant', 'receipt']} fallback="/app/admin/import/applicant"><AdminTools /></TabGuard>} />
          <Route path="applicants" element={<Applicants />} />
          <Route path="loan-applications" element={<LoanApplications />} />
          <Route path="loan-cases" element={<LoanCases />} />
          <Route path="repo-cases" element={<Navigate to="all" replace />} />
          <Route path="repo-cases/:tab" element={<TabGuard keys={['all', 'hold', 'available', 'sold']} fallback="/app/admin/repo-cases/all"><RepoCases /></TabGuard>} />
          <Route path="reports" element={<Navigate to="daybook" replace />} />
          <Route path="reports/cibil" element={<div className="admin-page"><ExportCibilCard /></div>} />
          <Route path="reports/team" element={<TeamReport />} />
          <Route path="reports/:tab" element={<TabGuard keys={['daybook', 'collections', 'expenses', 'repo', 'loan-ledger']} fallback="/app/admin/reports/daybook"><Reports /></TabGuard>} />
          <Route path="collection-risk" element={<Navigate to="npa" replace />} />
          <Route path="collection-risk/fe-timeline" element={<FeTimeline />} />
          <Route path="collection-risk/:tab" element={<TabGuard keys={['fe-cash', 'npa', 'requests', 'config']} fallback="/app/admin/collection-risk/fe-cash"><CollectionRisk /></TabGuard>} />
          <Route path="masters" element={<MastersHome />} />
          <Route path="masters/oem" element={<ManageOEM />} />
          <Route path="masters/hp" element={<ManageHP />} />
          <Route path="masters/party" element={<PartyMaster />} />
          <Route path="masters/registers" element={<ManageRegisters />} />
          <Route path="masters/batteries" element={<ManageBatteries />} />
          <Route path="masters/bank" element={<BankMaster />} />
          <Route path="masters/expense" element={<div className="admin-page acct-embed"><ExpenseManagement /></div>} />
          <Route path="accounting" element={<Navigate to="chart-of-accounts" replace />} />
          <Route path="accounting/chart-of-accounts" element={<div className="admin-page acct-embed"><ChartOfAccounts /></div>} />
          <Route path="accounting/cash-book" element={<div className="admin-page acct-embed"><CashBook /></div>} />
          <Route path="accounting/bank-book" element={<div className="admin-page acct-embed"><BankBook /></div>} />
          <Route path="accounting/journal-entry" element={<div className="admin-page acct-embed"><JournalEntry /></div>} />
          <Route path="accounting/expense-management" element={<div className="admin-page acct-embed"><ExpenseManagement /></div>} />
          <Route path="accounting/income-entry" element={<div className="admin-page acct-embed"><IncomeEntry /></div>} />
          <Route path="accounting/gst-reports" element={<div className="admin-page acct-embed"><GSTReports /></div>} />
          <Route path="accounting/profit-loss" element={<div className="admin-page acct-embed"><ProfitLoss /></div>} />
          <Route path="accounting/balance-sheet" element={<div className="admin-page acct-embed"><BalanceSheet /></div>} />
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

// Pages whose tabs live in the header: the tab comes from the URL, unknown tabs fall back to the first one.
function TabGuard({ keys, fallback, children }) {
  const { tab } = useParams();
  if (!keys.includes(tab)) return <Navigate to={fallback} replace />;
  return children;
}

function SbLink({ to, icon, label, active, sub }) {
  return (
    <Link className={`sb-link${sub ? ' sub' : ''}${active ? ' active' : ''}`} to={to} title={label}>
      <Icon name={icon} size={sub ? 18 : 20} /><span>{label}</span>
    </Link>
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
  const inr=v=>v==null?'—':('₹'+Number(v).toLocaleString('en-IN'));
  const [data,setData]=useState(null),[receivable,setReceivable]=useState(null),[error,setError]=useState('');
  async function load(){
    setError('');
    try{
      const [d,r]=await Promise.all([getDashboardStats(),getPaymentReceivable().catch(()=>null)]);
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
    <section className="admin-card" style={{marginBottom:24}}>
      <div className="admin-card-title"><div><h2>Today</h2><span>{data?.today?.date?('Live numbers for '+data.today.date):'Live numbers for today'}</span></div></div>
      <div className="dealer-kpis" style={{marginTop:16}}>
        <div className="dealer-kpi"><span>Today New Loan</span><strong>{data?.today?.new_loans??'—'}</strong><small>Applications received today</small></div>
        <div className="dealer-kpi"><span>Today Approved</span><strong>{data?.today?.approved??'—'}</strong><small>Approved today</small></div>
        <div className="dealer-kpi"><span>Today Sanctioned</span><strong>{data?.today?.sanctioned??'—'}</strong><small>Sanction date is today</small></div>
        <div className="dealer-kpi"><span>Today Collection</span><strong>{inr(data?.today?.collection)}</strong><small>Receipts dated today</small></div>
        <div className="dealer-kpi"><span>Cash at Field Executive</span><strong>{inr(data?.today?.cash_at_field_executive)}</strong><small>Collected, not yet handed to cashier</small></div>
      </div>
    </section>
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
        <Link to="accounting" className="admin-home-card"><span>▦</span><div><h3>Accounting & Finance</h3><p>Open the finance workspace and accounting reports.</p></div><b>→</b></Link>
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

const CYCLE_STATUS = {
  upcoming: { text: 'Not yet available (reference date pending)', color: '#8a8f98' },
  due: { text: 'Ready to upload', color: '#1a7f37' },
  past: { text: 'Due date has passed (can still be downloaded for re-submission)', color: '#b35900' },
};
const fmtDay = (iso) => (iso ? iso.split('-').reverse().join('-') : '');

function ExportCibilCard() {
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [cycles, setCycles] = useState([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [custom, setCustom] = useState(false);
  const [asOnDate, setAsOnDate] = useState(todayISO());

  useEffect(() => {
    let alive = true;
    setError('');
    getCibilSchedule(month)
      .then((d) => alive && setCycles(d.cycles || []))
      .catch((err) => alive && setError(err.message || 'Could not load schedule'));
    return () => { alive = false; };
  }, [month]);

  async function download(args, key) {
    setBusy(key);
    setError('');
    setMessage('');
    try {
      const { filename } = await exportCibilData(args);
      setMessage(`Downloaded ${filename}`);
    } catch (err) {
      setError(err.message || 'Export failed. Please try again.');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="admin-card">
      <div className="admin-card-title">
        <h2>Export CIBIL Data (TransUnion)</h2>
        <span>Select a month, then download the file for the cycle you need</span>
      </div>
      {error && <div className="admin-alert error">{error}</div>}
      {message && <div className="admin-alert success">{message}</div>}
      <div className="form-grid">
        <div>
          <label htmlFor="cibil-month">Reporting Month</label>
          <input id="cibil-month" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        </div>
      </div>
      <div style={{ overflowX: 'auto', marginTop: 12 }}>
        <table className="admin-table">
          <thead>
            <tr><th>Cycle</th><th>Date Reported</th><th>File</th><th>Data period</th><th>Submit by</th><th>Status</th><th /></tr>
          </thead>
          <tbody>
            {cycles.map((c) => (
              <tr key={c.cycle}>
                <td><strong>{c.cycle}</strong><br /><small>{c.label}</small></td>
                <td>{fmtDay(c.referenceDate)}</td>
                <td>{c.kind === 'full' ? 'Full (all active + closed accounts)' : 'Incremental (new / changed / overdue)'}</td>
                <td>{fmtDay(c.windowFrom)} → {fmtDay(c.referenceDate)}</td>
                <td>{fmtDay(c.dueBy)}</td>
                <td style={{ color: CYCLE_STATUS[c.status]?.color }}>{CYCLE_STATUS[c.status]?.text}</td>
                <td>
                  <button
                    type="button"
                    className="admin-btn"
                    disabled={c.status === 'upcoming' || !!busy}
                    onClick={() => download({ month, cycle: c.cycle }, c.cycle)}
                  >
                    {busy === c.cycle ? 'Exporting…' : '⭳ Download'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p style={{ marginTop: 12, fontSize: 13, opacity: 0.8 }}>
        Rule (RBI, effective 1-Jul-2026): reference dates are the 9th, 16th, 23rd and month-end. The 9/16/23 files contain
        incremental accounts only and are due within 4 days. The month-end full file is due by the 5th of the next month.
      </p>
      <button type="button" className="admin-btn secondary" onClick={() => setCustom((v) => !v)}>
        {custom ? 'Close custom date' : 'Export with custom as-on date'}
      </button>
      {custom && (
        <form
          className="staff-form"
          onSubmit={(e) => { e.preventDefault(); download({ asOnDate }, 'custom'); }}
        >
          <div className="form-grid">
            <div>
              <label htmlFor="as-on-date">As on Date <span>(becomes CIBIL "Date Reported")</span></label>
              <input id="as-on-date" type="date" value={asOnDate} onChange={(e) => setAsOnDate(e.target.value)} required />
            </div>
          </div>
          <button type="submit" className="admin-btn" disabled={!!busy}>
            {busy === 'custom' ? 'Exporting…' : '⭳ Export (.xlsx)'}
          </button>
        </form>
      )}
    </div>
  );
}
