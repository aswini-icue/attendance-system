// Central place for company attendance rules.
// Defaults come from .env; values saved on the Settings page (MongoDB) override them.
let overrides = {};

function envDefaults() {
  return {
    company: process.env.COMPANY_NAME || 'Company',
    timezone: process.env.TIMEZONE || 'Asia/Kolkata',
    shifts: [
      {
        key: 'morning',
        label: 'Morning',
        start: process.env.MORNING_SHIFT_START || '09:00',
        end: process.env.MORNING_SHIFT_END || '13:00',
      },
      {
        key: 'afternoon',
        label: 'Afternoon',
        start: process.env.AFTERNOON_SHIFT_START || '15:00',
        end: process.env.AFTERNOON_SHIFT_END || '19:00',
      },
    ],
    // Clock-in opens this many minutes before each shift
    openEarlyMinutes: Number(process.env.CLOCK_IN_OPENS_MINUTES_BEFORE || 30),
    // Clock-in later than shift start + grace => Late
    lateGraceMinutes: Number(process.env.LATE_GRACE_MINUTES || 15),
    expectedDailyHours: Number(process.env.EXPECTED_DAILY_HOURS || 8),
    weeklyOffDays: (process.env.WEEKLY_OFF_DAYS ?? '0')
      .split(',')
      .map((d) => d.trim())
      .filter((d) => d !== '')
      .map(Number),
    professionalTax: Number(process.env.PROFESSIONAL_TAX || 200),
    professionalTaxThreshold: Number(process.env.PROFESSIONAL_TAX_THRESHOLD || 15000),
    // Default salary issued date: this day of the following month (1–28)
    salaryPayDay: 1,
    lateAlerts: true,
    // Face recognition: max descriptor distance that counts as a match (lower = stricter)
    faceMatchThreshold: 0.5,
    // Ignore the same person on the same camera for this long (stops instant in/out flapping)
    faceCooldownMinutes: 2,
    // CCTV cameras: [{ id, name, rtspUrl, mode: 'entry' | 'exit' | 'auto' }]
    cameras: [],
  };
}

function getSettings() {
  return { ...envDefaults(), ...overrides };
}

// Shape + validate an incoming settings object; throws { status: 400 } on bad input
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
function sanitize(input = {}) {
  const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
  const out = {};
  const num = (k, min, max) => {
    if (input[k] === undefined) return;
    const n = Number(input[k]);
    if (!Number.isFinite(n) || n < min || n > max) throw bad(`${k} must be between ${min} and ${max}`);
    out[k] = n;
  };
  if (input.company !== undefined) out.company = String(input.company).trim().slice(0, 100) || 'Company';
  if (input.timezone !== undefined) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: String(input.timezone) });
    } catch {
      throw bad('Unknown timezone');
    }
    out.timezone = String(input.timezone);
  }
  if (input.shifts !== undefined) {
    if (!Array.isArray(input.shifts) || input.shifts.length !== 2) throw bad('Exactly two shifts (morning, afternoon) are required');
    out.shifts = input.shifts.map((s, i) => {
      const def = envDefaults().shifts[i];
      if (!HHMM.test(s.start) || !HHMM.test(s.end) || s.start >= s.end) throw bad(`${def.label} shift: start must be before end (HH:MM)`);
      return { key: def.key, label: String(s.label || def.label).slice(0, 30), start: s.start, end: s.end };
    });
    if (out.shifts[0].end > out.shifts[1].start) throw bad('Morning shift must end before the afternoon shift starts');
  }
  num('openEarlyMinutes', 0, 180);
  num('lateGraceMinutes', 0, 120);
  num('expectedDailyHours', 1, 16);
  num('professionalTax', 0, 10000);
  num('professionalTaxThreshold', 0, 10000000);
  num('salaryPayDay', 1, 28);
  if (out.salaryPayDay !== undefined) out.salaryPayDay = Math.round(out.salaryPayDay);
  num('faceMatchThreshold', 0.3, 0.7);
  num('faceCooldownMinutes', 0, 60);
  if (input.weeklyOffDays !== undefined) {
    const days = [...new Set((input.weeklyOffDays || []).map(Number))];
    if (days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw bad('Weekly off days must be 0 (Sun) to 6 (Sat)');
    out.weeklyOffDays = days.sort();
  }
  if (input.lateAlerts !== undefined) out.lateAlerts = !!input.lateAlerts;
  if (input.cameras !== undefined) {
    if (!Array.isArray(input.cameras) || input.cameras.length > 20) throw bad('Up to 20 cameras');
    out.cameras = input.cameras.map((c, i) => {
      const rtspUrl = String(c.rtspUrl || '').trim();
      if (!/^rtsps?:\/\//i.test(rtspUrl)) throw bad(`Camera ${i + 1}: stream URL must start with rtsp://`);
      if (!['entry', 'exit', 'auto'].includes(c.mode)) throw bad(`Camera ${i + 1}: mode must be entry, exit or auto`);
      return { id: String(c.id || `cam${Date.now()}${i}`), name: String(c.name || `Camera ${i + 1}`).slice(0, 50), rtspUrl, mode: c.mode };
    });
  }
  return out;
}

// Called at startup and after saving on the Settings page
async function loadSettings() {
  const Setting = require('../models/Setting');
  const doc = await Setting.findOne({ key: 'app' }).lean();
  overrides = doc?.values || {};
}

async function saveSettings(input) {
  const Setting = require('../models/Setting');
  const values = { ...overrides, ...sanitize(input) };
  await Setting.findOneAndUpdate({ key: 'app' }, { values }, { upsert: true });
  overrides = values;
  return getSettings();
}

module.exports = { getSettings, loadSettings, saveSettings, sanitize };
