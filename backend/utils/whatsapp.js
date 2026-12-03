// WhatsApp messages via Twilio's REST API (built-in fetch, no SDK).
// Unconfigured or failed sends are logged and swallowed: a message must never break the request that triggered it.

// '98765 43210' -> '+919876543210'; '+44 7700 900123' kept as is. Returns '' if unusable.
function toE164(phone, cc = process.env.DEFAULT_COUNTRY_CODE || '+91') {
  const raw = String(phone || '').trim();
  const digits = raw.replace(/\D/g, '');
  if (raw.startsWith('+')) return digits.length >= 8 ? `+${digits}` : '';
  if (raw.startsWith('00')) return digits.length >= 10 ? `+${digits.slice(2)}` : '';
  const local = digits.replace(/^0+/, ''); // drop trunk prefix: 09876543210 -> 9876543210
  return local.length >= 8 ? `${cc}${local}` : '';
}

async function sendWhatsApp(phone, body) {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_WHATSAPP_FROM: from } = process.env;
  if (!sid || !token || !from) return console.warn('[whatsapp] Twilio not configured, message skipped');
  const to = toE164(phone);
  if (!to) return console.warn('[whatsapp] no valid phone number, message skipped');
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}` },
      body: new URLSearchParams({ From: `whatsapp:${from.replace(/^whatsapp:/, '')}`, To: `whatsapp:${to}`, Body: body }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) console.error(`[whatsapp] send failed ${res.status}: ${(await res.text()).slice(0, 300)}`);
  } catch (err) {
    console.error('[whatsapp] send error:', err.message);
  }
}

module.exports = { sendWhatsApp, toE164 };

if (require.main === module) {
  const assert = require('assert');
  assert.strictEqual(toE164('98765 43210'), '+919876543210');
  assert.strictEqual(toE164('09876543210'), '+919876543210');
  assert.strictEqual(toE164('+44 7700 900123'), '+447700900123');
  assert.strictEqual(toE164('0044 7700 900123'), '+447700900123');
  assert.strictEqual(toE164(''), '');
  assert.strictEqual(toE164('123'), '');
  console.log('whatsapp self-check OK');
}
