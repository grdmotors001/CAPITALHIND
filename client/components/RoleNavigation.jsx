import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ProfileMenu from './ProfileMenu';
import ThemeToggle from './ThemeToggle';
import { clearCurrentUser, getCurrentUser } from '../utils/session';
import { clearAppUserToken } from '../utils/appUserAuth';
import { clearStaffToken } from '../utils/staffAuth';
import { clearDealerToken } from '../apps/dealer/api';
import { getStoredSidebarCollapsed, setSidebarCollapsed } from '../utils/theme';

const labels = {
  field_executive: 'Field Executive',
  tele_caller: 'Tele Caller',
  team_leader: 'Team Leader',
  do: 'Disbursement Officer',
  dealer: 'Dealer',
  cashier: 'Cashier',
  staff: 'Staff',
};

export default function RoleNavigation({ role, onLogout }) {
  const navigate = useNavigate();
  const title = labels[role] || 'Portal';
  const [collapsed, setCollapsed] = useState(getStoredSidebarCollapsed());

  const toggleCollapsed = () => {
    setCollapsed((c) => {
      const next = !c;
      setSidebarCollapsed(next);
      return next;
    });
  };

  const logout = () => {
    clearAppUserToken();
    clearStaffToken();
    try { clearDealerToken(); } catch (e) {}
    clearCurrentUser();
    if (onLogout) onLogout();
    navigate('/login', { replace: true });
  };

  const scrollTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  const items = [{ label: 'Dashboard', icon: '⌂', action: scrollTop }];
  if (role === 'team_leader') {
    [['top', 'Top Collector', '🏆'], ['loans', 'Loans', '▤'], ['collection', 'Collection', '◈'], ['repo', 'Vehicle Repo', '🚗'], ['calls', 'Call Report', '☎'], ['emi', 'Upcoming EMI', '₹'], ['ptp', 'Promise to Pay', '✓']]
      .forEach(([tab, label, icon]) => items.push({ label, icon, desktopOnly: true, action: () => navigate(`/app/team-leader?tab=${tab}`) }));
    items[0].action = () => navigate('/app/team-leader');
  }
  if (role === 'tele_caller') {
    items.push({ label: 'Top Collector', icon: '🏆', action: () => document.getElementById('leaderboard')?.scrollIntoView({ behavior: 'smooth' }) });
  }
  if (role === 'customer') {
    items.length = 0;
    const applyOnly = getCurrentUser()?.account_scope === 'apply_only';
    if (!applyOnly) items.push({ label: 'Dashboard', icon: '⌂', action: () => navigate('/app/customer-payment') });
    items.push({ label: 'Apply New Loan', icon: '＋', action: () => navigate('/app/customer-apply') });
    if (!applyOnly) {
      items.push({ label: 'Loan Schedule', icon: '🗓', action: () => navigate('/app/customer-payment/schedule') });
      items.push({ label: 'Loan Statement', icon: '▤', action: () => navigate('/app/customer-payment/statement') });
    }
  }
  const hasAttendance = !['dealer', 'customer'].includes(role);
  if (role === 'field_executive') {
    items.length = 0;
    [['fi', 'FI', '📋'], ['repo', 'Repo', '🚗'], ['emi', 'EMI Collection', '₹'], ['cash', 'Cash in Hand', '💵']]
      .forEach(([tab, label, icon]) => items.push({ label, icon, action: () => navigate(`/app/field-executive?tab=${tab}`) }));
  }

  if (hasAttendance) items.push({ label: 'My Attendance', icon: '🗓', action: () => navigate('/app/my-attendance') });

  return (
    <>
      <aside className={`role-side-nav${collapsed ? ' collapsed' : ''}`}>
        <button
          type="button"
          className="sidebar-collapse-btn"
          onClick={toggleCollapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? '›' : '‹'}
        </button>
        <div className="role-nav-brand">
          <img src="/logo.png" alt="Capital Hind Finance" />
          <div><strong>Capital Hind</strong><span>Finance</span></div>
        </div>
        <div className="role-nav-title">{title}</div>
        <nav>
          {items.map((item) => (
            <button key={item.label} type="button" onClick={item.action}>
              <span>{item.icon}</span><span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="role-nav-profile"><ProfileMenu compact /></div>
        <button className="role-nav-logout" type="button" onClick={logout}>
          <span>↪</span><span>Logout</span>
        </button>
        <ThemeToggle inline />
      </aside>

      {role !== 'field_executive' && (
        <nav className="role-bottom-nav">
          {items.filter((item) => !item.desktopOnly).slice(0, 5).map((item) => (
            <button key={item.label} type="button" onClick={item.action}>
              <span>{item.icon}</span><span>{item.label}</span>
            </button>
          ))}
          <button type="button" onClick={() => {
            const el = document.querySelector('.profile-trigger');
            if (el) el.click();
          }}>
            <span>◉</span><span>Profile</span>
          </button>
        </nav>
      )}
    </>
  );
}
