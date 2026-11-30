// Vercel serverless entry: the same Express app as backend/server.js, without app.listen or timers.
const app = require('../backend/app');
const connectDB = require('../backend/config/db');
const ensureAdmin = require('../backend/utils/ensureAdmin');
const { loadSettings } = require('../backend/config/settings');
const { runAutoClockOut } = require('../backend/utils/autoClockOut');
const { purgeOldLogs } = require('../backend/controllers/faceController');

let ready = null;
let lastClockOut = 0;

module.exports = async (req, res) => {
  try {
    // Connect once per warm instance; retry on the next request if it failed.
    ready ||= connectDB()
      .then(ensureAdmin)
      .then(loadSettings)
      .then(() => purgeOldLogs().catch((e) => console.error('Log purge failed:', e.message)))
      .catch((e) => {
        ready = null;
        throw e;
      });
    await ready;

    // Serverless has no background timers, so auto clock-out runs on incoming requests (at most once a minute per instance).
    // ponytail: open sessions close on the next API hit after shift end, not at the exact minute; add a Vercel Cron (Pro plan) if exact timing matters.
    if (Date.now() - lastClockOut > 60 * 1000) {
      lastClockOut = Date.now();
      await runAutoClockOut().catch((e) => console.error('[auto clock-out] failed:', e.message));
    }
  } catch (e) {
    console.error('Startup failed:', e.message);
    res.writeHead(503, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ message: 'Database unavailable, try again shortly.' }));
  }
  return app(req, res);
};
