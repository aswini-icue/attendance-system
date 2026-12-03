const mongoose = require('mongoose');

// 'Permission' is hourly time off on one day (fromTime–toTime); the others are whole working days
const LEAVE_TYPES = ['Casual', 'Sick', 'Personal', 'Emergency', 'Unpaid', 'Permission', 'Other'];
const LEGACY_TYPES = ['Earned']; // still valid on old records, not offered for new ones

const leaveSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    leaveType: { type: String, enum: [...LEAVE_TYPES, ...LEGACY_TYPES], required: true },
    fromDate: { type: String, required: true }, // YYYY-MM-DD
    toDate: { type: String, required: true },
    days: { type: Number, required: true }, // 0 for Permission
    fromTime: { type: String, default: null }, // HH:MM, Permission only
    toTime: { type: String, default: null },
    hours: { type: Number, default: 0 },
    reason: { type: String, trim: true, default: '', maxlength: 500 }, // optional
    status: { type: String, enum: ['Pending', 'Approved', 'Rejected', 'Cancelled'], default: 'Pending' },
    adminComment: { type: String, trim: true, maxlength: 300, default: '' },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: Date,
  },
  { timestamps: true }
);

leaveSchema.index({ employee: 1, status: 1, fromDate: 1 });

module.exports = mongoose.model('Leave', leaveSchema);
module.exports.LEAVE_TYPES = LEAVE_TYPES;
