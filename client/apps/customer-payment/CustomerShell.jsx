import ProfileMenu from '../../components/ProfileMenu';
import RoleNavigation from '../../components/RoleNavigation';
import { useNavigate } from 'react-router-dom';
import { clearAppUserToken } from '../../utils/appUserAuth';
import { getCurrentUser, clearCurrentUser } from '../../utils/session';

// Common frame (sidebar + header) for the customer portal sub-pages.
export default function CustomerShell({ eyebrow, title, subtitle, right, children }) {
  const navigate = useNavigate();
  const user = getCurrentUser() || {};
  const logout = () => { clearCurrentUser(); clearAppUserToken(); navigate('/login'); };
  return (
    <div className="customer-shell">
      <RoleNavigation role="customer" />
      <header className="customer-header">
        <div><div className="customer-brand">Capital Hind Finance</div><div className="customer-sub">Customer Loan Portal</div></div>
        <div><ProfileMenu compact /><span>{user.full_name || user.name || 'Customer'}</span><button onClick={logout}>↪ Logout</button></div>
      </header>
      <main className="customer-main">
        <div className="customer-page-head">
          <div>
            <div className="customer-eyebrow">{eyebrow}</div>
            <h1>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </div>
          {right}
        </div>
        {children}
      </main>
    </div>
  );
}
