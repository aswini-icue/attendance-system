const Leave = require('../models/Leave');
const Attendance = require('../models/Attendance');
const User = require('../models/User');
const { sendWhatsApp } = require('../utils/whatsapp');
const asyncHandler = require('../utils/asyncHandler');
const HttpError = require('../utils/httpError');
const { LEAVE_TYPES } = require('../models/Leave');
const { isValidDateStr, isHHMM, parseHHMM } = require('../utils/time');
const { workingDaysBetween } = require('../utils/calendar');

// Validates a leave / permission request body and returns the fields to store
async function buildLeave(employeeId, body, excludeId = null) {
  const { leaveType, fromDate, reason, fromTime, toTime } = body || {};
  if (!LEAVE_TYPES.includes(leaveType)) throw new HttpError(400, 'Invalid leave type');

  let toDate = body?.toDate;
  let days = 0;
  let hours = 0;
  if (leaveType === 'Permission') {
    toDate = fromDate; // one day, by the hour
    if (!isValidDateStr(fromDate)) throw new HttpError(400, 'Invalid date');
    if (!isHHMM(fromTime) || !isHHMM(toTime)) throw new HttpError(400, 'Invalid times');
    const mins = parseHHMM(toTime) - parseHHMM(fromTime);
    if (mins <= 0) throw new HttpError(400, 'End time must be after start time');
    if (mins > 8 * 60) throw new HttpError(400, 'Permission cannot exceed 8 hours; use a leave type instead');
    hours = Math.round((mins / 60) * 100) / 100;
  } else {
    if (!isValidDateStr(fromDate) || !isValidDateStr(toDate)) throw new HttpError(400, 'Invalid dates');
    if (toDate < fromDate) throw new HttpError(400, 'End date cannot be before start date');
    days = (await workingDaysBetween(fromDate, toDate)).length;
    if (days === 0) throw new HttpError(400, 'Selected range has no working days');
    if (days > 60) throw new HttpError(400, 'Leave request cannot exceed 60 working days');
  }

  const overlap = await Leave.exists({
    employee: employeeId,
    status: { $in: ['Pending', 'Approved'] },
    ...(excludeId ? { _id: { $ne: excludeId } } : {}), // editing: ignore the request itself
    fromDate: { $lte: toDate },
    toDate: { $gte: fromDate },
    // a permission only clashes with full-day leave on that day, not with other permissions
    ...(leaveType === 'Permission' ? { leaveType: { $ne: 'Permission' } } : {}),
  });
  if (overlap) throw new HttpError(409, 'There is already a leave request overlapping these dates');

  return {
    employee: employeeId,
    leaveType,
    fromDate,
    toDate,
    days,
    hours,
    fromTime: leaveType === 'Permission' ? fromTime : null,
    toTime: leaveType === 'Permission' ? toTime : null,
    reason: String(reason || '').trim(),
  };
}

// Approved full-day leave is written into the attendance register (except days the employee actually worked)
async function markLeaveDays(leave, adminId) {
  if (leave.leaveType === 'Permission') return; // hourly: the day is still a working day
  const days = await workingDaysBetween(leave.fromDate, leave.toDate);
  const worked = await Attendance.find({ employee: leave.employee, date: { $in: days }, checkIn: { $ne: null } }).distinct('date');
  const workedSet = new Set(worked);
  const ops = days
    .filter((d) => !workedSet.has(d))
    .map((date) => ({
      updateOne: {
        filter: { employee: leave.employee, date },
        update: {
          $set: {
            status: 'Leave',
            sessions: [],
            otMinutes: 0,
            autoHalf: false,
            checkIn: null,
            checkOut: null,
            workMinutes: 0,
            remarks: `${leave.leaveType} leave`,
            source: 'leave',
            markedBy: adminId,
          },
        },
        upsert: true,
      },
    }));
  if (ops.length) await Attendance.bulkWrite(ops, { ordered: false });
}

const leaveLabel = (l) => {
  const range = l.fromDate === l.toDate ? l.fromDate : `${l.fromDate} to ${l.toDate}`;
  return l.leaveType === 'Permission'
    ? `Permission on ${range} (${l.fromTime}–${l.toTime})`
    : `${l.leaveType} leave for ${range} (${l.days} day${l.days === 1 ? '' : 's'})`;
};

