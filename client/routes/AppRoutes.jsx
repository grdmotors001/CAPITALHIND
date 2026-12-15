import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom';

import Login from '../pages/auth/Login';
import CustomerLogin from '../pages/auth/CustomerLogin';
import MyAttendance from '../pages/MyAttendance';
import RoleGuard from './RoleGuard';
import { ROLE_KEYS } from '../utils/roleRedirect';

import FieldExecutiveDashboard from '../apps/field-executive/Dashboard';
import TeleCallerDashboard from '../apps/tele-caller/Dashboard';
import DealerDashboard from '../apps/dealer/Dashboard';
import LoanApplicationForm from '../apps/dealer/LoanApplicationForm';
import CustomerPaymentDashboard from '../apps/customer-payment/Dashboard';
import CustomerApplyLoan from '../apps/customer-payment/ApplyLoan';
import CustomerLoanSchedule from '../apps/customer-payment/LoanSchedule';
import CustomerLoanStatement from '../apps/customer-payment/LoanStatement';
import AdminDashboard from '../apps/admin/AdminDashboard';
import DODashboard from '../apps/do/Dashboard';
import TeamLeaderDashboard from '../apps/team-leader/Dashboard';
import CashierDashboard from '../apps/cashier/Dashboard';
import StaffDashboard from '../apps/staff/Dashboard';


// WIREFRAME routing structure. RoleGuard checks logged-in user's role
// against `allow` and redirects to /login if it doesn't match.

function LegacyAccountingRedirect() {
  const { page } = useParams();
  return <Navigate to={`/app/admin/accounting/${page}`} replace />;
}

export default function AppRoutes() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/customer-login" element={<CustomerLogin />} />
        <Route path="/my-account" element={<CustomerLogin />} />
        <Route path="/" element={<Navigate to="/login" replace />} />

        {/* --- Role-based apps --- */}
        <Route
          path="/app/field-executive/*"
          element={
            <RoleGuard allow={[ROLE_KEYS.FIELD_EXECUTIVE, ROLE_KEYS.ADMIN]}>
              <FieldExecutiveDashboard />
            </RoleGuard>
          }
        />
        <Route
          path="/app/tele-caller/*"
          element={
            <RoleGuard allow={[ROLE_KEYS.TELE_CALLER, ROLE_KEYS.ADMIN]}>
              <TeleCallerDashboard />
            </RoleGuard>
          }
        />
        <Route
          path="/app/dealer/*"
          element={
            <RoleGuard allow={[ROLE_KEYS.DEALER, ROLE_KEYS.ADMIN]}>
              <Routes>
                <Route index element={<DealerDashboard />} />
                <Route path="new-application" element={<LoanApplicationForm />} />
              </Routes>
            </RoleGuard>
          }
        />
        <Route
          path="/app/customer-payment/*"
          element={
            <RoleGuard allow={[ROLE_KEYS.CUSTOMER, ROLE_KEYS.ADMIN]}>
              <Routes>
                <Route index element={<CustomerPaymentDashboard />} />
                <Route path="schedule" element={<CustomerLoanSchedule />} />
                <Route path="statement" element={<CustomerLoanStatement />} />
                <Route path="*" element={<CustomerPaymentDashboard />} />
              </Routes>
            </RoleGuard>
          }
        />

        <Route
          path="/app/customer-apply"
          element={
            <RoleGuard allow={[ROLE_KEYS.CUSTOMER]}>
              <CustomerApplyLoan />
            </RoleGuard>
          }
        />

        {/* --- Admin portal --- */}
        <Route
          path="/app/admin/*"
          element={
            <RoleGuard allow={[ROLE_KEYS.ADMIN]}>
              <AdminDashboard />
            </RoleGuard>
          }
        />

        {/* --- Team Leader portal --- */}
        <Route
          path="/app/team-leader/*"
          element={
            <RoleGuard allow={[ROLE_KEYS.TEAM_LEADER]}>
              <TeamLeaderDashboard />
            </RoleGuard>
          }
        />

        <Route path="/app/cashier/*" element={<RoleGuard allow={[ROLE_KEYS.CASHIER]}><CashierDashboard /></RoleGuard>} />
        <Route path="/app/staff/*" element={<RoleGuard allow={['staff']}><StaffDashboard /></RoleGuard>} />

        {/* --- My Attendance for every employee login that is not admin (admin has it in the admin portal) --- */}
        <Route
          path="/app/my-attendance"
          element={
            <RoleGuard allow={[ROLE_KEYS.FIELD_EXECUTIVE, ROLE_KEYS.TELE_CALLER, ROLE_KEYS.DO, ROLE_KEYS.TEAM_LEADER, ROLE_KEYS.CASHIER, ROLE_KEYS.STAFF, ROLE_KEYS.ADMIN]}>
              <MyAttendance />
            </RoleGuard>
          }
        />

        {/* --- Disbursement Officer (DO) portal --- */}
        <Route
          path="/app/do/*"
          element={
            <RoleGuard allow={[ROLE_KEYS.DO, ROLE_KEYS.ADMIN]}>
              <DODashboard />
            </RoleGuard>
          }
        />

        {/* --- Accounting & Finance now lives inside the admin portal (/app/admin/accounting/*); keep old links working --- */}
        <Route path="/app/accounting" element={<Navigate to="/app/admin/accounting" replace />} />
        <Route path="/app/accounting/:page" element={<LegacyAccountingRedirect />} />
      </Routes>
    </BrowserRouter>
  );
}
