import { getStaffToken } from '../../utils/staffAuth';

async function request(path, options = {}) {
  const res = await fetch(`/api/staff/${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getStaffToken()}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new Error(data.error || 'Request failed');
  return data;
}

export const listStaffTvr = () => request('list-tvr');
export const submitStaffTvr = (payload) => request('submit-tvr', { method: 'POST', body: JSON.stringify(payload) });
