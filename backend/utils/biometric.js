// Biometric data protection: face templates (128-number descriptors, never photos) are stored
// encrypted with AES-256-GCM. Key: FACE_DATA_KEY in .env (64 hex chars); falls back to a key
// derived from JWT_SECRET so existing installs keep working.
const crypto = require('crypto');

let warned = false;
function key() {
  const hex = process.env.FACE_DATA_KEY || '';
  if (/^[0-9a-f]{64}$/i.test(hex)) return Buffer.from(hex, 'hex');
  if (!warned) {
    console.warn('FACE_DATA_KEY not set (64 hex chars) - deriving the face-data key from JWT_SECRET. Set FACE_DATA_KEY before enrolling faces.');
    warned = true;
  }
  return crypto.createHash('sha256').update(`face-data:${process.env.JWT_SECRET}`).digest();
}

// number[][] -> "v1.<iv>.<tag>.<ciphertext>" (base64url parts)
function encryptTemplates(descriptors) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(descriptors), 'utf8'), cipher.final()]);
  return ['v1', iv, cipher.getAuthTag(), ct].map((p) => (typeof p === 'string' ? p : p.toString('base64url'))).join('.');
}

// Returns null if the data is missing or cannot be decrypted (e.g. key changed)
function decryptTemplates(blob) {
  if (!blob) return null;
  try {
    const [v, iv, tag, ct] = blob.split('.');
    if (v !== 'v1') return null;
    const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8'));
  } catch {
    return null;
  }
}

module.exports = { encryptTemplates, decryptTemplates };

if (require.main === module) {
  const assert = require('assert');
  process.env.JWT_SECRET = 'test';
  const data = [[0.1, -0.2, 0.3], [1, 2, 3]];
  const blob = encryptTemplates(data);
  assert.deepStrictEqual(decryptTemplates(blob), data);
  assert.ok(!blob.includes('0.1'), 'ciphertext must not leak values');
  const tampered = blob.slice(0, -2) + (blob.endsWith('A') ? 'BB' : 'AA');
  assert.equal(decryptTemplates(tampered), null, 'tampering must be detected');
  assert.notEqual(encryptTemplates(data), blob, 'random IV per encryption');
  console.log('biometric self-check OK');
}
