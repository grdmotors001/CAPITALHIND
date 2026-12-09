import { useEffect, useMemo, useRef, useState } from 'react';
import { getCurrentUser, setCurrentUser } from '../../utils/session';
import { changePasswordRequest, profileRequest, resizePhoto, tokenForRole } from '../../components/ProfileMenu';

const EMPTY = { full_name: '', phone: '', dob: '', address: '', father_name: '', email: '', profile_photo: '' };

function toForm(p = {}) {
  return {
    full_name: p.full_name || '',
    phone: p.phone || '',
    dob: p.dob || '',
    address: p.address || '',
    father_name: p.father_name || '',
    email: p.email || '',
    profile_photo: p.profile_photo || '',
  };
}

export default function ProfilePage() {
  const [profile, setProfile] = useState(getCurrentUser() || {});
  const [form, setForm] = useState(EMPTY);
  const [saved, setSaved] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const fileRef = useRef(null);
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwNotice, setPwNotice] = useState('');

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { res, data } = await profileRequest('GET', tokenForRole('admin'));
        if (!res.ok || !data.success) throw new Error(data.error || 'Could not load profile');
        if (!live) return;
        setProfile(data.profile || {});
        setForm(toForm(data.profile));
        setSaved(toForm(data.profile));
      } catch (e) {
        if (live) setError(e.message || 'Could not load profile');
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => { live = false; };
  }, []);

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(saved), [form, saved]);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const name = form.full_name || profile.full_name || profile.name || 'Administrator';
  const initial = name.trim().charAt(0).toUpperCase() || 'A';

  async function choosePhoto(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Please choose an image file (JPG or PNG).'); return; }
    try {
      const photo = await resizePhoto(file);
      setForm((f) => ({ ...f, profile_photo: photo }));
      setError(''); setNotice('');
    } catch (err) { setError(err.message || 'Could not process this photo.'); }
  }

  async function save(e) {
    e.preventDefault();
    setError(''); setNotice('');
    if (!/^[0-9]{7,15}$/.test(form.phone)) { setError('Enter a valid mobile number (digits only).'); return; }
    setSaving(true);
    try {
      const { res, data } = await profileRequest('PATCH', tokenForRole('admin'), { ...form, current_phone: profile.phone || '' });
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not save profile');
      const next = data.profile || {};
      setProfile(next);
      setForm(toForm(next));
      setSaved(toForm(next));
      setCurrentUser({ ...(getCurrentUser() || {}), ...next, name: next.full_name, role: 'admin' });
      window.dispatchEvent(new CustomEvent('chf-profile-updated', { detail: next }));
      setNotice('Profile saved.');
    } catch (err) {
      setError(err.message || 'Could not save profile');
    } finally {
      setSaving(false);
    }
  }

  async function changePassword(e) {
    e.preventDefault();
    setPwError(''); setPwNotice('');
    if (pw.next.length < 8) { setPwError('New password must be at least 8 characters.'); return; }
    if (pw.next !== pw.confirm) { setPwError('New password and confirmation do not match.'); return; }
    setPwSaving(true);
    try {
      const { res, data } = await changePasswordRequest(tokenForRole('admin'), pw.current, pw.next);
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not change password');
      setPw({ current: '', next: '', confirm: '' });
      setPwNotice('Password changed. Use the new password next time you log in.');
    } catch (err) {
      setPwError(err.message || 'Could not change password');
    } finally {
      setPwSaving(false);
    }
  }

  return (
    <div className="admin-page">
      <div className="admin-page-head">
        <div>
          <h1>My Profile</h1>
          <p>Update your photo and contact details. Changes show across the portal after you save.</p>
        </div>
      </div>

      {error && <div className="admin-alert error">⚠ {error}</div>}
      {notice && <div className="admin-alert success">✓ {notice}</div>}

      {loading ? <div className="admin-card pp-loading">Loading your profile…</div> : (
        <form className="pp-layout" onSubmit={save}>
          <section className="admin-card pp-identity">
            <div className="pp-avatar">
              {form.profile_photo ? <img src={form.profile_photo} alt="Your profile" /> : <span>{initial}</span>}
            </div>
            <strong>{name}</strong>
            <small>Administrator</small>
            <input ref={fileRef} type="file" accept="image/*" onChange={choosePhoto} hidden />
            <div className="pp-photo-actions">
              <button type="button" className="admin-btn secondary small" onClick={() => fileRef.current?.click()}>
                {form.profile_photo ? 'Change photo' : 'Upload photo'}
              </button>
              {form.profile_photo && (
                <button type="button" className="admin-btn secondary small" onClick={() => setForm((f) => ({ ...f, profile_photo: '' }))}>
                  Remove
                </button>
              )}
            </div>
            <p>JPG or PNG. Large photos are resized automatically.</p>
          </section>

          <section className="admin-card pp-form">
            <div className="admin-card-title"><div><h2>Personal details</h2><span>Mobile number is used for your account and must be unique.</span></div></div>
            <div className="pp-grid">
              <div>
                <label htmlFor="pp-name">Full name</label>
                <input id="pp-name" value={form.full_name} onChange={set('full_name')} required />
              </div>
              <div>
                <label htmlFor="pp-phone">Mobile number</label>
                <input id="pp-phone" inputMode="numeric" value={form.phone} required placeholder="10-digit mobile number"
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value.replace(/\D/g, '').slice(0, 15) }))} />
              </div>
              <div>
                <label htmlFor="pp-dob">Date of birth</label>
                <input id="pp-dob" type="date" max={new Date().toISOString().slice(0, 10)} value={form.dob} onChange={set('dob')} />
              </div>
              <div>
                <label htmlFor="pp-father">Father's name</label>
                <input id="pp-father" value={form.father_name} onChange={set('father_name')} />
              </div>
              <div className="pp-full">
                <label htmlFor="pp-email">Email</label>
                <input id="pp-email" type="email" value={form.email} onChange={set('email')} placeholder="name@example.com" />
              </div>
              <div className="pp-full">
                <label htmlFor="pp-address">Address</label>
                <textarea id="pp-address" rows="3" value={form.address} onChange={set('address')} placeholder="House no., street, city, state, PIN" />
              </div>
            </div>
            <div className="pp-actions">
              <button type="button" className="admin-btn secondary" disabled={!dirty || saving} onClick={() => { setForm(saved); setError(''); setNotice(''); }}>Discard changes</button>
              <button type="submit" className="admin-btn" disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save changes'}</button>
            </div>
          </section>
        </form>
      )}

      {!loading && (
        <form className="admin-card pp-security" onSubmit={changePassword}>
          <div className="admin-card-title"><div><h2>Change password</h2><span>Use at least 8 characters. You stay logged in after changing it.</span></div></div>
          {pwError && <div className="admin-alert error pp-inline-alert">⚠ {pwError}</div>}
          {pwNotice && <div className="admin-alert success pp-inline-alert">✓ {pwNotice}</div>}
          <div className="pp-grid pp-grid-3">
            <div>
              <label htmlFor="pw-current">Current password</label>
              <input id="pw-current" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required />
            </div>
            <div>
              <label htmlFor="pw-next">New password</label>
              <input id="pw-next" type="password" autoComplete="new-password" minLength="8" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required />
            </div>
            <div>
              <label htmlFor="pw-confirm">Confirm new password</label>
              <input id="pw-confirm" type="password" autoComplete="new-password" minLength="8" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} required />
            </div>
          </div>
          <div className="pp-actions">
            <button type="submit" className="admin-btn" disabled={pwSaving}>{pwSaving ? 'Changing…' : 'Change password'}</button>
          </div>
        </form>
      )}
    </div>
  );
}
