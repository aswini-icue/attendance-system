const User = require('../models/User');

// Admin-only access: makes sure the ADMIN_EMAIL / ADMIN_PASSWORD account from .env exists
// and always matches .env (password is re-synced on every start).
async function ensureAdmin() {
  const email = (process.env.ADMIN_EMAIL || '').toLowerCase().trim();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) {
    console.warn('ADMIN_EMAIL/ADMIN_PASSWORD not set - nobody will be able to log in.');
    return;
  }

  let admin = await User.findOne({ email }).select('+password');
  if (!admin) {
    admin = new User({
      name: process.env.ADMIN_NAME || 'Administrator',
      email,
      designation: process.env.ADMIN_DESIGNATION || 'Administrator',
      salary: Number(process.env.ADMIN_SALARY || 0),
    });
    // Reuse the employee ID if an older admin account already holds it (unique index)
    if (!(await User.exists({ employeeId: process.env.ADMIN_EMPLOYEE_ID || 'ADM001' }))) {
      admin.employeeId = process.env.ADMIN_EMPLOYEE_ID || 'ADM001';
    }
    await admin.setPin(process.env.DEFAULT_KIOSK_PIN || '1234');
  }
  admin.role = 'admin';
  admin.status = 'active';
  if (admin.isNew || !(await admin.comparePassword(password))) admin.password = password;
  await admin.save();
  console.log(`Admin account ready: ${email}`);
}

module.exports = ensureAdmin;
