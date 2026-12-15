// node --test tests/aadhaar-crypto.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.AADHAAR_ENC_KEY = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';
const { encryptAadhaar, decryptAadhaar, aadhaarColumns, maskAadhaar } = await import('../lib/api/_lib/aadhaarCrypto.js');

test('round trip, ciphertext hides the number, random IV', () => {
  const a = encryptAadhaar('1234 5678 9012'), b = encryptAadhaar('123456789012');
  assert.equal(decryptAadhaar(a), '123456789012');
  assert.ok(!a.includes('123456789012'));
  assert.notEqual(a, b);
});
test('tampered or invalid input returns null', () => {
  const a = encryptAadhaar('123456789012');
  assert.equal(decryptAadhaar(a.slice(0, -4) + 'AAAA'), null);
  assert.equal(encryptAadhaar('12345'), null);
  assert.equal(decryptAadhaar(null), null);
});
test('columns: masked + enc', () => {
  const c = aadhaarColumns('123456789012');
  assert.equal(c.aadhaar_masked, 'XXXX-XXXX-9012');
  assert.equal(decryptAadhaar(c.aadhaar_enc), '123456789012');
  assert.equal(maskAadhaar(''), null);
});
