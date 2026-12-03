const app = require('./app');
const connectDB = require('./config/db');
const ensureAdmin = require('./utils/ensureAdmin');
const { loadSettings } = require('./config/settings');
const { startAutoClockOut } = require('./utils/autoClockOut');

if (!process.env.MONGO_URI || !process.env.JWT_SECRET) {
  console.error('MONGO_URI and JWT_SECRET must be set in backend/.env (see .env.example)');
  process.exit(1);
}

const PORT = process.env.PORT || 5000;

connectDB()
  .then(ensureAdmin)
  .then(loadSettings)
  .then(() => {
    app.listen(PORT, () => console.log(`API running on http://localhost:${PORT}`));
    // Closes open shift sessions at shift end, every minute
    startAutoClockOut();
    // Biometric log retention: purge now and once a day
    const { purgeOldLogs } = require('./controllers/faceController');
    const purge = () => purgeOldLogs().catch((e) => console.error('Log purge failed:', e.message));
    purge();
    setInterval(purge, 24 * 60 * 60 * 1000).unref();
  })
  .catch((err) => {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  });
