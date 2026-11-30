// Self-check: Monthly vs Daily salary.  Run: node check-salary-type.js  (needs local MongoDB; uses a throwaway DB)
const assert = require('assert');
const mongoose = require('mongoose');
process.env.WEEKLY_OFF_DAYS = '0';
process.env.PROFESSIONAL_TAX_THRESHOLD = '999999'; // keep tax out of the numbers
const Attendance = require('./models/Attendance');
const { buildPayslip } = require('./controllers/workspaceController');

(async () => {
  await mongoose.connect('mongodb://127.0.0.1:27017/attendance_check_salary');
  await mongoose.connection.dropDatabase();
  const ym = '2026-10'; // October 2026: 31 days, 4 Sundays => 27 working days
  const mk = (salaryType, salary) => ({ _id: new mongoose.Types.ObjectId(), salaryType, salary, name: salaryType });
  const days = async (u) => {
    const st = { 1: 'Present', 2: 'Late', 3: 'Half-day', 5: 'Absent' }; // + 6..10 Present => 7 present/late, 1 half, 1 absent
    for (const d of [1, 2, 3, 5, 6, 7, 8, 9, 10]) {
      await Attendance.create({ employee: u._id, date: `${ym}-${String(d).padStart(2, '0')}`, status: st[d] || 'Present', source: 'admin' });
    }
  };

  const daily = mk('Daily', 600);
  await days(daily);
  const d = await buildPayslip(daily, ym);
  assert.equal(d.paidDays, 7.5); // 7 full days + ½
  assert.equal(d.gross, 4500); // 600 × 7.5
  assert.equal(d.lopDays, 0);
  assert.equal(d.netPay, 4500);

  const monthly = mk('Monthly', 27000);
  await days(monthly);
  const m = await buildPayslip(monthly, ym);
  assert.equal(m.workingDays, 27);
  assert.equal(m.gross, 27000);
  assert.equal(m.lopDays, 1.5); // 1 absent + ½ half day (unmarked days are not LOP)
  assert.equal(m.netPay, 27000 - 1500);

  const legacy = await buildPayslip(mk(undefined, 27000), ym); // employees saved before salaryType existed
  assert.equal(legacy.salaryType, 'Monthly');

  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  console.log('salary type check passed');
})().catch(async (e) => { console.error(e); await mongoose.disconnect(); process.exit(1); });
