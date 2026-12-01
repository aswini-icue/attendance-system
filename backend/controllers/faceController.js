// Face-recognition attendance (webcam or CCTV).
// The browser (face-api.js) turns each detected face into a 128-number descriptor and posts it here;
// the server finds the closest enrolled employee and records an entry (clock in) or exit (clock out).
// Uses the same kiosk device token as the Attendance Kiosk (activated once by the admin).
const { spawn } = require('child_process');
const User = require('../models/User');
const AccessLog = require('../models/AccessLog');
const asyncHandler = require('../utils/asyncHandler');
const HttpError = require('../utils/httpError');
const ops = require('../utils/attendanceOps');
const { getSettings } = require('../config/settings');
const { todayStr } = require('../utils/time');
const { decryptTemplates } = require('../utils/biometric');
const Attendance = require('../models/Attendance');
const Notification = require('../models/Notification');
const { syncRecord } = require('../utils/attendanceRules');

// Duplicate prevention: last handled event per person, across ALL cameras
const lastSeen = new Map(); // userId -> timestamp
// Reject a match when the runner-up employee is almost as close (look-alikes, poor image)
const AMBIGUITY_MARGIN = 0.06;
const confidence = (dist) => Math.max(0, Math.round((1 - dist) * 100));

const distance = (a, b) => {
  let sum = 0;
  for (let i = 0; i < 128; i++) sum += (a[i] - b[i]) ** 2;
  return Math.sqrt(sum);
};

// Closest and runner-up enrolled, active, face-permitted employees for this descriptor
// ponytail: decrypts + scans everyone's templates per request; fine for a few hundred staff, cache decrypted templates in memory if it grows
async function rankMatches(descriptor) {
  const people = await User.find({ status: 'active', faceEnrolledAt: { $exists: true }, 'permissions.face': { $ne: false } }).select(
    'name employeeId department designation +faceData'
  );
  const ranked = [];
  for (const p of people) {
    const templates = decryptTemplates(p.faceData) || [];
    if (!templates.length) continue;
    ranked.push({ person: p, dist: Math.min(...templates.map((d) => distance(descriptor, d))) });
  }
  return ranked.sort((a, b) => a.dist - b.dist);
}

// POST /api/kiosk/face { descriptor: [128], camera: 'Front door', mode: 'entry' | 'exit' | 'auto' }
exports.recognize = asyncHandler(async (req, res) => {
  const { descriptor, camera = 'Webcam', mode = 'auto' } = req.body || {};
  if (!Array.isArray(descriptor) || descriptor.length !== 128 || !descriptor.every(Number.isFinite)) {
    throw new HttpError(400, 'Invalid face descriptor');
  }
  if (!['entry', 'exit', 'auto'].includes(mode)) throw new HttpError(400, 'Mode must be entry, exit or auto');
  const s = getSettings();
  const [best, second] = await rankMatches(descriptor);
  if (!best || best.dist > s.faceMatchThreshold) return res.json({ matched: false });
  if (second && second.dist - best.dist < AMBIGUITY_MARGIN) return res.json({ matched: false, uncertain: true });

  const { person, dist } = best;
  const cam = String(camera).slice(0, 50);
  const info = { _id: person._id, name: person.name, employeeId: person.employeeId, designation: person.designation, confidence: confidence(dist) };
  const pid = String(person._id);
  if (Date.now() - (lastSeen.get(pid) || 0) < s.faceCooldownMinutes * 60000) {
    return res.json({ matched: true, skipped: true, person: info });
  }

  const { record } = await ops.loadDay(person);
  // Inside = on a shift or on overtime, or stayed on after the shift was auto-closed (leaving now = overtime)
  const clockedIn = !!record?.sessions.some((x) => !x.out) || !!ops.stayedLate(record);
  const direction = mode === 'auto' ? (clockedIn ? 'exit' : 'entry') : mode;
  // Already in the state this camera would put them in (e.g. walked past a 2nd entry camera): not a new event
  if ((direction === 'entry' && clockedIn) || (direction === 'exit' && !clockedIn)) {
    return res.json({ matched: true, skipped: true, person: info });
  }
  lastSeen.set(pid, Date.now());

  let ok = true;
  let message;
  try {
    message = await (direction === 'entry' ? ops.cctvEntry : ops.cctvExit)(person);
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    ok = false;
    message = e.message;
  }
  await AccessLog.create({ employee: person._id, date: todayStr(), direction, camera: cam, distance: Math.round(dist * 1000) / 1000, confidence: info.confidence, ok, message });
  res.json({ matched: true, person: info, direction, ok, message });
});

// GET /api/kiosk/cameras -> CCTV cameras (stream URLs stay on the server)
exports.cameras = asyncHandler(async (_req, res) => {
  res.json(getSettings().cameras.map(({ id, name, mode }) => ({ id, name, mode })));
});

