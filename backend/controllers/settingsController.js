const asyncHandler = require('../utils/asyncHandler');
const { getSettings, saveSettings } = require('../config/settings');
const Notification = require('../models/Notification');

// GET /api/settings
exports.get = asyncHandler(async (_req, res) => {
  res.json(getSettings());
});

// PUT /api/settings  (partial update; validated in config/settings.sanitize)
exports.update = asyncHandler(async (req, res) => {
  res.json(await saveSettings(req.body || {}));
});

// GET /api/notifications -> latest 30 + unread count
exports.notifications = asyncHandler(async (_req, res) => {
  const [items, unread] = await Promise.all([
    Notification.find().sort({ createdAt: -1 }).limit(30).lean(),
    Notification.countDocuments({ read: false }),
  ]);
  res.json({ items, unread });
});

// POST /api/notifications/read-all
exports.readAll = asyncHandler(async (_req, res) => {
  await Notification.updateMany({ read: false }, { read: true });
  res.json({ ok: true });
});
