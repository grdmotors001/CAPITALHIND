import { Link, useLocation } from 'react-router-dom';
import { isPath, resolvePage } from './adminNav';
import { useRepoCounts } from './repoTabCounts';

export default function AdminHeader() {
  const { pathname } = useLocation();
  const { section } = resolvePage(pathname);
  const repoCounts = useRepoCounts();
  // Loan Application: the page places its status tabs (NEW CASE, AT DO…) here at the top.
  if (section?.key === 'loan-applications') {
    return pathname.endsWith('/loan-applications') ? <header className="admin-header"><div id="loan-app-header-tabs" /></header> : null;
  }
  // Loans: Loan Cases status tabs in the header (the page attaches them itself via a portal).
  if (section?.key === 'loans') {
    return pathname.endsWith('/loan-cases') ? <header className="admin-header"><div id="loan-cases-header-tabs" /></header> : null;
  }
  if (!section || section.tabs.length < 2) return null; // no tab bar for single pages

  return (
    <header className="admin-header">
      <nav className="admin-subnav" aria-label={`${section.label} menu`}>
        <span className="admin-subnav-label">{section.label}</span>
        {section.tabs.map(([to, label, countKey]) => {
          const on = isPath(pathname, to);
          const count = countKey ? repoCounts[countKey] : undefined;
          return <Link key={to} to={to} className={on ? 'active' : ''} aria-current={on ? 'page' : undefined}>{label}{count != null && <span style={{ marginLeft: 6, opacity: 0.8, fontWeight: 700 }}>{count}</span>}</Link>;
        })}
      </nav>
    </header>
  );
}
