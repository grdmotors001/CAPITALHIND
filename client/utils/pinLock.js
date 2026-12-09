// Device-level PIN lock shown after a successful login.
// The PIN is never stored in plain text: PBKDF2(salt + pin) is kept in
// localStorage, per role+user, so it only protects this browser/device.

const PREFIX = 'chf_pin_v1:';
const ITERATIONS = 100000;

export function pinSupported() {
  try {
    return typeof window !== 'undefined' && !!window.crypto?.subtle && !!window.localStorage;
  } catch {
    return false;
  }
}

export function pinIdentity(role, user) {
  const id = user?.id || user?.phone || user?.email;
  return id ? `${role}:${id}` : null;
}

function toHex(buf) {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function derive(pin, saltHex) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(saltHex), iterations: ITERATIONS, hash: 'SHA-256' },
    key,
    256
  );
  return toHex(bits);
}

export function hasPin(identity) {
  return !!localStorage.getItem(PREFIX + identity);
}

export async function setPin(identity, pin) {
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await derive(pin, salt);
  localStorage.setItem(PREFIX + identity, JSON.stringify({ salt, hash }));
}

export async function verifyPin(identity, pin) {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFIX + identity) || 'null');
    if (!saved) return false;
    return (await derive(pin, saved.salt)) === saved.hash;
  } catch {
    return false;
  }
}

export function clearPin(identity) {
  localStorage.removeItem(PREFIX + identity);
}
