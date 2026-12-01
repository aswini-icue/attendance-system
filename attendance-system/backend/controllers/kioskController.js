// Device activation for Face Attendance (webcam / CCTV).
//
// Security model
//  - An admin activates the device once (email + password) -> long-lived device token.
//    The device token can ONLY call /api/kiosk/* (it is not a user session).
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const HttpError = require('../utils/httpError');

// POST /api/kiosk/activate { email, password }  (admin credentials)
exports.activate = asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) throw new HttpError(400, 'Admin email and password are required');
  const clean = String(email).toLowerCase().trim();
  // Admin-only access: only the configured admin account can activate devices
  const admin = clean === (process.env.ADMIN_EMAIL || '').toLowerCase().trim() ? await User.findOne({ email: clean, role: 'admin' }).select('+password') : null;
  if (!admin || !(await admin.comparePassword(String(password)))) throw new HttpError(401, 'Invalid admin credentials');
  if (admin.status !== 'active') throw new HttpError(403, 'Admin account is inactive');
  const token = jwt.sign({ kiosk: true, by: admin._id }, process.env.JWT_SECRET, {
    expiresIn: process.env.KIOSK_TOKEN_EXPIRES_IN || '90d',
  });
  res.json({ token, activatedBy: admin.name });
});

// Middleware: valid kiosk token required
exports.kioskAuth = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw new HttpError(401, 'Kiosk is not activated on this device');
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    throw new HttpError(401, 'Kiosk activation expired. Ask an admin to activate it again.');
  }
  if (!payload.kiosk) throw new HttpError(401, 'Not a kiosk token');
  const admin = await User.findOne({ _id: payload.by, role: 'admin', status: 'active' });
  if (!admin) throw new HttpError(401, 'The admin who activated this kiosk is no longer active');
  next();
});

// GET /api/kiosk/cameras/:id/ticket -> 60s token for one camera stream, so the long-lived device token never goes in a URL
exports.streamTicket = (req, res) => {
  res.json({ ticket: jwt.sign({ stream: req.params.id }, process.env.JWT_SECRET, { expiresIn: 60 }) });
};

// <img> can't send headers, so the stream checks ?ticket= (only when the stream opens)
exports.streamAuth = (req, _res, next) => {
  try {
    const p = jwt.verify(String(req.query.ticket || ''), process.env.JWT_SECRET);
    if (p.stream !== req.params.id) throw new Error('wrong camera');
  } catch {
    return next(new HttpError(401, 'Stream link expired, reload the page'));
  }
  next();
};
