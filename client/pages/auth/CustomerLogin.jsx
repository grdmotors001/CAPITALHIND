import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { getRedirectPathForRole } from '../../utils/roleRedirect';
import { requestCustomerOtp, verifyCustomerOtp } from '../../utils/customerAuth';
import { setCurrentUser } from '../../utils/session';
import { clearAppUserToken } from '../../utils/appUserAuth';
import Captcha from '../../components/Captcha';
import PinGate from '../../components/PinGate';
import { pinSupported, pinIdentity } from '../../utils/pinLock';

// Separate applicant / customer login: mobile number + WhatsApp OTP only.
// Staff / Dealer / Admin keep using /login (password).
const RESEND_SECONDS = 30;

export default function CustomerLogin() {
  const navigate = useNavigate();
  const [step, setStep] = useState('phone'); // 'phone' | 'code'
  const [phone, setPhone] = useState('');
  const [vehicle, setVehicle] = useState('');
  const [pan, setPan] = useState('');
  const [code, setCode] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);
  const [pinStage, setPinStage] = useState(null);
  const captchaRef = useRef(null);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setInterval(() => setResendIn((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [resendIn]);

  function finishLogin(role, user) {
    setCurrentUser({ id: user?.id, name: user?.full_name, phone: user?.phone, email: user?.email, role });
    navigate(getRedirectPathForRole(role));
  }

  function afterLogin(role, user) {
    const identity = pinSupported() ? pinIdentity(role, user) : null;
    if (identity) {
      setPinStage({ role, user, identity });
      return;
    }
    finishLogin(role, user);
  }

  function cancelPin(message) {
    clearAppUserToken();
    setPinStage(null);
    setCode('');
    setError(message || '');
  }

  async function handleSendOtp(e) {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!/^[6-9]\d{9}$/.test(phone)) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (!vehicle.trim() && !pan) {
      setError('Please enter either the vehicle number or the PAN number.');
      return;
    }
    if (pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) {
      setError('Please enter a valid PAN number (e.g. ABCDE1234F).');
      return;
    }
    if (step === 'phone' && !captchaRef.current?.validate()) {
      setError('Captcha is wrong. Enter the correct answer to the new captcha.');
      return;
    }
    setLoading(true);
    try {
      const res = await requestCustomerOtp(phone, vehicle, pan);
      setInfo(res.message || 'OTP has been sent.');
      setStep('code');
      setResendIn(RESEND_SECONDS);
    } catch (err) {
      setError(err.message || 'There was a problem sending the OTP.');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify(e) {
    e.preventDefault();
    setError('');
    if (code.length !== 6) {
      setError('Enter the 6-digit OTP.');
      return;
    }
    setLoading(true);
    try {
      const res = await verifyCustomerOtp(phone, code);
      afterLogin(res.role, res.user);
    } catch (err) {
      setError(err.message || 'OTP could not be verified.');
    } finally {
      setLoading(false);
    }
  }

  function changeNumber() {
    setStep('phone');
    setCode('');
    setError('');
    setInfo('');
  }

  return (
    <div className="login-screen">
      <div className="login-brand-panel">
        <div>
          <img src="/logo.png" alt="Capital Hind Finance" className="brand-logo" />
          <h1>
            Your Loan, <span className="accent">Your Account</span>
          </h1>
          <p>Check your loan details and EMI status anytime.</p>
          <div className="login-rule" />
        </div>
      </div>

      <div className="login-form-panel">
        <div className="login-card">
          <span className="login-badge">CUSTOMER · MY ACCOUNT</span>
          <h1>
            Welcome <span className="accent">Back!</span>
          </h1>
          <p className="subtitle">Enter the mobile number and the vehicle number or PAN (either one) — then log in with a WhatsApp OTP.</p>
          <div className="login-divider" />

          {pinStage ? (
            <PinGate identity={pinStage.identity} onDone={() => finishLogin(pinStage.role, pinStage.user)} onCancel={cancelPin} />
          ) : (
            <>
              {error && <p className="error-text">{error}</p>}
              {info && !error && <p className="otp-info">{info}</p>}

              {step === 'phone' ? (
                <form onSubmit={handleSendOtp}>
                  <label htmlFor="c-phone">Registered mobile number</label>
                  <div className="login-field">
                    <span className="icon">📱</span>
                    <input
                      id="c-phone"
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      placeholder="10-digit mobile number"
                      autoComplete="tel"
                    />
                  </div>
                  <label htmlFor="c-vehicle">Vehicle number</label>
                  <div className="login-field">
                    <span className="icon">🚗</span>
                    <input
                      id="c-vehicle"
                      type="text"
                      value={vehicle}
                      onChange={(e) => setVehicle(e.target.value.toUpperCase().replace(/[^A-Z0-9 -]/g, '').slice(0, 15))}
                      placeholder="e.g. DL10ER1697"
                      autoComplete="off"
                    />
                  </div>
                  <label htmlFor="c-pan">PAN number <span style={{fontWeight:400,opacity:.7}}>(vehicle or PAN — either one works)</span></label>
                  <div className="login-field">
                    <span className="icon">🪪</span>
                    <input
                      id="c-pan"
                      type="text"
                      value={pan}
                      onChange={(e) => setPan(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10))}
                      placeholder="ABCDE1234F"
                      autoComplete="off"
                    />
                  </div>
                  <Captcha ref={captchaRef} />
                  <button type="submit" disabled={loading}>
                    {loading ? 'Sending OTP…' : '→ Send OTP on WhatsApp'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerify}>
                  <label htmlFor="c-code">Enter the 6-digit OTP sent to {phone}</label>
                  <div className="login-field">
                    <span className="icon">🔑</span>
                    <input
                      id="c-code"
                      type="tel"
                      inputMode="numeric"
                      maxLength={6}
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="6-digit OTP"
                      autoComplete="one-time-code"
                    />
                  </div>
                  <div className="login-row-between">
                    <span onClick={changeNumber}>Change number</span>
                    {resendIn > 0 ? (
                      <span style={{ color: 'var(--ink-soft)', cursor: 'default' }}>Resend OTP in {resendIn}s</span>
                    ) : (
                      <span onClick={handleSendOtp}>Resend OTP</span>
                    )}
                  </div>
                  <button type="submit" disabled={loading}>
                    {loading ? 'Verifying…' : '→ Verify & Login'}
                  </button>
                </form>
              )}

              <p className="hint">Mobile number is required, and the vehicle number or PAN (either one) must match the loan record.</p>
              <p className="login-footnote">
                Staff / Dealer? <a href="/login">Log in here</a>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
