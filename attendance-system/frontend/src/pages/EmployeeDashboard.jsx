import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Clock, File, Folder, FolderOpen, Palmtree, Check, Pencil, Search, Trash2, Upload, Thermometer, X } from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import toast from 'react-hot-toast';
import api, { downloadFile, errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { EmptyState, Modal, StatusBadge } from '../components/UI';
import Loader from '../components/Loader';
import { LeaveFormFields, LeaveStatus, blankLeave, leaveLength } from '../components/workspace/LeaveTab';
import { formatDate, hoursDec, initials, minutesToHM, money, monthLabel, shiftText, toHHMM, todayInTz, weekday } from '../utils/format';

const COLORS = { onTime: '#F7931E', late: '#8B3FE0', absent: '#D5CFF5' };
const TABS = [
  ['overview', 'Overview'],
  ['attendance', 'Attendance'],
  ['timeoff', 'Time off'],
  ['payroll', 'Payroll'],
  ['documents', 'Documents'],
];
const shortMonth = (ym) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' });

function RateTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="ed-tip">
      <strong>{label}</strong>
      {d.days ? (
        <>
          <div>
            <i style={{ background: COLORS.onTime }} />
            {d.onTime}% <span>On time</span>
          </div>
          <div>
            <i style={{ background: COLORS.late }} />
            {d.late}% <span>Late</span>
          </div>
          <div>
            <i style={{ background: COLORS.absent }} />
            {d.absent}% <span>Absent</span>
          </div>
        </>
      ) : (
        <div className="muted">No attendance recorded</div>
      )}
    </div>
  );
}

