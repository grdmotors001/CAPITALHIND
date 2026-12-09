import { Link } from 'react-router-dom';
import AttendanceView from '../components/AttendanceView';
import { getCurrentUser } from '../utils/session';
import { getRedirectPathForRole } from '../utils/roleRedirect';

// Standalone "My Attendance" page for every non-admin login (admin has it inside the admin portal).
export default function MyAttendance() {
  const back = getRedirectPathForRole(getCurrentUser()?.role);
  return (
    <div className="att-standalone">
      <header className="att-standalone-head">
        <Link to={back} className="admin-btn secondary small">‹ Back</Link>
        <h1>My Attendance</h1>
      </header>
      <AttendanceView />
    </div>
  );
}
