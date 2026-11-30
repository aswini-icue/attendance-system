const mongoose = require('mongoose');

// Payroll figures entered by HR for one employee and month; they replace the figures calculated from attendance
const payrollSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    month: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ }, // YYYY-MM
    salary: { type: Number, required: true, min: 0 },
    workingDays: { type: Number, required: true, min: 0 },
    presentDays: { type: Number, required: true, min: 0 },
    absentDays: { type: Number, required: true, min: 0 },
    leaveDays: { type: Number, required: true, min: 0 },
    lateDays: { type: Number, required: true, min: 0 },
    otHours: { type: Number, required: true, min: 0 },
    netSalary: { type: Number, required: true, min: 0 },
    issuedDate: { type: String, default: null }, // YYYY-MM-DD; null = not paid yet
    savedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

payrollSchema.index({ employee: 1, month: 1 }, { unique: true });

module.exports = mongoose.model('Payroll', payrollSchema);
