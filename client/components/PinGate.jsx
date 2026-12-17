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
      setError('Enter a 4-digit PIN.');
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
      onCancel('Too many wrong PINs. Please log in again.');
      return;
    }
    setError(`Wrong PIN. ${MAX_ATTEMPTS - next} attempts left.`);
  }

  async function handleCreate(e) {
    e.preventDefault();
    setError('');
    if (pin.length !== 4) {
      setError('PIN must be 4 digits.');
      return;
    }
    if (pin !== confirm) {
      setError('The two PINs do not match.');
      return;
    }
    setBusy(true);
    try {
      await setPin(identity, pin);
      onDone();
    } catch {
      setError('Could not save PIN. Skip and continue.');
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
        <p className="pin-sub">Enter your 4-digit PIN to continue.</p>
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
      <p className="pin-sub">After login on this device a 4-digit PIN will be required. You can skip it if you want.</p>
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
