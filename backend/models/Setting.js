const mongoose = require('mongoose');

// Single document (key 'app') holding admin-edited settings that override .env defaults
const settingSchema = new mongoose.Schema(
  { key: { type: String, unique: true, required: true }, values: { type: mongoose.Schema.Types.Mixed, default: {} } },
  { timestamps: true, minimize: false }
);

module.exports = mongoose.model('Setting', settingSchema);
