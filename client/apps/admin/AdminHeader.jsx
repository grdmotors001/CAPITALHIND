import { Link, useLocation } from 'react-router-dom';
import useAdminProfile from './useAdminProfile';
import { isPath, resolvePage } from './adminNav';
import { useRepoCounts } from './repoTabCounts';

export default function AdminHeader() {
  const { pathname } = useLocation();
  const { section, title } = resolvePage(pathname);
  const profile = useAdminProfile();
  const repoCounts = useRepoCounts();
  const tabs = section ? section.tabs : null;
  const name = profile.full_name || profile.name || 'Admin';
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <header className="admin-header">
      <div className="admin-topbar">
        <nav className="admin-crumbs" aria-label="Breadcrumb">
          <Link to="/app/admin">Capital Hind</Link>
          {section && title !== section.label && <><i aria-hidden="true">/</i><span>{section.label}</span></>}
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
        <nav className="admin-subnav" aria-label={`${section.label} menu`}>
          <span className="admin-subnav-label">{section.label}</span>
          {tabs.map(([to, label, countKey]) => {
            const on = isPath(pathname, to);
            const count = countKey ? repoCounts[countKey] : undefined;
            return <Link key={to} to={to} className={on ? 'active' : ''} aria-current={on ? 'page' : undefined}>{label}{count != null && <span style={{ marginLeft: 6, opacity: 0.8, fontWeight: 700 }}>{count}</span>}</Link>;
          })}
        </nav>
      )}
    </header>
  );
}
