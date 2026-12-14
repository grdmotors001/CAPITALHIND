// Single entry point for every /api/* request.
//
// The old project ran 12 grouped Vercel functions (Hobby plan limit) plus a
// local-api.mjs for development. This file does the same URL -> handler mapping
// in one place, so Next.js builds exactly ONE serverless function for the API
// and the existing handlers in backend/api + backend/lib/api are used unchanged.
import adminHandler from '../backend/api/admin.js';
import miscHandler from '../backend/api/misc.js';
import dealerHandler from '../backend/api/dealer.js';
import doHandler from '../backend/api/do.js';
import cashierHandler from '../backend/api/cashier.js';
import fieldExecutiveHandler from '../backend/api/field-executive.js';
import grdHandler from '../backend/api/grd.js';
import hrHandler from '../backend/lib/api/hr/proxy.js';
import paymentHandler from '../backend/api/payment.js';
import grdSubmitLoanHandler from '../backend/api/grd-submit-loan.js';
import grdDealerLoansHandler from '../backend/api/grd-dealer-loans.js';
import workflowAvailableLoansHandler from '../backend/api/workflow/available-loans.js';
import workflowDeliveriesHandler from '../backend/api/workflow/deliveries.js';
import workflowSalesHandler from '../backend/api/workflow/sales.js';

// These groups are served by backend/api/misc.js, which expects "<group>/<rest>"
const MISC_GROUPS = new Set([
  'users',
  'staff',
  'customer',
  'collection',
  'team-leader',
  'tele-caller',
]);

const WORKFLOW_HANDLERS = {
  'available-loans': workflowAvailableLoansHandler,
  deliveries: workflowDeliveriesHandler,
  sales: workflowSalesHandler,
};

function resolve(segments) {
  const [group, ...rest] = segments;

  if (MISC_GROUPS.has(group)) {
    return { handler: miscHandler, path: [group, ...rest].join('/') };
  }

  switch (group) {
    case 'admin': {
      const path = rest.join('/');
      // legacy URL from the old PHP-style deployment
      return { handler: adminHandler, path: path === 'react-login.php' ? 'login' : path };
    }
    case 'dealer':
      return { handler: dealerHandler, path: rest.join('/') };
    case 'do':
      return { handler: doHandler, path: rest.join('/') };
    case 'cashier':
      return { handler: cashierHandler, path: rest.join('/') };
    case 'field-executive':
      return { handler: fieldExecutiveHandler, path: rest.join('/') };
    case 'payment':
      return { handler: paymentHandler, path: rest.join('/') };
    case 'grd':
      return { handler: grdHandler, path: rest.join('/') };
    case 'hr':
      return { handler: hrHandler, path: rest.join('/') };
    case 'grd-submit-loan':
      return { handler: grdSubmitLoanHandler, path: '' };
    case 'grd-dealer-loans':
      return { handler: grdDealerLoansHandler, path: '' };
    case 'workflow': {
      const handler = WORKFLOW_HANDLERS[rest[0]];
      return handler ? { handler, path: rest.slice(1).join('/') } : null;
    }
    default:
      return null;
  }
}

// Next's own body parser is switched off (see pages/api/[...path].js) because the
// KYC upload handlers read the raw multipart stream with formidable. So JSON /
// form / text bodies are read here, exactly like Vercel's runtime did, and
// multipart requests are left untouched.
async function readBody(req) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;

  const type = String(req.headers['content-type'] || '').toLowerCase();
  if (type.startsWith('multipart/')) return;

  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return;

  const buffer = Buffer.concat(chunks);

  if (type.includes('application/json') || type.includes('+json')) {
    try {
      req.body = JSON.parse(buffer.toString('utf8'));
    } catch {
      const err = new Error('Invalid JSON body');
      err.statusCode = 400;
      throw err;
    }
  } else if (type.includes('application/x-www-form-urlencoded')) {
    req.body = Object.fromEntries(new URLSearchParams(buffer.toString('utf8')));
  } else if (type.startsWith('text/')) {
    req.body = buffer.toString('utf8');
  } else {
    req.body = buffer;
  }
}

export async function routeApi(req, res) {
  try {
    const segments = []
      .concat(req.query?.path || [])
      .map(String)
      .filter(Boolean);

    const match = resolve(segments);

    if (!match) {
      return res.status(404).json({
        success: false,
        error: `API route not found: /api/${segments.join('/')}`,
      });
    }

    // Handlers read the sub-path from req.query.path, as they did on Vercel
    const query = { ...(req.query || {}), path: match.path };
    Object.defineProperty(req, 'query', { value: query, writable: true, configurable: true });

    await readBody(req);

    return await match.handler(req, res);
  } catch (error) {
    console.error('API ERROR:', error);
    if (!res.headersSent) {
      return res.status(error?.statusCode || 500).json({
        success: false,
        error: error?.message || 'Internal server error',
      });
    }
    res.end();
  }
}
