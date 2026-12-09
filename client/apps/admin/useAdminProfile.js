import { useEffect, useState } from 'react';
import { getCurrentUser } from '../../utils/session';
import { profileRequest, tokenForRole } from '../../components/ProfileMenu';

// Loads the logged-in admin's profile and stays in sync when ProfilePage saves.
export default function useAdminProfile() {
  const [profile, setProfile] = useState(getCurrentUser() || {});
  useEffect(() => {
    let live = true;
    profileRequest('GET', tokenForRole('admin'))
      .then(({ res, data }) => { if (live && res.ok && data.success) setProfile(data.profile || {}); })
      .catch(() => {});
    const onUpdated = (e) => setProfile((p) => ({ ...p, ...(e.detail || {}) }));
    window.addEventListener('chf-profile-updated', onUpdated);
    return () => { live = false; window.removeEventListener('chf-profile-updated', onUpdated); };
  }, []);
  return profile;
}
