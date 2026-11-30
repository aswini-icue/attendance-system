// Self-service attendance actions shared by "My Workspace" and the Attendance Kiosk:
// today's state, clock in / out, start / stop overtime.
const Attendance = require('../models/Attendance');
const Leave = require('../models/Leave');
const Holiday = require('../models/Holiday');
const Notification = require('../models/Notification');
const HttpError = require('./httpError');
const { getSettings } = require('../config/settings');
const { shiftOf, isReg, shiftBounds, shiftAt, syncRecord, dayPhase, minutesBetween } = require('./attendanceRules');
const { todayStr, isWeeklyOff } = require('./time');

const OT_REASONS = ['Worked extra time (overtime)', 'Leaving early', 'Forgot to clock out', 'Site / client visit', 'Other'];
const hhmm = (d) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: getSettings().timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(d));

async function loadDay(user) {
  const date = todayStr();
  const [record, leave, holiday] = await Promise.all([
    Attendance.findOne({ employee: user._id, date }),
    Leave.findOne({ employee: user._id, status: 'Approved', fromDate: { $lte: date }, toDate: { $gte: date } }),
    Holiday.findOne({ date }),
  ]);
  const dayOff = !!holiday || isWeeklyOff(date);
  return { date, record, leave, holiday, dayOff };
}

// Why overtime can't be started right now (null when it can)
function otBlocker(day, now = new Date()) {
  const { record, leave, dayOff, date } = day;
  if (record && record.source === 'admin' && record.sessions.length === 0) return 'Attendance for today was already recorded by HR';
  const sessions = record?.sessions || [];
  if (sessions.some((s) => !isReg(s) && !s.out)) return 'Overtime is already running';
  if (sessions.some((s) => isReg(s) && !s.out)) return 'You are on a shift right now. Clock out first, or use “Record out time”';
  const inShift = shiftAt(date, now);
  if (inShift && !dayOff && !leave && record?.status !== 'Leave') {
    return `Overtime can be started outside shift hours (now inside the ${inShift.label.toLowerCase()} shift ${inShift.start}–${inShift.end})`;
  }
  return null;
}

async function todayState(user) {
  const day = await loadDay(user);
  const { date, record, leave, holiday, dayOff } = day;
  const now = new Date();
  if (record && syncRecord(record, now, { dayOff })) await record.save();

  const otRunning = record?.sessions.find((s) => !isReg(s) && !s.out) || null;
  let phase;
  if (holiday) phase = { phase: 'holiday', note: holiday.name };
  else if (record && record.source === 'admin' && record.sessions.length === 0) phase = { phase: 'admin' };
  else if (record?.status === 'Leave' || leave) phase = { phase: 'leave' };
  else phase = dayPhase(record, date, now);
  phase.ot = otRunning;

  const s = getSettings();
  return {
    date,
    serverTime: now,
    record,
    phase,
    shifts: s.shifts.map((sh) => {
      const b = shiftBounds(date, sh);
      return { ...sh, startAt: b.start, endAt: b.end, opensAt: b.opensAt };
    }),
    weeklyOff: isWeeklyOff(date),
    expectedHours: dayOff ? 0 : s.expectedDailyHours,
    lateGraceMinutes: s.lateGraceMinutes,
    otReasons: OT_REASONS,
    otBlocked: otBlocker(day, now),
  };
}

// Late arrival alert for the admin: clock-in after shift start + grace minutes
async function lateAlert(user, date, shiftKey, now) {
  const s = getSettings();
  if (!s.lateAlerts) return;
  const sh = shiftOf(shiftKey);
  const minsLate = Math.round((now - shiftBounds(date, sh).start) / 60000);
  if (minsLate <= s.lateGraceMinutes) return;
  await Notification.create({
    type: 'late',
    employee: user._id,
    date,
    message: `${user.name} arrived ${minsLate} min late for the ${sh.label.toLowerCase()} shift (in at ${hhmm(now)}, starts ${sh.start})`,
  });
}

