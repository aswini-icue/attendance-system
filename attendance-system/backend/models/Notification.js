const mongoose = require('mongoose');

// In-app alerts for the admin (e.g. late arrivals)
const notificationSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['late', 'info'], default: 'info' },
    message: { type: String, required: true },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    date: String, // YYYY-MM-DD
    read: { type: Boolean, default: false },
  },
  { timestamps: true }
);
notificationSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);
