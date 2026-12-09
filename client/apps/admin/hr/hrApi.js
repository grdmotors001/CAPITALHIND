// get/post helpers used by the HR page. Everything goes to /api/hr/* (admin JWT);
// the server forwards HR data calls to GRD, which owns the HR data.
import { getAdminToken } from '../api';

async function request(method, path, body) {
  const token = getAdminToken();
  let res;
  try {
    res = await fetch('/api/hr' + path, {
      method,
      cache: 'no-store',
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Network error. Please check your connection.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    throw new Error(data.error || data.message || `Request failed (${res.status})`);
  }
  return data;
}

// 2nd argument ({noClientCache:true}) is accepted for compatibility - requests are never cached anyway.
export const get = (path) => request('GET', path);
export const post = (path, body) => request('POST', path, body === undefined ? {} : body);
