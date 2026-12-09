import { forwardRef, useCallback, useImperativeHandle, useState } from 'react';

// Simple human-check captcha. Randomly shows one of:
//   - "125 + 45 = ?"            (evaluate the value)
//   - "Type the 3rd digit of 4 8 2 7 1 9"
// Usage:
//   const captchaRef = useRef(null);
//   <Captcha ref={captchaRef} />
//   if (!captchaRef.current.validate()) { ...show error... return; }
//   captchaRef.current.refresh();   // after a failed login, to get a new one

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th'];

function rand(max) {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0] % max;
  }
  return Math.floor(Math.random() * max);
}

function makeChallenge() {
  const kind = rand(3);
  if (kind === 0) {
    const a = 100 + rand(100);
    const b = 10 + rand(90);
    return { text: `${a} + ${b} = ?`, answer: String(a + b) };
  }
  if (kind === 1) {
    const a = 150 + rand(100);
    const b = 10 + rand(90);
    return { text: `${a} − ${b} = ?`, answer: String(a - b) };
  }
  const digits = Array.from({ length: 6 }, () => String(rand(10)));
  const pos = rand(digits.length);
  return {
    text: `Type the ${ORDINALS[pos]} digit of  ${digits.join(' ')}`,
    answer: digits[pos],
  };
}

const Captcha = forwardRef(function Captcha(_props, ref) {
  const [challenge, setChallenge] = useState(makeChallenge);
  const [value, setValue] = useState('');

  const refresh = useCallback(() => {
    setChallenge(makeChallenge());
    setValue('');
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      validate() {
        const ok = value.trim() === challenge.answer;
        if (!ok) refresh();
        return ok;
      },
      refresh,
    }),
    [value, challenge, refresh]
  );

  return (
    <div className="captcha-box">
      <label htmlFor="captcha-input">Security check</label>
      <div className="captcha-row">
        <div className="captcha-question" aria-live="polite">
          {challenge.text}
        </div>
        <button
          type="button"
          className="captcha-refresh"
          onClick={refresh}
          aria-label="New captcha"
          title="New captcha"
        >
          ↻
        </button>
      </div>
      <div className="login-field">
        <span className="icon">🧩</span>
        <input
          id="captcha-input"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value.replace(/[^\d-]/g, '').slice(0, 4))}
          placeholder="Your answer"
        />
      </div>
    </div>
  );
});

export default Captcha;
