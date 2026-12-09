# HR module bridge (CHFPL -> GRD)

CHFPL admin portal > HR (header tabs: Dashboard, Employees, Attendance, Outlet Punches, Outlets,
Department, Off / Holiday, Salary). The page is GRD's HRAttendancePage; GRD keeps the HR data.

Browser -> `/api/hr/<path>` (CHFPL admin JWT) -> `backend/lib/api/hr/proxy.js` ->
`{GRD_API_BASE_URL}/{GRD_HR_BRIDGE_PREFIX}/<path>`  (default prefix `integration`), with headers
`X-GRD-BRIDGE-SECRET` (= CHFPL_GRD_BRIDGE_SECRET), `X-CHFPL-USER-ID`, `X-CHFPL-USER-NAME`.

So GRD must serve its existing HR routes under the bridge prefix and accept the bridge secret
instead of a GRD login token, e.g. `GET {GRD}/integration/hr/employees`. Routes used by the page:

GET  hr/employees, hr/attendance?month=&employee_id=, hr/salary?month=&employee_id=, hr/off-settings,
     hr/department-timings, hr/outlets, hr/punch-log?from=&to=, hr/punch-photo?id=
POST hr/employees, hr/employees/update, hr/employees/profile, hr/employees/login,
     hr/attendance/import, hr/attendance/recalc, hr/attendance/late-ok,
     hr/salary/process, hr/salary/adjust, hr/outlets/save,
     hr/department-timings, hr/department-timings/rename, hr/department-timings/delete

Answered inside CHFPL (not forwarded): `auth/me`, `users`.

GRD side (done in the GRD repo): `frontend/lib/server/chfpl-bridge.ts` + small edits in
`frontend/app/api/[...path]/route.ts` - `integration/hr/<x>` is mapped to the normal `hr/<x>` handlers with an
admin identity, only when the bridge secret matches; `integration/employee-attendance` serves CHFPL My Attendance.
