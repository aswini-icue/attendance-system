const User = require('../models/User');
const Attendance = require('../models/Attendance');
const Leave = require('../models/Leave');
const AccessLog = require('../models/AccessLog');
const Notification = require('../models/Notification');
const asyncHandler = require('../utils/asyncHandler');
const HttpError = require('../utils/httpError');
const { isValidDateStr } = require('../utils/time');
const { encryptTemplates } = require('../utils/biometric');

const EDITABLE = ['name', 'email', 'employeeId', 'department', 'designation', 'reportingManager', 'phone', 'joinDate', 'status', 'salaryType', 'salary', 'workHours', 'shift', 'employmentType', 'photo', 'gender', 'dob', 'address'];
const PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function pick(body) {
  const data = {};
  for (const key of EDITABLE) if (body[key] !== undefined) data[key] = typeof body[key] === 'string' ? body[key].trim() : body[key];
  if (data.joinDate && !isValidDateStr(data.joinDate)) throw new HttpError(400, 'Join date must be YYYY-MM-DD');
  if (data.dob && !isValidDateStr(data.dob)) throw new HttpError(400, 'Date of birth must be YYYY-MM-DD');
  if (data.salary !== undefined) {
    data.salary = Number(data.salary) || 0;
    if (data.salary < 0) throw new HttpError(400, 'Salary cannot be negative');
  }
  if (data.workHours !== undefined) {
    data.workHours = Number(data.workHours);
    if (!Number.isFinite(data.workHours) || data.workHours < 0 || data.workHours > 24) throw new HttpError(400, 'Working hours must be between 0 and 24');
  }
  if (data.photo !== undefined && data.photo !== '' && (typeof data.photo !== 'string' || !PHOTO_RE.test(data.photo) || data.photo.length > 300000)) {
    throw new HttpError(400, 'Photo must be a JPEG/PNG/WebP image under ~200 KB');
  }
  if (body.bank && typeof body.bank === 'object') {
    const s = (v) => String(v ?? '').trim();
    const bank = { accountNumber: s(body.bank.accountNumber).replace(/\s/g, ''), ifsc: s(body.bank.ifsc).toUpperCase(), upi: s(body.bank.upi) };
    if (bank.accountNumber && !/^\d{9,18}$/.test(bank.accountNumber)) throw new HttpError(400, 'Bank account number must be 9–18 digits');
    if (bank.ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(bank.ifsc)) throw new HttpError(400, 'IFSC code must look like SBIN0001234');
    if (bank.upi && !/^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(bank.upi) && !/^[6-9]\d{9}$/.test(bank.upi)) throw new HttpError(400, 'Enter a valid UPI ID (name@bank) or 10-digit mobile number');
    data.bank = bank;
  }
  if (body.permissions && typeof body.permissions === 'object') {
    data.permissions = { kiosk: body.permissions.kiosk !== false, face: body.permissions.face !== false };
  }
  return data;
}

// GET /api/employees?q=&department=&status=&page=&limit=
exports.list = asyncHandler(async (req, res) => {
  const { q, department, status } = req.query;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(1000, Math.max(1, parseInt(req.query.limit, 10) || 10));

  const filter = { role: 'employee' };
  if (department) filter.department = department;
  if (status) filter.status = status;
  if (q) {
    const rx = new RegExp(escapeRegex(String(q).trim()), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { employeeId: rx }, { designation: rx }];
  }

  const [items, total] = await Promise.all([
    User.find(filter).select(req.query.photos === '1' ? '+photo' : '').sort({ name: 1 }).skip((page - 1) * limit).limit(limit),
    User.countDocuments(filter),
  ]);
  res.json({ items, total, page, pages: Math.ceil(total / limit) || 1 });
});

// GET /api/employees/departments
exports.departments = asyncHandler(async (_req, res) => {
  const list = await User.distinct('department', { role: 'employee', department: { $ne: '' } });
  res.json(list.sort());
});

