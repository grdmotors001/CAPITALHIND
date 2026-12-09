// HR module tabs - shared by the header tab bar (AdminHeader) and the HR page.
export const HR_TABS = [
  ['dashboard', 'Dashboard'],
  ['employees', 'Employees'],
  ['attendance', 'Attendance'],
  ['punches', 'Outlet Punches'],
  ['outlets', 'Outlets'],
  ['timing', 'Department'],
  ['offs', 'Off / Holiday'],
  ['salary', 'Salary'],
];
export const HR_TAB_KEYS = HR_TABS.map(([k]) => k);
export const HR_BASE = '/app/admin/hr';
