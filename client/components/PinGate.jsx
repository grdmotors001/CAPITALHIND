import { useState } from 'react';
import { hasPin, setPin, verifyPin, clearPin } from '../utils/pinLock';

// Shown right after a successful login.
//  - PIN already set  -> ask for it ("Enter PIN")
//  - No PIN yet       -> "Create PIN" with a Skip option
// onDone()   -> continue into the app
// onCancel() -> too many wrong attempts, send user back to login

const MAX_ATTEMPTS = 5;

export default function PinGate({ identity, onDone, onCancel }) {
  const [mode, setMode] = useState(hasPin(identity) ? 'verify' : 'create');
  const [pin, setPinValue] = useState('');
  const [confirm, setConfirm] = useState('');
  const [attempts, setAttempts] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const digitsOnly = (v) => v.replace(/\D/g, '').slice(0, 4);

  async function handleVerify(e) {
    e.preventDefault();
    setError('');
    if (pin.length !== 4) {
      setError('4-digit PIN daalein.');
      return;
    }
    setBusy(true);
    const ok = await verifyPin(identity, pin);
    setBusy(false);
    if (ok) {
      onDone();
      return;
    }
    const next = attempts + 1;
    setAttempts(next);
    setPinValue('');
    if (next >= MAX_ATTEMPTS) {
      onCancel('Bahut zyada galat PIN. Dobara login karein.');
      return;
    }
    setError(`Galat PIN. ${MAX_ATTEMPTS - next} attempt baaki.`);
  }

  async function handleCreate(e) {
    e.preventDefault();
    setError('');
    if (pin.length !== 4) {
      setError('PIN 4 digits ka hona chahiye.');
      return;
    }
    if (pin !== confirm) {
      setError('Dono PIN match nahi kar rahe.');
      return;
    }
    setBusy(true);
    try {
      await setPin(identity, pin);
      onDone();
    } catch {
      setError('PIN save nahi ho paya. Skip karke aage badhein.');
    } finally {
      setBusy(false);
    }
  }

  function resetPin() {
    // User has just logged in with their password, so allow a PIN reset.
    clearPin(identity);
    setMode('create');
    setPinValue('');
    setConfirm('');
    setError('');
  }

  if (mode === 'verify') {
    return (
      <form onSubmit={handleVerify}>
        <h2 className="pin-title">Enter your PIN</h2>
        <p className="pin-sub">Aage badhne ke liye apna 4-digit PIN daalein.</p>
        {error && <p className="error-text">{error}</p>}
        <label htmlFor="pin-input">PIN</label>
        <div className="login-field">
          <span className="icon">🔑</span>
          <input
            id="pin-input"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            maxLength={4}
            value={pin}
            onChange={(e) => setPinValue(digitsOnly(e.target.value))}
            placeholder="••••"
          />
        </div>
        <div className="login-row-between">
          <span onClick={resetPin}>Forgot PIN? Reset</span>
        </div>
        <button type="submit" disabled={busy}>
          {busy ? 'Checking…' : '→ Unlock'}
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={handleCreate}>
      <h2 className="pin-title">Create PIN</h2>
      <p className="pin-sub">Is device par login ke baad 4-digit PIN lagega. Chahein to skip kar sakte hain.</p>
      {error && <p className="error-text">{error}</p>}
      <label htmlFor="pin-new">New PIN</label>
      <div className="login-field">
        <span className="icon">🔑</span>
        <input
          id="pin-new"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          maxLength={4}
          value={pin}
          onChange={(e) => setPinValue(digitsOnly(e.target.value))}
          placeholder="4-digit PIN"
        />
      </div>
      <label htmlFor="pin-confirm">Confirm PIN</label>
      <div className="login-field">
        <span className="icon">✅</span>
        <input
          id="pin-confirm"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={4}
          value={confirm}
          onChange={(e) => setConfirm(digitsOnly(e.target.value))}
          placeholder="Re-enter PIN"
        />
      </div>
      <button type="submit" disabled={busy}>
        {busy ? 'Saving…' : '→ Create PIN'}
      </button>
      <button type="button" className="pin-skip" onClick={() => onDone()} disabled={busy}>
        Skip for now
      </button>
    </form>
  );
}