// GET /api/employees/:id
exports.getOne = asyncHandler(async (req, res) => {
  const emp = await User.findOne({ _id: req.params.id, role: 'employee' }).select('+photo');
  if (!emp) throw new HttpError(404, 'Employee not found');
  res.json(emp);
});

// POST /api/employees
exports.create = asyncHandler(async (req, res) => {
  const data = pick(req.body);
  if (!data.employeeId) throw new HttpError(400, 'Employee ID is required');
  // Admin sets the login password; without one the employee gets a random, unknown password (no login)
  const password = req.body.password ? String(req.body.password) : require('crypto').randomBytes(24).toString('hex');
  if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
  const emp = new User({ ...data, password, role: 'employee' });
  await emp.setPin(req.body.pin || process.env.DEFAULT_KIOSK_PIN || '1234');
  await emp.save();
  res.status(201).json(emp);
});

// PUT /api/employees/:id
exports.update = asyncHandler(async (req, res) => {
  const emp = await User.findOne({ _id: req.params.id, role: 'employee' });
  if (!emp) throw new HttpError(404, 'Employee not found');
  Object.assign(emp, pick(req.body));
  // Biometric data minimisation: face templates are deleted when someone leaves (re-enrol if they return)
  if (emp.status === 'inactive') {
    emp.faceData = undefined;
    emp.faceEnrolledAt = undefined;
  }
  if (req.body.password) { // optional reset
    if (String(req.body.password).length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
    emp.password = String(req.body.password);
  }
  if (req.body.pin) await emp.setPin(req.body.pin); // optional kiosk PIN change
  await emp.save();
  res.json(emp);
});

// DELETE /api/employees/:id  (also removes the employee's attendance & leave history)
exports.remove = asyncHandler(async (req, res) => {
  const emp = await User.findOneAndDelete({ _id: req.params.id, role: 'employee' });
  if (!emp) throw new HttpError(404, 'Employee not found');
  await Promise.all([
    Attendance.deleteMany({ employee: emp._id }),
    Leave.deleteMany({ employee: emp._id }),
    AccessLog.deleteMany({ employee: emp._id }),
    Notification.deleteMany({ employee: emp._id }),
  ]);
  res.json({ message: 'Employee deleted' });
});

// PUT /api/employees/:id/face { descriptors: [[128 numbers], ...] }  (captured in the browser by face-api.js)
exports.enrollFace = asyncHandler(async (req, res) => {
  const list = req.body?.descriptors;
  if (!Array.isArray(list) || list.length < 1 || list.length > 10) throw new HttpError(400, 'Send 1 to 10 face samples');
  const ok = list.every((d) => Array.isArray(d) && d.length === 128 && d.every((n) => typeof n === 'number' && Number.isFinite(n)));
  if (!ok) throw new HttpError(400, 'Invalid face sample');
  // Optional face picture from the enrolment -> becomes the profile photo shown beside the name
  const photo = req.body?.photo;
  if (photo !== undefined && (typeof photo !== 'string' || !PHOTO_RE.test(photo) || photo.length > 300000)) {
    throw new HttpError(400, 'Photo must be a JPEG/PNG/WebP image under ~200 KB');
  }
  const emp = await User.findOne({ _id: req.params.id, role: 'employee' });
  if (!emp) throw new HttpError(404, 'Employee not found');
  if (photo) emp.photo = photo;
  emp.faceData = encryptTemplates(list);
  emp.faceEnrolledAt = new Date();
  await emp.save();
  res.json(emp);
});

// DELETE /api/employees/:id/face
exports.removeFace = asyncHandler(async (req, res) => {
  const emp = await User.findOneAndUpdate(
    { _id: req.params.id, role: 'employee' },
    { $unset: { faceData: 1, faceEnrolledAt: 1 } },
    { new: true }
  );
  if (!emp) throw new HttpError(404, 'Employee not found');
  res.json(emp);
});