// GET /api/kiosk/cameras/:id/stream?ticket=  -> live MJPEG of the RTSP camera (needs ffmpeg installed)
exports.stream = (req, res) => {
  const cam = getSettings().cameras.find((c) => c.id === req.params.id);
  if (!cam) return res.status(404).json({ message: 'Camera not found' });
  const ff = spawn(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-loglevel', 'error',
    '-rtsp_transport', 'tcp',
    '-i', cam.rtspUrl,
    '-an',
    '-vf', 'fps=5,scale=960:-2',
    '-q:v', '6',
    '-f', 'mpjpeg',
    'pipe:1',
  ]);
  ff.on('error', (e) => {
    if (!res.headersSent) {
      res.status(500).json({ message: e.code === 'ENOENT' ? 'ffmpeg is not installed on the server (set FFMPEG_PATH)' : e.message });
    }
  });
  // ffmpeg echoes the RTSP URL in errors; strip user:password before logging
  ff.stderr.on('data', (d) => console.warn(`[camera ${cam.name}]`, String(d).trim().replace(/\/\/[^/@\s]+@/g, '//***@')));
  ff.stdout.once('data', () => res.writeHead(200, { 'Content-Type': 'multipart/x-mixed-replace; boundary=ffmpeg', 'Cache-Control': 'no-store' }));
  ff.stdout.on('data', (chunk) => res.write(chunk));
  ff.on('close', () => {
    if (!res.headersSent) res.status(502).json({ message: `Could not read camera "${cam.name}". Check the RTSP URL.` });
    else res.end();
  });
  req.on('close', () => ff.kill('SIGKILL'));
};

// GET /api/access-logs?date=YYYY-MM-DD  (admin) -> entry / exit log for a day
exports.logs = asyncHandler(async (req, res) => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : todayStr();
  const items = await AccessLog.find({ date }).sort({ at: -1 }).limit(1000).populate('employee', 'name employeeId department').populate('voidedBy', 'name').lean();
  // Profile photos once per person shown (keyed by user id), not repeated on every row
  const ids = [...new Set(items.map((x) => x.employee?._id).filter(Boolean).map(String))];
  const photos = Object.fromEntries(
    (await User.find({ _id: { $in: ids }, photo: { $nin: ['', null] } }).select('+photo').lean()).map((u) => [String(u._id), u.photo])
  );
  res.json({ date, items, photos });
});

// POST /api/access-logs/:id/void { note }  (admin / HR) -> mark a wrong recognition and undo its clock-in / clock-out
exports.voidLog = asyncHandler(async (req, res) => {
  const note = String(req.body?.note || '').trim().slice(0, 300);
  if (!note) throw new HttpError(400, 'Give a reason for the correction');
  const log = await AccessLog.findById(req.params.id);
  if (!log) throw new HttpError(404, 'Event not found');
  if (log.voidedAt) throw new HttpError(400, 'This event was already corrected');

  let undone = 'Nothing to undo (the camera event had not changed attendance)';
  if (log.ok) {
    const record = await Attendance.findOne({ employee: log.employee, date: log.date });
    const near = (t) => t && Math.abs(new Date(t) - log.at) < 60000; // the session this event created / closed
    const session = record?.sessions.find((x) => near(log.direction === 'entry' ? x.in : x.out));
    if (session) {
      if (log.direction === 'entry') record.sessions.splice(record.sessions.indexOf(session), 1); // sessions have no _id
      else Object.assign(session, { out: null, reason: '', note: '' });
      if (!record.sessions.length && record.source === 'cctv') {
        await record.deleteOne();
      } else {
        syncRecord(record, new Date());
        await record.save();
      }
      if (log.direction === 'entry') {
        await Notification.deleteMany({ type: 'late', employee: log.employee, date: log.date, createdAt: { $gte: new Date(log.at - 60000), $lte: new Date(+log.at + 60000) } });
      }
      undone = log.direction === 'entry' ? 'Clock-in removed' : 'Clock-out removed (shift reopened)';
    } else {
      undone = 'Attendance was already changed manually; fix it in the Attendance Register';
    }
  }
  Object.assign(log, { voidedAt: new Date(), voidedBy: req.user._id, voidNote: note });
  await log.save();
  res.json({ message: undone, log });
});

// Retention: camera entry/exit logs are deleted after ACCESS_LOG_RETENTION_DAYS (default 90)
exports.purgeOldLogs = async () => {
  const days = Number(process.env.ACCESS_LOG_RETENTION_DAYS) || 90;
  const { deletedCount } = await AccessLog.deleteMany({ at: { $lt: new Date(Date.now() - days * 86400000) } });
  if (deletedCount) console.log(`Purged ${deletedCount} camera log(s) older than ${days} days`);
};