// POST /api/leaves  (employee)
exports.apply = asyncHandler(async (req, res) => {
  const leave = await Leave.create(await buildLeave(req.user._id, req.body));
  res.status(201).json(leave);
});

// POST /api/employees/:id/leaves  (time off from the employee dashboard; goes to Leave Requests as Pending)
exports.createFor = asyncHandler(async (req, res) => {
  const emp = await User.findOne({ _id: req.params.id, role: 'employee' }).select('name phone');
  if (!emp) throw new HttpError(404, 'Employee not found');
  const leave = await Leave.create(await buildLeave(emp._id, req.body)); // Pending until reviewed
  res.status(201).json(leave);
});

// PUT /api/employees/:id/leaves/:leaveId  (edit time off; pending requests only)
exports.updateFor = asyncHandler(async (req, res) => {
  const leave = await Leave.findOne({ _id: req.params.leaveId, employee: req.params.id });
  if (!leave) throw new HttpError(404, 'Time off not found');
  if (leave.status !== 'Pending') throw new HttpError(400, 'Only pending requests can be edited');
  Object.assign(leave, await buildLeave(leave.employee, req.body, leave._id));
  await leave.save();
  res.json(leave);
});

// DELETE /api/employees/:id/leaves/:leaveId  (delete time off; pending requests only)
exports.removeFor = asyncHandler(async (req, res) => {
  const leave = await Leave.findOneAndDelete({ _id: req.params.leaveId, employee: req.params.id, status: 'Pending' });
  if (!leave) throw new HttpError(404, 'Pending time off not found');
  res.json({ message: 'Time off deleted' });
});

// GET /api/leaves/me
exports.mine = asyncHandler(async (req, res) => {
  const leaves = await Leave.find({ employee: req.user._id }).sort({ createdAt: -1 }).populate('reviewedBy', 'name');
  const used = leaves.filter((l) => l.status === 'Approved').reduce((sum, l) => sum + l.days, 0);
  res.json({ items: leaves, approvedDays: used });
});

// DELETE /api/leaves/:id  (employee cancels own pending request)
exports.cancel = asyncHandler(async (req, res) => {
  const leave = await Leave.findOne({ _id: req.params.id, employee: req.user._id });
  if (!leave) throw new HttpError(404, 'Leave request not found');
  if (leave.status !== 'Pending') throw new HttpError(400, 'Only pending requests can be cancelled');
  leave.status = 'Cancelled';
  await leave.save();
  res.json({ message: 'Leave request cancelled' });
});

// GET /api/leaves?status=Pending  (admin)
exports.list = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.status && req.query.status !== 'All') filter.status = req.query.status;
  if (req.query.employee) filter.employee = req.query.employee;
  const items = await Leave.find(filter)
    .sort({ status: 1, createdAt: -1 })
    .limit(500)
    .populate('employee', 'name employeeId department designation photo')
    .populate('reviewedBy', 'name');
  const pending = await Leave.countDocuments({ status: 'Pending' });
  res.json({ items, pending });
});

// PATCH /api/leaves/:id/review { status: 'Approved'|'Rejected', adminComment }  (admin)
exports.review = asyncHandler(async (req, res) => {
  const { status, adminComment = '' } = req.body || {};
  if (!['Approved', 'Rejected'].includes(status)) throw new HttpError(400, 'Status must be Approved or Rejected');

  const leave = await Leave.findById(req.params.id);
  if (!leave) throw new HttpError(404, 'Leave request not found');
  if (leave.status !== 'Pending') throw new HttpError(400, `This request is already ${leave.status.toLowerCase()}`);

  leave.status = status;
  leave.adminComment = String(adminComment).slice(0, 300);
  leave.reviewedBy = req.user._id;
  leave.reviewedAt = new Date();
  await leave.save();

  if (status === 'Approved') await markLeaveDays(leave, req.user._id);

  res.json({ message: `Leave ${status.toLowerCase()}`, leave });

  // Tell the employee on WhatsApp (after responding, so a slow/failed send never blocks HR)
  const emp = await User.findById(leave.employee).select('name phone').catch(() => null);
  if (emp?.phone) {
    const note = leave.adminComment ? `\nComment: ${leave.adminComment}` : '';
    sendWhatsApp(emp.phone, `Hi ${emp.name}, your ${leaveLabel(leave)} request has been ${status.toUpperCase()}.${note}`);
  }
});
