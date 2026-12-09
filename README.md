# CAPITALHIND / CHFPL (Next.js)

Capital Hind Finance portal as ONE Next.js project: React UI + API routes + Supabase.
(Previously: Vite frontend + separate Vercel functions backend.)

## Run locally

```
npm install
copy your existing .env.local into this folder   (see .env.example for the variable names)
npm run dev          # http://localhost:3000  (UI and /api/* together, no second server)
```

Production build: `npm run build` then `npm start`.

## Layout

```
pages/
  [[...slug]].jsx     serves the React Router app (login + all role dashboards)
  api/[...path].js    every /api/* request -> server/api-router.js
  _app.jsx, _document.jsx
client/               React app (was frontend/src): apps/, pages/, routes/, components/, utils/
server/api-router.js  URL -> handler mapping (replaces local-api.mjs and vercel.json routes)
backend/
  api/                grouped dispatchers (admin.js, dealer.js, misc.js ...) - unchanged
  lib/api/            the actual handlers + _lib helpers - unchanged
  scripts/            seed-admin-user.js, seed-dealer-user.js   (npm run seed:admin / seed:dealer)
  supabase/           SQL migrations
  tests/              npm test
  docs/               old deployment notes
public/               icons, logos, manifest, CHF_Loan_Case_Import_Template.xlsx
```

## URLs

All existing URLs are unchanged: `/api/admin/*`, `/api/dealer/*`, `/api/users/*`, `/api/staff/*`,
`/api/customer/*`, `/api/collection/*`, `/api/team-leader/*`, `/api/tele-caller/*`, `/api/do/*`,
`/api/field-executive/*`, `/api/grd/*`, `/api/grd-submit-loan`, `/api/grd-dealer-loans`,
`/api/workflow/{available-loans,deliveries,sales}`, plus the legacy `/admin/react-login.php`
and `/api/admin/react-login.php`.

All API routes run as ONE serverless function (keeps the Vercel Hobby 12-function limit safe).

## Environment variables

Same names as before - see `.env.example`. Only change: the browser Google client id is read from
`NEXT_PUBLIC_GOOGLE_CLIENT_ID` (an existing `VITE_GOOGLE_CLIENT_ID` is still accepted).

## Deploy (Vercel)

Framework preset must be **Next.js**, root directory = repo root, no custom build/output directory.
Copy the same environment variables into the Vercel project.
