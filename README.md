# AttendPro: Employee Attendance Management System

A full-stack attendance system built with **React (Vite)**, **Node.js + Express**, and **MongoDB Atlas**, with face-recognition attendance from a webcam or CCTV camera. Deploys to Vercel as one project (React build + Express as a serverless function).

## Features

| Area | What it does |
|---|---|
| **Secure login** | Single admin account (from `.env`), JWT auth, bcrypt (12 rounds), login rate-limiting (10 failed tries / 15 min), Helmet security headers |
| **Employee management** | Add, edit, deactivate, delete, with photo, shift, status and **salary type: Monthly or Daily** (any amount, to the paisa). Search, department/status filters, pagination |
| **Face Attendance** (`/face`) | A webcam or CCTV (RTSP) camera recognises enrolled faces and clocks people in (entry) or out (exit). Camera mode is `entry`, `exit` or `auto`. Face templates are stored **AES-256-GCM encrypted**. Duplicate-face checks on enrolment |
| **CCTV overtime** | Walking in after the last shift or on a holiday starts OT; walking out stops it. Leaving after shift end is recorded as the out time, and the extra minutes count as overtime |
| **Entry / Exit Log** (admin) | Every camera event for a day, with confidence. HR can **void** a wrong event, which also undoes its clock-in/out or OT. Logs are purged after `ACCESS_LOG_RETENTION_DAYS` (90) |
| **My Workspace** | Summary cards (days worked, leave, net pay) and tabs for **Attendance, Timesheet, Leave and Salary Slip** |
| **Shifts + auto clock-out** | Morning (09:00–13:00) and afternoon (15:00–19:00). Clock-in opens 30 min before each shift, with a live countdown. Open sessions are **closed automatically at shift end** |
| **OT** | **Start OT / Stop OT** timer (outside shift hours, holidays, weekly offs, leave days). **Record out time** sets a shift's real out time: later than shift end = overtime, earlier = left early. Each entry needs a reason |
| **Employee Dashboard** (admin) | One employee at a time: attendance-rate chart, payroll with Paid / Pending and salary slips, documents, and Vacation / Sick / Overtime / Absences tiles |
| **Team Timesheets** (admin) | Every employee's morning/afternoon in/out, hours, **OT (including CCTV OT)** and live "Working" status for any date |
| **Attendance Register** (admin) | Mark any date with one-click status pills, check-in/out times, remarks, bulk "unmarked → Present/Absent" |
| **Leave management** | Apply / cancel, admin approve / reject with a comment, admin can add or edit leave for anyone. Approved leave is written into the register. Optional **WhatsApp notification** (Twilio) |
| **Holidays** | Holiday calendar used by working-day counts, leave and salary |
| **Salary slip** | Monthly: Basic, HRA, Conveyance, Special, minus Loss of Pay and Professional Tax. Daily: rate × days worked (half day = ½). PDF download |
| **Reports + export** | Daily / weekly / monthly / custom, by department or employee. **Excel** (Summary + Details) and **PDF** |
| **Dashboard** | KPI cards, 7-day trend, today's status donut, department breakdown, recent check-ins, pending leaves |
| **Settings** (admin) | Company, shifts and working days, late-arrival alerts (bell in the top bar), salary deductions, CCTV cameras |

## Attendance rules (`backend/.env`, most also editable in **Settings**)

- **Shifts**: `MORNING_SHIFT_START/END`, `AFTERNOON_SHIFT_START/END`. Expected day = `EXPECTED_DAILY_HOURS` (8)
- **Clock-in window** opens `CLOCK_IN_OPENS_MINUTES_BEFORE` (30) minutes before each shift and closes at shift end
- **Late**: first clock-in after shift start + `LATE_GRACE_MINUTES` (15)
- **Half Day**: one of the two shifts missed
- **Overtime** = time after a shift's end + every minute of an OT timer (button or CCTV). An open OT timer closes at 23:59
- **Weekly off**: `WEEKLY_OFF_DAYS` (default `0` = Sunday). Weekly offs and holidays are skipped in leave, reports and salary
- **Monthly salary**: Loss of pay = absent days + unpaid leave + ½ per half day; per-day rate = salary ÷ working days in the month
- **Daily salary**: paid only for days worked (half day = ½), no LOP
- **Timezone**: all "days" use `TIMEZONE` (default `Asia/Kolkata`)