// detailed: full payroll columns (Payroll tab); otherwise the short list (Overview)
function PayrollTable({ rows, perPage, onSlip, detailed = false, employeeId = '' }) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  const view = rows.slice((page - 1) * perPage, page * perPage);
  const nums = [];
  for (let i = 1; i <= pages; i += 1) {
    if (i === 1 || i === pages || Math.abs(i - page) <= 1) nums.push(i);
    else if (nums[nums.length - 1] !== '…') nums.push('…');
  }
  return (
    <>
      <div className="ed-sec-head">
        <h3>Recent Payroll</h3>
        <div className="ed-pager">
          {nums.map((n, i) =>
            n === '…' ? (
              <span key={`e${i}`}>…</span>
            ) : (
              <button key={n} className={n === page ? 'on' : ''} onClick={() => setPage(n)}>
                {n}
              </button>
            )
          )}
          <button onClick={() => setPage(Math.min(pages, page + 1))} disabled={page >= pages}>
            Next <ChevronRight size={13} />
          </button>
        </div>
      </div>
      <div className="ed-table-wrap">
        <table className={`ed-table ${detailed ? 'dense' : ''}`}>
          <thead>
            <tr>
              <th>№</th>
              <th>Pay period</th>
              {detailed ? (
                <>
                  <th>Employee ID</th>
                  <th>Basic salary</th>
                  <th>Working days</th>
                  <th>Present</th>
                  <th>Absent</th>
                  <th>Leave</th>
                  <th>Late</th>
                  <th>OT hours</th>
                  <th>Net salary</th>
                  <th>Issued on</th>
                </>
              ) : (
                <>
                  <th>Date</th>
                  <th>Amount</th>
                </>
              )}
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {view.length ? (
              view.map((r, i) => (
                <tr key={r.month}>
                  <td>{(page - 1) * perPage + i + 1}</td>
                  <td>{detailed ? r.label.replace(/ salary$/, '') : r.label}</td>
                  {detailed ? (
                    <>
                      <td>{employeeId || '—'}</td>
                      <td>{money(r.salary)}</td>
                      <td>{r.workingDays}</td>
                      <td>{r.presentDays}</td>
                      <td>{r.absentDays}</td>
                      <td>{r.leaveDays}</td>
                      <td>{r.lateDays}</td>
                      <td>{r.otHours}</td>
                      <td><strong>{money(r.amount)}</strong></td>
                      <td>{r.payDate ? formatDate(r.payDate) : 'Not issued yet'}</td>
                    </>
                  ) : (
                    <>
                      <td>{r.payDate ? formatDate(r.payDate) : '—'}</td>
                      <td>{money(r.amount)}</td>
                    </>
                  )}
                  <td>
                    <button className="ed-pill-btn" onClick={() => onSlip(r.month)} title="View salary slip">
                      <span className={`ed-status ${r.status === 'Paid' ? 'paid' : 'pending'}`}>{r.status}</span>
                    </button>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={detailed ? 13 : 5} className="muted">
                  No payroll yet
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

function DocsPanel({ employeeId, counts, full, onChanged }) {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [form, setForm] = useState({ folder: 'Uploads', file: null });

  const load = useCallback(() => {
    api
      .get(`/employees/${employeeId}/documents`)
      .then(({ data: d }) => setData(d))
      .catch((e) => toast.error(errMsg(e)));
  }, [employeeId]);

  useEffect(load, [load]);

  const upload = async (e) => {
    e.preventDefault();
    if (!form.file) return toast.error('Choose a file');
    const fd = new FormData();
    fd.append('folder', form.folder);
    fd.append('file', form.file);
    try {
      await api.post(`/employees/${employeeId}/documents`, fd);
      toast.success(`${form.file.name} uploaded`);
      setUploading(false);
      setOpen(form.folder);
      setForm({ folder: 'Uploads', file: null });
      load();
      onChanged?.();
    } catch (err) {
      toast.error(errMsg(err));
    }
  };

  const remove = async (doc) => {
    try {
      await api.delete(`/documents/${doc._id}`);
      toast.success('Document deleted');
      load();
      onChanged?.();
    } catch (err) {
      toast.error(errMsg(err));
    }
  };

  const folders = data?.folders || [];
  const items = data?.items || [];
  return (
    <div className={`ed-docs ${full ? 'full' : ''}`}>
      <h3>Documents</h3>
      <ul>
        {folders
          .filter((f) => f !== 'Uploads' || items.some((d) => d.folder === f))
          .map((f) => {
            const list = items.filter((d) => d.folder === f);
            const isOpen = full || open === f;
            return (
              <li key={f}>
                <button className="ed-folder" onClick={() => setOpen(open === f ? null : f)}>
                  {isOpen ? <FolderOpen size={16} /> : <Folder size={16} />}
                  <span>{f}</span>
                  <em>{list.length || counts?.[f] || 0}</em>
                </button>
                {isOpen && (
                  <div className="ed-files">
                    {list.length ? (
                      list.map((d) => (
                        <div key={d._id}>
                          <File size={13} />
                          <button className="ed-fname link-btn" onClick={() => downloadFile(`/documents/${d._id}/download`, {}, d.name).catch((e) => toast.error(errMsg(e)))}>
                            {d.name}
                          </button>
                          {full && (
                            <button className="icon-btn danger" title="Delete" onClick={() => remove(d)}>
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      ))
                    ) : (
                      <div className="muted small">No files</div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
      </ul>
      <button className="ed-upload" onClick={() => setUploading(true)}>
        <Upload size={16} /> Upload
      </button>

      <Modal open={uploading} title="Upload document" onClose={() => setUploading(false)} width={460}>
        <form onSubmit={upload}>
          <label className="field">
            <span>Folder</span>
            <select value={form.folder} onChange={(e) => setForm({ ...form, folder: e.target.value })}>
              {folders.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>File (PDF, image, Word, Excel or text · max 5 MB)</span>
            <input type="file" onChange={(e) => setForm({ ...form, file: e.target.files[0] || null })} required />
          </label>
          <div className="modal-foot inline">
            <button type="button" className="btn btn-ghost" onClick={() => setUploading(false)}>
              Cancel
            </button>
            <button className="btn btn-primary">
              <Upload size={16} /> Upload
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// Saved employee details (read-only); edited only on the Employees page
function employeeDetails(e, shifts) {
  return [
    ['Employee ID', e.employeeId],
    ['Full Name', e.name],
    ['Gender', e.gender],
    ['Date of Birth', e.dob ? formatDate(e.dob) : ''],
    ['Mobile Number', e.phone],
    ['Email', e.email],
    ['Address', e.address],
    ['Department', e.department],
    ['Job Role', e.designation],
    ['Reporting Manager', e.reportingManager],
    ['Joining Date', e.joinDate ? formatDate(e.joinDate) : ''],
    ['Salary', e.salary ? `${money(e.salary)} / ${e.salaryType === 'Daily' ? 'day (daily wage)' : 'month'}` : ''],
    ['Shift Timing', shiftText(e.shift, shifts)],
    ['Working Hours', e.workHours ? `${e.workHours} h / day` : ''],
    ['Kiosk PIN', `${e.hasPin ? 'Set' : 'Not set'} · kiosk ${e.permissions?.kiosk === false ? 'disabled' : 'enabled'}`],
    ['Employment Status', `${e.employmentType || 'Full-time'} · ${e.status === 'active' ? 'Active' : 'Inactive'}`],
  ];
}

const bankDetails = (b = {}) => [
  ['Bank Account Number', b.accountNumber],
  ['IFSC Code', b.ifsc],
  ['UPI ID / Mobile', b.upi],
];

const DetailRows = ({ rows }) => (
  <dl className="details">
    {rows.map(([k, v]) => (
      <div key={k}>
        <dt>{k}</dt>
        <dd>{v || '—'}</dd>
      </div>
    ))}
  </dl>
);

function DetailsList({ e, shifts }) {
  return (
    <>
      <DetailRows rows={employeeDetails(e, shifts)} />
      <details className="details-group">
        <summary>Bank Details</summary>
        <DetailRows rows={bankDetails(e.bank)} />
      </details>
    </>
  );
}

const DETAIL_KEYS = ['employeeId', 'name', 'gender', 'dob', 'phone', 'email', 'address', 'department', 'designation', 'reportingManager', 'joinDate', 'salaryType', 'salary', 'shift', 'employmentType', 'status'];

// Add / edit the details shown in the Employee Details card
function DetailsForm({ e, shifts, onClose, onSaved }) {
  const [form, setForm] = useState(() => Object.fromEntries(DETAIL_KEYS.map((k) => [k, e[k] ?? ''])));
  const [bank, setBank] = useState(() => ({ accountNumber: '', ifsc: '', upi: '', ...e.bank }));
  const [saving, setSaving] = useState(false);
  const setF = (k) => (ev) => setForm({ ...form, [k]: ev.target.value });
  const bankField = (label, k, props = {}) => (
    <label className="field">
      <span>{label}</span>
      <input value={bank[k]} onChange={(ev) => setBank({ ...bank, [k]: ev.target.value })} {...props} />
    </label>
  );

  const save = async (ev) => {
    ev.preventDefault();
    setSaving(true);
    try {
      await api.put(`/employees/${e._id}`, { ...form, bank, salary: Number(form.salary) || 0 });
      toast.success('Employee details saved');
      onSaved();
    } catch (err) {
      toast.error(errMsg(err));
      setSaving(false);
    }
  };

  const field = (label, k, props = {}) => (
    <label className="field">
      <span>{label}</span>
      <input value={form[k]} onChange={setF(k)} {...props} />
    </label>
  );
  return (
    <Modal open title="Employee Details" onClose={onClose} width={680}>
      <form onSubmit={save}>
        <div className="form-grid">
          {field('Employee ID *', 'employeeId', { required: true })}
          {field('Full name *', 'name', { required: true })}
          <label className="field">
            <span>Gender</span>
            <select value={form.gender} onChange={setF('gender')}>
              <option value="">Select…</option>
              <option>Male</option>
              <option>Female</option>
              <option>Other</option>
            </select>
          </label>
          {field('Date of birth', 'dob', { type: 'date', max: new Date().toISOString().slice(0, 10) })}
          {field('Mobile number', 'phone', { type: 'tel', placeholder: '98765 43210' })}
          {field('Email *', 'email', { type: 'email', required: true })}
          <label className="field" style={{ gridColumn: '1 / -1' }}>
            <span>Address</span>
            <textarea rows={2} maxLength={300} value={form.address} onChange={setF('address')} />
          </label>
          {field('Department', 'department')}
          {field('Job role', 'designation')}
          {field('Reporting manager', 'reportingManager', { maxLength: 100 })}
          {field('Joining date', 'joinDate', { type: 'date' })}
          <label className="field">
            <span>Salary method</span>
            <select value={form.salaryType || 'Monthly'} onChange={setF('salaryType')}>
              <option value="Monthly">Monthly (fixed salary)</option>
              <option value="Daily">Daily (paid per day worked)</option>
            </select>
          </label>
          {field(form.salaryType === 'Daily' ? 'Wage per day (₹)' : 'Monthly salary (₹)', 'salary', { type: 'number', min: 0, step: 'any' })}
          <label className="field">
            <span>Shift timing</span>
            <select value={form.shift || 'full'} onChange={setF('shift')}>
              {['full', 'morning', 'afternoon'].map((k) => (
                <option key={k} value={k}>{shiftText(k, shifts)}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Employment type</span>
            <select value={form.employmentType || 'Full-time'} onChange={setF('employmentType')}>
              {['Full-time', 'Part-time', 'Contract', 'Intern', 'Probation'].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Status</span>
            <select value={form.status} onChange={setF('status')}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
          <details className="details-group" style={{ gridColumn: '1 / -1' }} open={!!(bank.accountNumber || bank.ifsc || bank.upi)}>
            <summary>Bank Details</summary>
            <div className="form-grid">
              {bankField('Bank account number', 'accountNumber', { inputMode: 'numeric', pattern: '\\d{9,18}', title: '9–18 digits' })}
              {bankField('IFSC code', 'ifsc', { placeholder: 'SBIN0001234', maxLength: 11, style: { textTransform: 'uppercase' } })}
              {bankField('UPI ID or mobile number', 'upi', { placeholder: 'name@bank or 9876543210' })}
            </div>
          </details>
        </div>
        <div className="modal-foot inline">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save details'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Tiles({ b }) {
  return (
    <div className="ed-tiles">
      <div className="ed-tile t-orange">
        <Palmtree className="ed-tile-art" />
        <span>Vacation</span>
        <strong>{b.vacationHours} h</strong>
        <small>{b.vacationScheduledHours} hours scheduled</small>
      </div>
      <div className="ed-tile t-purple">
        <Thermometer className="ed-tile-art" />
        <span>Sick days</span>
        <strong>{b.sickHours} h</strong>
        <small>{b.sickScheduledHours} hours scheduled</small>
      </div>
      <div className="ed-tile t-grey">
        <Clock className="ed-tile-art" />
        <span>Overtime</span>
        <strong>{hoursDec(b.otMinutesThisMonth)} h</strong>
        <small>this month · {hoursDec(b.otMinutesThisYear)} h this year</small>
      </div>
      <div className="ed-tile t-black">
        <X className="ed-tile-art" />
        <span>Absences</span>
        <strong>{b.absencesThisYear} d</strong>
        <small>this year</small>
      </div>
    </div>
  );
}

function AttendanceTabView({ employeeId, tz }) {
  const thisMonth = todayInTz(tz).slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState(null);
  useEffect(() => {
    setData(null);
    api
      .get(`/attendance/employee/${employeeId}`, { params: { month } })
      .then(({ data: d }) => setData(d))
      .catch((e) => toast.error(errMsg(e)));
  }, [employeeId, month]);
  const rows = useMemo(() => {
    if (!data) return [];
    const m = new Map(data.holidays.map((h) => [h.date, { date: h.date, holiday: h.name }]));
    data.records.forEach((r) => m.set(r.date, { ...m.get(r.date), date: r.date, r }));
    return [...m.values()].sort((a, b) => b.date.localeCompare(a.date));
  }, [data]);
  const s = data?.summary;
  const total = s ? s.Present + s.Late + s['Half-day'] + s.Absent : 0;
  const pct = (n) => (total ? `${Math.round((n / total) * 1000) / 10}%` : '—');
  return (
    <>
      <div className="ed-sec-head">
        <h3>Attendance · {monthLabel(month)}</h3>
        <input type="month" value={month} max={thisMonth} onChange={(e) => e.target.value && setMonth(e.target.value)} />
      </div>
      {!data ? (
        <Loader />
      ) : (
        <>
          <div className="ed-mini-kpis">
            <div>
              <strong>{pct(s.Present)}</strong>
              <span>On time</span>
            </div>
            <div>
              <strong>{pct(s.Late + s['Half-day'])}</strong>
              <span>Late / half day</span>
            </div>
            <div>
              <strong>{pct(s.Absent)}</strong>
              <span>Absent</span>
            </div>
            <div>
              <strong>{minutesToHM(s.otMinutes)}</strong>
              <span>Overtime</span>
            </div>
          </div>
          <div className="ed-table-wrap">
            <table className="ed-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Status</th>
                  <th>In</th>
                  <th>Out</th>
                  <th>Hours</th>
                </tr>
              </thead>
              <tbody>
                {rows.length ? (
                  rows.map(({ date, holiday, r }) =>
                    r ? (
                      <tr key={date}>
                        <td>
                          {formatDate(date)} <span className="muted small">{weekday(date)}</span>
                        </td>
                        <td>
                          <StatusBadge status={r.status} />
                        </td>
                        <td>{toHHMM(r.checkIn, tz) || '—'}</td>
                        <td>{toHHMM(r.checkOut, tz) || '—'}</td>
                        <td>
                          {hoursDec(r.workMinutes)}
                          {r.otMinutes > 0 && <span className="ot-tag"> +{hoursDec(r.otMinutes)} OT</span>}
                        </td>
                      </tr>
                    ) : (
                      <tr key={date}>
                        <td>{formatDate(date)}</td>
                        <td>
                          <span className="badge badge-holiday">Holiday</span>
                        </td>
                        <td colSpan={3} className="muted">
                          {holiday}
                        </td>
                      </tr>
                    )
                  )
                ) : (
                  <tr>
                    <td colSpan={5} className="muted">
                      No attendance this month
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

// HR records time off for this employee (saved as approved; full-day leave is marked in the attendance register)
// Payroll tab side panel: HR enters / corrects a month's payroll (pre-filled with the saved or calculated figures)
const payFormFrom = (r) => ({
  month: r.month,
  salary: r.salary,
  workingDays: r.workingDays,
  presentDays: r.presentDays,
  absentDays: r.absentDays,
  leaveDays: r.leaveDays,
  lateDays: r.lateDays,
  otHours: r.otHours,
  netSalary: r.amount,
  issuedDate: r.payDate || '',
});

function PayrollFormCard({ employee, rows, onSaved }) {
  const [form, setForm] = useState(() => (rows[0] ? payFormFrom(rows[0]) : null));
  const [busy, setBusy] = useState(false);
  if (!form) return null;
  const row = rows.find((r) => r.month === form.month);
  const set = (k) => (ev) => setForm({ ...form, [k]: ev.target.value });
  const pickMonth = (ev) => setForm(payFormFrom(rows.find((r) => r.month === ev.target.value)));

  const save = async (ev) => {
    ev.preventDefault();
    setBusy(true);
    try {
      const { month, ...body } = form;
      await api.put(`/employees/${employee._id}/payroll/${month}`, { ...body, issuedDate: body.issuedDate || null });
      toast.success(`Payroll saved for ${monthLabel(month)}`);
      onSaved();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };
  const reset = async () => {
    try {
      await api.delete(`/employees/${employee._id}/payroll/${form.month}`);
      toast.success('Back to calculated figures');
      onSaved();
    } catch (err) {
      toast.error(errMsg(err));
    }
  };

  const num = (label, k, step = 'any') => (
    <label className="field">
      <span>{label}</span>
      <input type="number" min={0} step={step} value={form[k]} onChange={set(k)} required />
    </label>
  );
  return (
    <form className="ed-docs ed-newleave" onSubmit={save}>
      <h3>Payroll details</h3>
      <div className="form-grid">
        <label className="field">
          <span>Pay month</span>
          <select value={form.month} onChange={pickMonth}>
            {rows.map((r) => (
              <option key={r.month} value={r.month}>{monthLabel(r.month)}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Employee ID</span>
          <input value={employee.employeeId || ''} readOnly />
        </label>
        {num('Basic salary (₹)', 'salary')}
        <div className="ed-pay-pair">
          {num('Working days', 'workingDays')}
          {num('Present days', 'presentDays', 0.5)}
        </div>
        <div className="ed-pay-pair">
          {num('Absent days', 'absentDays', 0.5)}
          {num('Leave days', 'leaveDays', 0.5)}
        </div>
        <div className="ed-pay-pair">
          {num('Late arrivals', 'lateDays')}
          {num('Overtime hours', 'otHours', 0.1)}
        </div>
        {num('Net salary (₹)', 'netSalary')}
        <label className="field">
          <span>Salary issued date</span>
          <input type="date" value={form.issuedDate} min={`${form.month}-01`} onChange={set('issuedDate')} />
        </label>
      </div>
      <p className="muted small" style={{ margin: '0 0 10px' }}>
        {row?.saved ? 'Saved by HR for this month.' : 'Calculated from attendance. Change any figure and save.'} Leave the issued date empty if not paid yet.
      </p>
      <button className="btn btn-primary btn-block" disabled={busy}>
        <Check size={14} /> {busy ? 'Saving…' : 'Save payroll'}
      </button>
      {row?.saved && (
        <button type="button" className="btn btn-ghost btn-block" style={{ marginTop: 6 }} onClick={reset}>
          Use calculated figures
        </button>
      )}
    </form>
  );
}

function NewTimeOffCard({ employeeId, today, onSaved, editing, onCancel }) {
  const [form, setForm] = useState(() =>
    editing
      ? { leaveType: editing.leaveType, fromDate: editing.fromDate, toDate: editing.toDate, fromTime: editing.fromTime || '10:00', toTime: editing.toTime || '12:00', reason: editing.reason || '' }
      : blankLeave('Casual', today)
  );
  const [busy, setBusy] = useState(false);
  const save = async (ev) => {
    ev.preventDefault();
    setBusy(true);
    try {
      if (editing) await api.put(`/employees/${employeeId}/leaves/${editing._id}`, form);
      else await api.post(`/employees/${employeeId}/leaves`, form);
      toast.success(editing ? 'Time off updated' : 'Time off request sent to Leave Requests for approval');
      setForm(blankLeave('Casual', today));
      onSaved();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="ed-docs ed-newleave" onSubmit={save}>
      <h3>{editing ? 'Edit time off' : 'New time off'}</h3>
      <LeaveFormFields form={form} setForm={setForm} asList />
      <button className="btn btn-primary btn-block" disabled={busy}>
        <Check size={14} /> {busy ? 'Saving…' : editing ? 'Update time off' : 'Save time off'}
      </button>
      {editing && (
        <button type="button" className="btn btn-ghost btn-block" style={{ marginTop: 6 }} onClick={onCancel}>
          Cancel edit
        </button>
      )}
    </form>
  );
}

function TimeOffView({ employeeId, b, onEdit, onChanged }) {
  const remove = async (l) => {
    if (!window.confirm(`Delete this ${l.leaveType} time off?`)) return;
    try {
      await api.delete(`/employees/${employeeId}/leaves/${l._id}`);
      toast.success('Time off deleted');
      onChanged();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const [items, setItems] = useState(null);
  useEffect(() => {
    api
      .get('/leaves', { params: { employee: employeeId, status: 'All' } })
      .then(({ data }) => setItems(data.items))
      .catch((e) => toast.error(errMsg(e)));
  }, [employeeId]);
  return (
    <>
      <div className="ed-sec-head">
        <h3>Time off · this year</h3>
      </div>
      <div className="ed-mini-kpis">
        <div>
          <strong>
            {b.vacationUsedDays} / {b.allowance.vacation}
          </strong>
          <span>Vacation days used</span>
        </div>
        <div>
          <strong>
            {b.sickUsedDays} / {b.allowance.sick}
          </strong>
          <span>Sick days used</span>
        </div>
        <div>
          <strong>{(b.vacationScheduledHours + b.sickScheduledHours) / 8}</strong>
          <span>Days scheduled</span>
        </div>
        <div>
          <strong>{b.absencesThisYear}</strong>
          <span>Absences</span>
        </div>
      </div>
      {!items ? (
        <Loader />
      ) : (
        <div className="ed-table-wrap">
          <table className="ed-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>From</th>
                <th>To</th>
                <th>Days</th>
                <th>Reason</th>
                <th>Status</th>
                <th className="right">Action</th>
              </tr>
            </thead>
            <tbody>
              {items.length ? (
                items.map((l) => (
                  <tr key={l._id}>
                    <td>{l.leaveType}</td>
                    <td>{formatDate(l.fromDate)}</td>
                    <td>{formatDate(l.toDate)}</td>
                    <td>{leaveLength(l)}</td>
                    <td className="wrap">{l.reason}</td>
                    <td>
                      <LeaveStatus status={l.status} />
                    </td>
                    <td className="right nowrap">
                      {l.status === 'Pending' ? (
                        <>
                          <button className="icon-btn" title="Edit" aria-label="Edit time off" onClick={() => onEdit(l)}>
                            <Pencil size={14} />
                          </button>
                          <button className="icon-btn danger" title="Delete" aria-label="Delete time off" onClick={() => remove(l)}>
                            <Trash2 size={14} />
                          </button>
                        </>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="muted">
                    No leave requests
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function SlipModal({ employee, month, onClose }) {
  const [p, setP] = useState(null);
  useEffect(() => {
    api
      .get(`/employees/${employee._id}/payslip`, { params: { month } })
      .then(({ data }) => setP(data))
      .catch((e) => toast.error(errMsg(e)));
  }, [employee._id, month]);
  return (
    <Modal open title={`${employee.name} · ${monthLabel(month)}`} onClose={onClose} width={520}>
      {!p ? (
        <Loader />
      ) : (
        <>
          <div className="slip-meta" style={{ gridTemplateColumns: 'repeat(2,1fr)' }}>
            <div>
              <span>Working days</span>
              <strong>{p.workingDays}</strong>
            </div>
            <div>
              <span>Paid days</span>
              <strong>{p.paidDays}</strong>
            </div>
            <div>
              <span>LOP days</span>
              <strong>{p.lopDays}</strong>
            </div>
            <div>
              <span>Overtime</span>
              <strong>{minutesToHM(p.counts.otMinutes)}</strong>
            </div>
          </div>
          <table className="table slip">
            <tbody>
              {p.earnings.map(([n, v]) => (
                <tr key={n}>
                  <td>{n}</td>
                  <td className="num">{money(v)}</td>
                </tr>
              ))}
              {p.deductions.map(([n, v]) => (
                <tr key={n}>
                  <td>{n}</td>
                  <td className="num tone-text-red">− {money(v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="net-pay" style={{ marginTop: 14 }}>
            <span>Net pay</span>
            <strong>{money(p.netPay)}</strong>
          </div>
        </>
      )}
    </Modal>
  );
}

export default function EmployeeDashboard() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { settings } = useAuth();
  const tz = settings.timezone;
  const [list, setList] = useState([]);
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('overview');
  const [slip, setSlip] = useState(null);
  const [info, setInfo] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editLeave, setEditLeave] = useState(null); // time off row being edited in the side form
  const [leaveVer, setLeaveVer] = useState(0); // bumped after adding time off so the tables reload
  const [search, setSearch] = useState('');

  useEffect(() => {
    api
      .get('/employees', { params: { status: 'active', limit: 1000 } })
      .then(({ data: d }) => setList(d.items))
      .catch((e) => toast.error(errMsg(e)));
  }, []);

  // No id in the URL: open the first employee
  useEffect(() => {
    if (!id && list.length) navigate(`/employee-dashboard/${list[0]._id}`, { replace: true });
  }, [id, list, navigate]);

  const load = useCallback(() => {
    if (!id) return;
    setData(null);
    api
      .get(`/employees/${id}/overview`)
      .then(({ data: d }) => setData(d))
      .catch((e) => toast.error(errMsg(e)));
  }, [id]);

  useEffect(load, [load]);

  const next = () => {
    const i = list.findIndex((e) => e._id === id);
    if (list.length) navigate(`/employee-dashboard/${list[(i + 1) % list.length]._id}`);
  };

  const onSearch = (value) => {
    setSearch(value);
    const hit = list.find((e) => value.includes(e.employeeId) || e.name.toLowerCase() === value.toLowerCase());
    if (hit) {
      setSearch('');
      navigate(`/employee-dashboard/${hit._id}`);
    }
  };

  if (!id || !data) return <Loader />;
  const e = data.employee;
  const chartData = data.rates.map((r) => ({ ...r, label: shortMonth(r.month) }));

  return (
    <div className="ed">
      <div className="ed-top">
        <Link to="/employees" className="ed-back">
          <ArrowLeft size={20} /> <h1>Employees</h1>
        </Link>
        <div className="input-icon ed-search">
          <Search size={16} />
          <input list="ed-emps" placeholder="Search employee…" value={search} onChange={(ev) => onSearch(ev.target.value)} />
          <datalist id="ed-emps">
            {list.map((x) => (
              <option key={x._id} value={`${x.name} · ${x.employeeId}`} />
            ))}
          </datalist>
        </div>
      </div>

      <div className="ed-tabs">
        {TABS.map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>

      <div className="ed-grid">
        <div className="ed-main">
          <div className="ed-person">
            {e.photo ? <img className="ed-avatar ed-avatar-photo" src={e.photo} alt={e.name} /> : <span className="ed-avatar">{initials(e.name)}</span>}
            <div className="ed-person-text">
              <h2>{e.name}</h2>
              <span>{[e.designation, e.department].filter(Boolean).join(' · ')}</span>
              <div className={`ed-face ${e.hasFace ? 'on' : ''}`}>
                {e.hasFace ? 'CCTV face ID active · attendance is marked automatically when seen' : 'CCTV face ID not set · upload a photo on the Employees page'}
              </div>
            </div>
            <div className="ed-person-actions">
              <button className="ed-btn-outline" onClick={() => setInfo(true)}>
                Info
              </button>
              <button className="ed-btn-solid" onClick={next}>
                Next employee <ChevronRight size={14} />
              </button>
            </div>
          </div>

          {tab === 'overview' && (
            <>
              <div className="ed-sec-head">
                <h3>Attendance Rate</h3>
                <div className="ed-legend">
                  <i style={{ background: COLORS.onTime }} />
                  On time
                  <i style={{ background: COLORS.late }} />
                  Late
                  <i style={{ background: COLORS.absent }} />
                  Absent
                </div>
              </div>
              <div className="ed-chart">
                <ResponsiveContainer>
                  <BarChart data={chartData} barSize={24}>
                    <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                    <YAxis domain={[0, 100]} ticks={[0, 20, 40, 60, 80, 100]} tickFormatter={(v) => `${v} %`} tickLine={false} axisLine={false} fontSize={11} width={44} />
                    <Tooltip content={<RateTooltip />} cursor={{ fill: '#f6f5fd' }} />
                    <Bar dataKey="onTime" stackId="a" fill={COLORS.onTime} radius={[6, 6, 6, 6]} />
                    <Bar dataKey="late" stackId="a" fill={COLORS.late} radius={[6, 6, 6, 6]} />
                    <Bar dataKey="absent" stackId="a" fill={COLORS.absent} radius={[6, 6, 6, 6]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <PayrollTable rows={data.payroll} perPage={5} onSlip={setSlip} />
            </>
          )}
          {tab === 'attendance' && <AttendanceTabView employeeId={id} tz={tz} />}
          {tab === 'timeoff' && (
            <TimeOffView
              key={leaveVer}
              employeeId={id}
              b={data.balances}
              onEdit={setEditLeave}
              onChanged={() => {
                setEditLeave(null);
                setLeaveVer((v) => v + 1);
                load();
              }}
            />
          )}
          {tab === 'payroll' && (
            <>
              <PayrollTable rows={data.payroll} perPage={12} onSlip={setSlip} detailed employeeId={e.employeeId} />
              <p className="muted small" style={{ marginTop: 10 }}>
                Click a status to view that month&apos;s salary slip. {e.salaryType === 'Daily' ? `Daily wage: ${money(e.salary)} / day` : `Monthly salary: ${money(e.salary)}`}.
              </p>
            </>
          )}
          {tab === 'documents' && <DocsPanel employeeId={id} counts={data.documents} full onChanged={load} />}
          <Tiles b={data.balances} />
        </div>

        <aside className="ed-side">
          {tab === 'overview' && (
            <div className="ed-docs ed-details">
              <button className="btn btn-primary btn-sm ed-details-add" onClick={() => setEditing(true)}>
                <Pencil size={14} /> Add / Edit details
              </button>
              <h3>Employee Details</h3>
              <DetailsList e={e} shifts={settings?.shifts} />
            </div>
          )}
          {tab === 'payroll' && <PayrollFormCard key={id} employee={e} rows={data.payroll} onSaved={load} />}
          {tab === 'timeoff' && (
            <NewTimeOffCard
              key={`${id}-${editLeave?._id || 'new'}`}
              employeeId={id}
              today={todayInTz(tz)}
              editing={editLeave}
              onCancel={() => setEditLeave(null)}
              onSaved={() => {
                setEditLeave(null);
                setLeaveVer((v) => v + 1);
                load();
              }}
            />
          )}
        </aside>
      </div>

      {slip && <SlipModal employee={e} month={slip} onClose={() => setSlip(null)} />}
      {editing && (
        <DetailsForm
          e={e}
          shifts={settings?.shifts}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            load();
          }}
        />
      )}
      <Modal
        open={info}
        title={e.name}
        onClose={() => setInfo(false)}
        width={480}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setInfo(false)}>
              Close
            </button>
            <Link to="/employees" className="btn btn-primary">
              Edit on Employees page
            </Link>
          </>
        }
      >
        <DetailsList e={e} shifts={settings?.shifts} />
      </Modal>
    </div>
  );
}
