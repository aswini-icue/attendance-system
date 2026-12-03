const mongoose = require('mongoose');

// Every entry / exit seen by the face-recognition cameras (and the result of acting on it)
const accessLogSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    date: { type: String, required: true }, // YYYY-MM-DD
    at: { type: Date, default: Date.now },
    direction: { type: String, enum: ['entry', 'exit'], required: true },
    camera: { type: String, default: 'Webcam' },
    distance: Number, // face match distance (lower = closer match)
    ok: { type: Boolean, default: true }, // false when the clock-in/out itself was refused
    message: String,
    confidence: Number, // 0-100 (100 - distance x 100)
    // Manual correction by HR: a wrong recognition is voided and its clock-in / clock-out undone
    voidedAt: Date,
    voidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    voidNote: String,
  },
  { timestamps: false }
);
accessLogSchema.index({ date: 1, at: -1 });

module.exports = mongoose.model('AccessLog', accessLogSchema);