## Project structure

```
attendance-system/
├── api/index.js       Vercel serverless entry (wraps backend/app.js)
├── vercel.json
├── backend/
│   ├── app.js         Express app (shared by server.js and api/index.js)
│   ├── server.js      local server + background timers
│   ├── config/        db.js, settings.js
│   ├── controllers/   auth, employee, employeeDashboard, attendance, leave, report,
│   │                  dashboard, workspace, holiday, face, kiosk, settings, document
│   ├── middleware/    auth.js (JWT + admin), error.js
│   ├── models/        User, Attendance, Leave, Holiday, Payroll, Document,
│   │                  AccessLog, Notification, Setting
│   ├── routes/        index.js (all API routes)
│   ├── utils/         shift rules, attendanceOps (clock/OT/CCTV), auto clock-out,
│   │                  biometric (face encryption), whatsapp, calendar, time
│   └── seed.js        optional demo data
└── frontend/
    └── src/
        ├── api/  context/  utils/ (face-api helpers, formatting)
        ├── components/  Layout, FaceEnrollModal, NotificationBell, UI kit, workspace/*
        └── pages/       Login, Workspace, Dashboard, Employees, EmployeeDashboard,
                         AttendanceRegister, TeamTimesheets, FaceAttendance, EntryLog,
                         Leaves, Holidays, Reports, Settings, Profile
```

## Setup

### 1. MongoDB Atlas
1. Create a free **M0** cluster at <https://cloud.mongodb.com>.
2. **Database Access**: add a database user.
3. **Network Access**: add your IP, or `0.0.0.0/0` when hosting on Vercel (no fixed IPs).
4. **Connect → Drivers**: copy the string and add the database name: `mongodb+srv://user:pass@cluster.xxxxx.mongodb.net/attendance_db?retryWrites=true&w=majority`

For local development, a local MongoDB (`mongodb://127.0.0.1:27017/attendance_db`) works too.

### 2. Backend
```bash
cd backend
cp .env.example .env        # edit MONGO_URI, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, FACE_DATA_KEY
npm install
npm run seed                # optional demo employees, holidays and attendance
npm run dev                 # API on http://localhost:5000
```
The admin account is created from `ADMIN_EMAIL` / `ADMIN_PASSWORD` on start, and re-synced from `.env` on every start.

