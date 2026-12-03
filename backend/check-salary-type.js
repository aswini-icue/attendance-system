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

  // Any wage the admin sets is used as-is: paise kept, no cap, zero allowed
  for (const [rate, gross] of [[812.75, 6095.63], [0, 0], [10000000, 75000000]]) {
    const u = mk('Daily', rate);
    await days(u);
    const p = await buildPayslip(u, ym);
    assert.equal(p.perDayRate, rate);
    assert.equal(p.gross, gross); // rate × 7.5, to the paisa
    assert.equal(p.netPay, Math.round((gross - p.totalDeductions) * 100) / 100); // big wages cross the professional-tax line
    assert.equal(p.earnings.reduce((a, e) => a + e[1], 0).toFixed(2), gross.toFixed(2));
  }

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