async function clockIn(user, { source = 'self' } = {}) {
  const state = await todayState(user);
  if (state.phase.phase !== 'clockable') {
    const msg = {
      open: 'You are already clocked in',
      holiday: 'Today is a holiday. Use OT to log overtime',
      leave: 'You are on approved leave today',
      admin: 'Your attendance for today was already recorded by HR',
    }[state.phase.phase];
    throw new HttpError(400, msg || 'Clock in is not open right now');
  }
  const now = new Date();
  const shift = state.phase.shift;
  let record = state.record;
  if (!record) record = new Attendance({ employee: user._id, date: state.date, status: 'Present', source, sessions: [] });
  let extra = '';
  const ot = record.sessions.find((s) => !isReg(s) && !s.out);
  if (ot) {
    ot.out = now;
    extra = ' · overtime stopped';
  }
  record.sessions.push({ shift, in: now });
  syncRecord(record, now);
  await record.save();
  await lateAlert(user, state.date, shift, now);
  return `Clocked in at ${hhmm(now)} for the ${shiftOf(shift).label.toLowerCase()} shift${record.status === 'Late' ? ' (late)' : ''}${extra}`;
}

async function clockOut(user) {
  const { record, dayOff } = await loadDay(user);
  const open = record?.sessions.find((s) => isReg(s) && !s.out);
  if (!open) throw new HttpError(400, 'You are not clocked in to a shift');
  const now = new Date();
  open.out = now;
  syncRecord(record, now, { dayOff });
  await record.save();
  return `Clocked out at ${hhmm(now)}`;
}

async function otStart(user, { source = 'self' } = {}) {
  const day = await loadDay(user);
  const reason = otBlocker(day);
  if (reason) throw new HttpError(400, reason);
  const now = new Date();
  let { record } = day;
  if (!record) record = new Attendance({ employee: user._id, date: day.date, status: 'Present', source, sessions: [] });
  record.sessions.push({ shift: 'ot', in: now, note: source === 'cctv' ? 'From CCTV' : '' });
  syncRecord(record, now, { dayOff: day.dayOff });
  await record.save();
  return `Overtime started at ${hhmm(now)}`;
}

async function otStop(user) {
  const { record, dayOff } = await loadDay(user);
  const ot = record?.sessions.find((s) => !isReg(s) && !s.out);
  if (!ot) throw new HttpError(400, 'No overtime is running');
  const now = new Date();
  ot.out = now;
  syncRecord(record, now, { dayOff });
  await record.save();
  const mins = Math.max(0, Math.round((now - ot.in) / 60000));
  return `Overtime stopped at ${hhmm(now)} · ${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m recorded`;
}

// --- CCTV (face camera) events: same rules, but overtime is captured automatically ---

// The regular shift that was auto-closed at shift end and is the latest thing that happened today:
// the person stayed on after the shift, so the camera seeing them leave gives the real out time.
function stayedLate(record, now = new Date()) {
  const sessions = record?.sessions || [];
  if (!sessions.length || sessions.some((s) => !s.out)) return null;
  const last = [...sessions].sort((a, b) => new Date(a.in) - new Date(b.in)).at(-1);
  return isReg(last) && last.auto && now > last.out ? last : null;
}

async function cctvEntry(user) {
  const day = await loadDay(user);
  const phase = day.holiday ? 'holiday' : dayPhase(day.record, day.date).phase;
  // After the last shift, or on a holiday: coming in means overtime
  if (phase === 'done' || phase === 'holiday') return otStart(user, { source: 'cctv' });
  return clockIn(user, { source: 'cctv' });
}

async function cctvExit(user) {
  const { record, dayOff } = await loadDay(user);
  const sessions = record?.sessions || [];
  if (sessions.some((s) => isReg(s) && !s.out)) return clockOut(user);
  if (sessions.some((s) => !isReg(s) && !s.out)) return otStop(user);
  const late = stayedLate(record);
  if (!late) throw new HttpError(400, 'You are not clocked in to a shift');
  const now = new Date();
  Object.assign(late, { out: now, auto: false, reason: OT_REASONS[0], note: 'Out time from CCTV' });
  syncRecord(record, now, { dayOff });
  await record.save();
  const ot = minutesBetween(shiftBounds(record.date, shiftOf(late.shift)).end, now);
  return `Left at ${hhmm(now)} · +${Math.floor(ot / 60)}h ${String(ot % 60).padStart(2, '0')}m overtime`;
}

module.exports = { OT_REASONS, todayState, clockIn, clockOut, otStart, otStop, loadDay, stayedLate, cctvEntry, cctvExit };
