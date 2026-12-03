// Self-check: CCTV captures overtime.  Run: node check-cctv-ot.js  (needs local MongoDB; uses a throwaway DB)
const assert = require('assert');
const mongoose = require('mongoose');

// Both shifts already over: morning now-4h..now-3h, afternoon now-2h..now-1h (company timezone)
const hm = (h) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(Date.now() - h * 3600000);
Object.assign(process.env, {
  TIMEZONE: 'Asia/Kolkata', WEEKLY_OFF_DAYS: '', CLOCK_IN_OPENS_MINUTES_BEFORE: '0',
  MORNING_SHIFT_START: hm(4), MORNING_SHIFT_END: hm(3), AFTERNOON_SHIFT_START: hm(2), AFTERNOON_SHIFT_END: hm(1),
});
const Attendance = require('./models/Attendance');
const ops = require('./utils/attendanceOps');
const { syncRecord } = require('./utils/attendanceRules');
const { todayStr } = require('./utils/time');

(async () => {
  if (hm(0) < '05:00') return console.log('skipped: run after 05:00 so both test shifts fall on today');
  await mongoose.connect('mongodb://127.0.0.1:27017/attendance_check_cctv_ot');
  await mongoose.connection.dropDatabase();
  const ago = (h) => new Date(Date.now() - h * 3600000);
  const ot = async (u) => (await Attendance.findOne({ employee: u._id })).otMinutes;

  // 1. Worked both shifts, auto clocked-out at 19:00-equivalent, camera sees them leave 1h later => 60 min OT
  const a = { _id: new mongoose.Types.ObjectId(), name: 'Stayed late' };
  await Attendance.create({ employee: a._id, date: todayStr(), status: 'Present', source: 'cctv', sessions: [
    { shift: 'morning', in: ago(4), out: ago(3), auto: true }, { shift: 'afternoon', in: ago(2), out: ago(1), auto: true }] });
  assert.ok(ops.stayedLate(await Attendance.findOne({ employee: a._id })), 'should count as still inside');
  console.log(' ', await ops.cctvExit(a));
  assert.ok(Math.abs((await ot(a)) - 60) <= 3, 'late exit = 60 min OT');

  // 2. Seen again afterwards: entering now = overtime session, leaving closes it
  console.log(' ', await ops.cctvEntry(a));
  await Attendance.updateOne({ employee: a._id, 'sessions.shift': 'ot' }, { $set: { 'sessions.$.in': ago(0.5) } }); // pretend 30 min passed
  console.log(' ', await ops.cctvExit(a));
  assert.ok(Math.abs((await ot(a)) - 90) <= 3, 'late exit + OT session = 90 min');
  const otSes = (await Attendance.findOne({ employee: a._id })).sessions.find((s) => s.shift === 'ot');
  assert.equal(otSes.note, 'From CCTV', 'camera overtime is labelled');
  assert.ok(otSes.out, 'camera exit closes the overtime session');

  // 3. HR voids the late exit => back to shift end, OT from it gone
  const rec = await Attendance.findOne({ employee: a._id });
  Object.assign(rec.sessions.find((s) => s.shift === 'afternoon'), { out: null, reason: '', note: '' });
  syncRecord(rec);
  await rec.save();
  assert.ok(Math.abs((await ot(a)) - 30) <= 3, 'void removes late-exit OT only');

  // 4. Left on time (clocked out manually at shift end): camera seeing them later is not OT
  const b = { _id: new mongoose.Types.ObjectId(), name: 'On time' };
  await Attendance.create({ employee: b._id, date: todayStr(), status: 'Present', source: 'cctv', sessions: [
    { shift: 'morning', in: ago(4), out: ago(3) }, { shift: 'afternoon', in: ago(2), out: ago(1) }] });
  assert.equal(ops.stayedLate(await Attendance.findOne({ employee: b._id })), null);
  await assert.rejects(ops.cctvExit(b));

  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  console.log('cctv overtime check passed');
})().catch(async (e) => { console.error(e); await mongoose.disconnect(); process.exit(1); });
