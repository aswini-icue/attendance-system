const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Name is required'], trim: true, maxlength: 100 },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [8, 'Password must be at least 8 characters'],
      select: false,
    },
    role: { type: String, enum: ['admin', 'employee'], default: 'employee' },
    employeeId: { type: String, trim: true, uppercase: true, unique: true, sparse: true },
    department: { type: String, trim: true, default: '' },
    designation: { type: String, trim: true, default: '' }, // shown as "Job Role"
    reportingManager: { type: String, trim: true, maxlength: 100, default: '' },
    bank: {
      accountNumber: { type: String, trim: true, default: '' },
      ifsc: { type: String, trim: true, uppercase: true, default: '' },
      upi: { type: String, trim: true, default: '' }, // UPI ID or 10-digit mobile number
    },
    phone: { type: String, trim: true, default: '' },
    joinDate: { type: String, default: '' }, // YYYY-MM-DD
    gender: { type: String, enum: ['', 'Male', 'Female', 'Other'], default: '' },
    dob: { type: String, default: '' }, // date of birth, YYYY-MM-DD
    address: { type: String, trim: true, maxlength: 300, default: '' },
    salaryType: { type: String, enum: ['Monthly', 'Daily'], default: 'Monthly' },
    salary: { type: Number, min: 0, default: 0 }, // INR: gross per month (Monthly) or wage per day worked (Daily)
    workHours: { type: Number, min: [0, 'Working hours cannot be negative'], max: [24, 'Working hours cannot exceed 24'], default: 8 }, // expected hours per day
    shift: { type: String, enum: ['full', 'morning', 'afternoon'], default: 'full' }, // assigned shift (display / HR info)
    employmentType: { type: String, enum: ['Full-time', 'Part-time', 'Contract', 'Intern', 'Probation'], default: 'Full-time' },
    // Profile photo: small JPEG data URL (~320px). Its face is also enrolled for CCTV recognition.
    photo: { type: String, default: '', maxlength: 300000, select: false },
    pinHash: { type: String, select: false }, // 4-digit Attendance Kiosk PIN (bcrypt hash)
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    // Face recognition: 128-number face templates (from the profile photo and/or webcam enrolment), AES-256-GCM encrypted (utils/biometric.js)
    faceData: { type: String, select: false },
    faceEnrolledAt: Date,
    // Which attendance methods this person may use (login itself is admin-only)
    permissions: {
      kiosk: { type: Boolean, default: true }, // PIN at the Attendance Kiosk
      face: { type: Boolean, default: true }, // face recognition cameras
    },
    lastLoginAt: Date,
  },
  { timestamps: true }
);

userSchema.index({ role: 1, status: 1, department: 1 });

userSchema.pre('save', async function hashPassword(next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

// Kiosk PIN: exactly 4 digits, stored hashed
userSchema.methods.setPin = async function setPin(pin) {
  if (!/^\d{4}$/.test(String(pin))) {
    const err = new Error('Kiosk PIN must be exactly 4 digits');
    err.status = 400;
    throw err;
  }
  this.pinHash = await bcrypt.hash(String(pin), 10);
};
userSchema.methods.comparePin = function comparePin(pin) {
  return this.pinHash ? bcrypt.compare(String(pin), this.pinHash) : Promise.resolve(false);
};

userSchema.set('toJSON', {
  transform(_doc, ret) {
    delete ret.password;
    ret.hasPin = !!ret.pinHash;
    delete ret.pinHash;
    delete ret.faceData;
    ret.hasFace = !!ret.faceEnrolledAt;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('User', userSchema);