Generate secrets:
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # JWT_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # FACE_DATA_KEY
```
Keep `FACE_DATA_KEY` backed up: if it changes, every face must be re-enrolled.

### 3. Frontend
```bash
cd frontend
npm install
npm run dev                 # http://localhost:5173 (proxies /api to :5000)
npm run lint                # ESLint
```

### Face Attendance
1. **Employees → Edit → Face**: enrol each person's face.
2. Open `/face` on the device at the door (or **Face Attendance** in the sidebar). An admin enters their email and password **once** to activate the device (token valid `KIOSK_TOKEN_EXPIRES_IN`, default 90 days).
3. Pick the device webcam, or a CCTV camera added in **Settings** (RTSP URL + mode). CCTV needs **ffmpeg** on the server (`winget install Gyan.FFmpeg`, or set `FFMPEG_PATH`); the RTSP URL never leaves the server.

### Login
Only the admin account can sign in: `ADMIN_EMAIL` / `ADMIN_PASSWORD` from `backend/.env`. **Change the default password before going live.**

## API reference

All routes are prefixed with `/api`. 👑 = admin, 🖥 = activated device token.

| Method | Route | Access | Purpose |
|---|---|---|---|
| POST | `/auth/login` | public | Log in, get a JWT |
| GET | `/auth/me` | 👑 | Current user + settings |
| PUT | `/auth/password` · `/auth/profile` | 👑 | Change password / profile |
| GET | `/dashboard` | 👑 | Dashboard stats |
| GET/POST | `/employees` | 👑 | List (q, department, status, page, limit) / create |
| GET/PUT/DELETE | `/employees/:id` | 👑 | Read / update / delete |
| GET | `/employees/departments` | 👑 | Department list |
| PUT/DELETE | `/employees/:id/face` | 👑 | Enrol / remove face |
| GET | `/employees/:id/overview` · `/employees/:id/payslip?month=` | 👑 | Employee Dashboard / salary slip |
| PUT/DELETE | `/employees/:id/payroll/:month` | 👑 | Save / reset a month's payroll |
| GET/POST | `/employees/:id/documents` | 👑 | List / upload (multipart `file`) |
| GET · DELETE | `/documents/:id/download` · `/documents/:id` | 👑 | Download / delete |
| GET | `/workspace/summary` · `/workspace/payslip[/pdf]?month=` | 👑 | Workspace cards / salary slip |
| GET | `/attendance/today` | 👑 | Today's record and shift phase |
| POST | `/attendance/clock-in` · `/clock-out` · `/ot/start` · `/ot/stop` | 👑 | Clock and OT timer |
| POST | `/attendance/out-time` | 👑 | Record out time `{shift, time, reason, note}` |
| GET | `/attendance/me` · `/attendance/team?date=` · `/attendance/employee/:id?month=` | 👑 | Own history / team day / one employee's month |
| GET/POST | `/attendance/register?date=` · `/attendance/bulk` · `/attendance/mark-absent` | 👑 | Register |
| DELETE | `/attendance/:id` | 👑 | Delete a record |
| POST/GET/DELETE | `/leaves` · `/leaves/me` · `/leaves/:id` | 👑 | Apply / own / cancel |
| GET · PATCH | `/leaves?status=` · `/leaves/:id/review` | 👑 | All requests / approve or reject |
| POST/PUT/DELETE | `/employees/:id/leaves[/:leaveId]` | 👑 | Manage leave for an employee |
| GET/POST/DELETE | `/holidays?year=` · `/holidays/:id` | 👑 | Holidays |
| GET | `/reports?type=` · `/reports/export/excel` · `/reports/export/pdf` | 👑 | Reports and exports |
| GET/PUT | `/settings` | 👑 | Company rules and cameras |
| GET · POST | `/notifications` · `/notifications/read-all` | 👑 | Late-arrival alerts |
| GET · POST | `/access-logs?date=` · `/access-logs/:id/void` | 👑 | Entry / exit log, void an event |
| POST | `/kiosk/activate` | admin credentials | Activate a device, returns a device token |
| POST | `/kiosk/face` | 🖥 | Recognise a face descriptor, clock in/out or OT |
| GET | `/kiosk/cameras` · `/kiosk/cameras/:id/ticket` | 🖥 | Camera list / 60-second stream ticket |
| GET | `/kiosk/cameras/:id/stream?ticket=` | ticket | Live MJPEG of a CCTV camera |

## Deployment (Vercel)

`vercel.json` builds the frontend to `frontend/dist` and runs the backend as `api/index.js`. In the Vercel project, set every variable from `backend/.env`, with:
- `MONGO_URI`: your Atlas connection string (`MONGODB_URI` also works)
- `CLIENT_URL`: the site URL, e.g. `https://your-app.vercel.app`
- `NODE_ENV=production`

Then `vercel --prod`. Limits on serverless: auto clock-out runs on the next API request after shift end (not on a timer), and CCTV streaming needs a long-running server with ffmpeg, so use the local server (`cd backend && NODE_ENV=production npm start`, which also serves the built frontend) for CCTV.

### Security checklist
- [ ] Strong, unique `JWT_SECRET` and `FACE_DATA_KEY`
- [ ] Change the default admin password
- [ ] Restrict Atlas Network Access where possible
- [ ] Serve over HTTPS
- [ ] Keep `.env` files out of git (already in `.gitignore`)

## Ideas for next steps
- Overtime pay rate on the salary slip (OT hours are already tracked)
- Leave balances per type and year
- Email notifications for leave decisions
- Audit log of register edits
