import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search, Pencil, Trash2, ChevronLeft, ChevronRight, ScanFace } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { Avatar, EmptyState, Modal, PageHeader, PersonCell } from '../components/UI';
import Loader from '../components/Loader';
import FaceEnrollModal from '../components/FaceEnrollModal';
import { useAuth } from '../context/AuthContext';
import { photoFromFile, photoFromUrl } from '../utils/face';
import { money, shiftText } from '../utils/format';

const EMPLOYMENT_TYPES = ['Full-time', 'Part-time', 'Contract', 'Intern', 'Probation'];
const NO_PHOTO = { busy: false, msg: '', tone: '', descriptors: null };

const EMPTY = {
  name: '',
  email: '',
  employeeId: '',
  phone: '',
  department: '',
  designation: '',
  reportingManager: '',
  bank: { accountNumber: '', ifsc: '', upi: '' },
  joinDate: '',
  salaryType: 'Monthly',
  salary: '',
  gender: '',
  dob: '',
  address: '',
  shift: 'full',
  workHours: 8,
  employmentType: 'Full-time',
  photo: '',
  pin: '',
  status: 'active',
  permissions: { kiosk: true, face: true },
};

export default function Employees() {
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ total: 0, pages: 1 });
  const [departments, setDepartments] = useState([]);
  const [filters, setFilters] = useState({ q: '', department: '', status: '', page: 1 });
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState({ open: false, editing: null });
  const [faceFor, setFaceFor] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [photoState, setPhotoState] = useState(NO_PHOTO);
  const { settings } = useAuth();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [{ data }, deps] = await Promise.all([
        api.get('/employees', { params: { ...filters, limit: 10, photos: 1 } }),
        api.get('/employees/departments'),
      ]);
      setItems(data.items);
      setMeta({ total: data.total, pages: data.pages });
      setDepartments(deps.data);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    const id = setTimeout(load, 250); // debounce search typing
    return () => clearTimeout(id);
  }, [load]);

  const openCreate = () => {
    setForm(EMPTY);
    setPhotoState(NO_PHOTO);
    setModal({ open: true, editing: null });
  };

  const openEdit = (emp) => {
    setForm({ ...EMPTY, ...emp, permissions: { ...EMPTY.permissions, ...emp.permissions }, bank: { ...EMPTY.bank, ...emp.bank }, salary: emp.salary ?? '', workHours: emp.workHours ?? 8, pin: '' });
    setPhotoState(NO_PHOTO);
    setModal({ open: true, editing: emp });
  };

  // Photo is only accepted if it shows exactly one face; that face is enrolled for CCTV on save
  const pickPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-picking the same file
    if (!file) return;
    setPhotoState({ ...NO_PHOTO, busy: true, msg: 'Checking the face and dress in the photo… (first check downloads a model, may take a minute)' });
    try {
      const { photo, descriptors } = await photoFromFile(file);
      setForm((f) => ({ ...f, photo }));
      setPhotoState({ busy: false, msg: 'Face found. It will be used for CCTV attendance.', tone: 'ok', descriptors });
    } catch (err) {
      setForm((f) => ({ ...f, photo: modal.editing?.photo || '' })); // drop any earlier pick; only a verified photo is saved
      setPhotoState({ ...NO_PHOTO, msg: err.message || 'Could not read the photo', tone: 'err', rejected: err.result || null });
    }
  };

  // Admin override for a photo that failed only the quality/dress check (one clear face was still found)
  const keepRejected = () => {
    setForm((f) => ({ ...f, photo: photoState.rejected.photo }));
    setPhotoState({ busy: false, msg: 'Photo kept by admin. It will be used for CCTV attendance.', tone: 'ok', descriptors: photoState.rejected.descriptors });
  };

  // Saved employee's existing photo -> enrol that face on save
  const useSavedPhoto = async () => {
    setPhotoState({ ...NO_PHOTO, busy: true, msg: 'Checking the face in the saved photo…' });
    try {
      const { descriptors } = await photoFromUrl(form.photo);
      setPhotoState({ busy: false, msg: 'Face found. It will be enrolled for CCTV attendance when you save.', tone: 'ok', descriptors });
    } catch (err) {
      setPhotoState({ ...NO_PHOTO, msg: err.message || 'Could not read the photo', tone: 'err' });
    }
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = { ...form, salary: Number(form.salary) || 0, workHours: Number(form.workHours) || 0 };
      if (!payload.pin) delete payload.pin;
      else if (!/^\d{4}$/.test(payload.pin)) throw new Error('Kiosk PIN must be exactly 4 digits');
      const { data: saved } = modal.editing
        ? await api.put(`/employees/${modal.editing._id}`, payload)
        : await api.post('/employees', payload);
      if (photoState.descriptors) {
        try {
          await api.put(`/employees/${saved._id}/face`, { descriptors: photoState.descriptors });
        } catch (err) {
          toast.error(`Saved, but face enrolment failed: ${errMsg(err)}`);
        }
      }
      toast.success(modal.editing ? 'Employee updated' : 'Employee added');
      setModal({ open: false, editing: null });
      load();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      await api.delete(`/employees/${confirm._id}`);
      toast.success('Employee deleted');
      setConfirm(null);
      load();
    } catch (err) {
      toast.error(errMsg(err));
    }
  };

  const setF = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const setFilter = (k) => (e) => setFilters({ ...filters, [k]: e.target.value, page: 1 });

  return (
    <>
      <PageHeader
        title="Employees"
        subtitle={`${meta.total} employee${meta.total === 1 ? '' : 's'} in the directory`}
        actions={
          <button className="btn btn-primary" onClick={openCreate}>
            <Plus size={16} /> Add New Employee
          </button>
        }
      />

      <div className="card">
        <div className="toolbar">
          <div className="input-icon grow">
            <Search size={16} />
            <input placeholder="Search by name, email, ID or designation…" value={filters.q} onChange={setFilter('q')} />
          </div>
          <select value={filters.department} onChange={setFilter('department')}>
            <option value="">All departments</option>
            {departments.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
          <select value={filters.status} onChange={setFilter('status')}>
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>

        {loading ? (
          <Loader />
        ) : items.length === 0 ? (
          <EmptyState title="No employees found" text="Try a different search or add a new employee." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Employee ID</th>
                  <th>Employee Name</th>
                  <th>Department</th>
                  <th>Designation</th>
                  <th className="num">Salary</th>
                  <th>Shift Timing</th>
                  <th>Employment Status</th>
                  <th className="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((emp) => (
                  <tr key={emp._id}>
                    <td className="mono">{emp.employeeId}</td>
                    <td>
                      <Link to={`/employee-dashboard/${emp._id}`} className="link-btn" title="Open employee dashboard">
                        <PersonCell name={emp.name} sub={emp.email} photo={emp.photo} />
                      </Link>
                    </td>
                    <td>{emp.department || '—'}</td>
                    <td>{emp.designation || '—'}</td>
                    <td className="num">{emp.salary ? `${money(emp.salary)}${emp.salaryType === 'Daily' ? ' / day' : ''}` : '—'}</td>
                    <td className="nowrap">{shiftText(emp.shift, settings?.shifts)}</td>
                    <td className="nowrap">
                      <span className="badge badge-muted">{emp.employmentType || 'Full-time'}</span>{' '}
                      <span className={`badge ${emp.status === 'active' ? 'badge-present' : 'badge-muted'}`}>{emp.status === 'active' ? 'Active' : 'Inactive'}</span>
                    </td>
                    <td className="right nowrap">
                      <button className="icon-btn" title={emp.hasFace ? 'Face enrolled · re-enrol' : 'Face enrolment (not set)'} onClick={() => setFaceFor(emp)}>
                        <ScanFace size={16} />
                      </button>
                      <button className="icon-btn" title="Edit" onClick={() => openEdit(emp)}>
                        <Pencil size={16} />
                      </button>
                      <button className="icon-btn danger" title="Delete" onClick={() => setConfirm(emp)}>
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {meta.pages > 1 && (
          <div className="pagination">
            <span className="muted small">
              Page {filters.page} of {meta.pages}
            </span>
            <button
              className="btn btn-ghost btn-sm"
              disabled={filters.page <= 1}
              onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
            >
              <ChevronLeft size={16} /> Prev
            </button>
            <button
              className="btn btn-ghost btn-sm"
              disabled={filters.page >= meta.pages}
              onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
            >
              Next <ChevronRight size={16} />
            </button>
          </div>
        )}
      </div>

      <Modal
        open={modal.open}
        title={modal.editing ? 'Edit Employee Details' : 'Add New Employee'}
        onClose={() => setModal({ open: false, editing: null })}
        width={680}
      >
        <form onSubmit={save}>
          <div className="form-grid">
            <div className="photo-field">
              <Avatar name={form.name || '?'} photo={form.photo} size={72} />
              <div>
                <label className="btn btn-outline btn-sm">
                  {form.photo ? 'Change photo' : 'Upload photo'}
                  <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={pickPhoto} disabled={photoState.busy} />
                </label>{' '}
                {form.photo && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setForm({ ...form, photo: '' }); setPhotoState(NO_PHOTO); }}>
                    Remove
                  </button>
                )}{' '}
                {modal.editing && form.photo && !photoState.descriptors && (
                  <button type="button" className="btn btn-outline btn-sm" onClick={useSavedPhoto} disabled={photoState.busy}>
                    <ScanFace size={14} /> {modal.editing.hasFace ? 'Re-enrol face from photo' : 'Enrol face from photo'}
                  </button>
                )}
                {photoState.rejected && (
                  <button type="button" className="btn btn-outline btn-sm" onClick={keepRejected}>
                    Use this photo anyway
                  </button>
                )}
                <div className={`hint muted ${photoState.tone}`}>
                  {photoState.msg || 'Professional head-and-shoulders photo: face the camera, eyes open, plain background, good light. Casual photos are rejected. Used as profile picture and for CCTV face attendance.'}
                </div>
              </div>
            </div>
            <label className="field">
              <span>Employee name *</span>
              <input value={form.name} onChange={setF('name')} required />
            </label>
            <label className="field">
              <span>Employee ID *</span>
              <input value={form.employeeId} onChange={setF('employeeId')} placeholder="EMP009" required />
            </label>
            <label className="field">
              <span>Gender</span>
              <select value={form.gender} onChange={setF('gender')}>
                <option value="">Select…</option>
                <option>Male</option>
                <option>Female</option>
                <option>Other</option>
              </select>
            </label>
            <label className="field">
              <span>Date of birth</span>
              <input type="date" value={form.dob} onChange={setF('dob')} max={new Date().toISOString().slice(0, 10)} />
            </label>
            <label className="field">
              <span>Email *</span>
              <input type="email" value={form.email} onChange={setF('email')} required />
            </label>
            <label className="field">
              <span>Mobile number</span>
              <input type="tel" value={form.phone} onChange={setF('phone')} placeholder="98765 43210" />
            </label>
            <label className="field" style={{ gridColumn: '1 / -1' }}>
              <span>Address</span>
              <textarea rows={2} maxLength={300} value={form.address} onChange={setF('address')} />
            </label>
            <label className="field">
              <span>Department</span>
              <input value={form.department} onChange={setF('department')} list="dept-list" />
              <datalist id="dept-list">
                {departments.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </label>
            <label className="field">
              <span>Designation / Job role</span>
              <input value={form.designation} onChange={setF('designation')} />
            </label>
            <label className="field">
              <span>Reporting manager</span>
              <input value={form.reportingManager} onChange={setF('reportingManager')} maxLength={100} />
            </label>
            <details className="details-group" style={{ gridColumn: '1 / -1' }} open={!!(form.bank.accountNumber || form.bank.ifsc || form.bank.upi)}>
              <summary>Bank Details</summary>
              <div className="form-grid">
                {[
                  ['Bank account number', 'accountNumber', { inputMode: 'numeric', pattern: '\\d{9,18}', title: '9–18 digits' }],
                  ['IFSC code', 'ifsc', { placeholder: 'SBIN0001234', maxLength: 11, style: { textTransform: 'uppercase' } }],
                  ['UPI ID or mobile number', 'upi', { placeholder: 'name@bank or 9876543210' }],
                ].map(([label, k, props]) => (
                  <label className="field" key={k}>
                    <span>{label}</span>
                    <input value={form.bank[k]} onChange={(ev) => setForm((f) => ({ ...f, bank: { ...f.bank, [k]: ev.target.value } }))} {...props} />
                  </label>
                ))}
              </div>
            </details>
            <label className="field">
              <span>Joining date</span>
              <input type="date" value={form.joinDate} onChange={setF('joinDate')} />
            </label>
            <label className="field">
              <span>Salary method</span>
              <select value={form.salaryType || 'Monthly'} onChange={setF('salaryType')}>
                <option value="Monthly">Monthly (fixed salary)</option>
                <option value="Daily">Daily (paid per day worked)</option>
              </select>
            </label>
            <label className="field">
              <span>{form.salaryType === 'Daily' ? 'Wage per day (₹)' : 'Monthly salary (₹)'}</span>
              <input type="number" min="0" step="any" value={form.salary} onChange={setF('salary')} />
            </label>
            <label className="field">
              <span>Shift timing</span>
              <select value={form.shift} onChange={setF('shift')}>
                {['full', 'morning', 'afternoon'].map((k) => (
                  <option key={k} value={k}>{shiftText(k, settings?.shifts)}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Working hours (per day)</span>
              <input type="number" min="0" max="24" step="0.5" value={form.workHours} onChange={setF('workHours')} />
            </label>
            <label className="field">
              <span>Employment type</span>
              <select value={form.employmentType} onChange={setF('employmentType')}>
                {EMPLOYMENT_TYPES.map((t) => (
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
            <label className="field">
              <span>{modal.editing ? `Kiosk PIN (${modal.editing.hasPin ? 'set · enter to change' : 'not set'})` : 'Kiosk PIN (4 digits, default 1234)'}</span>
              <input inputMode="numeric" maxLength={4} value={form.pin} onChange={setF('pin')} placeholder="e.g. 4821" />
            </label>
          </div>
          <div className="perm-row">
            <span className="perm-title">Attendance permissions</span>
            <label className="check">
              <input type="checkbox" checked={form.permissions.kiosk} onChange={(e) => setForm({ ...form, permissions: { ...form.permissions, kiosk: e.target.checked } })} />
              Kiosk (PIN)
            </label>
            <label className="check">
              <input type="checkbox" checked={form.permissions.face} onChange={(e) => setForm({ ...form, permissions: { ...form.permissions, face: e.target.checked } })} />
              Face recognition cameras
            </label>
          </div>
          <div className="modal-foot inline">
            <button type="button" className="btn btn-ghost" onClick={() => setModal({ open: false, editing: null })}>
              Cancel
            </button>
            <button className="btn btn-primary" disabled={saving || photoState.busy}>
              {saving ? 'Saving…' : modal.editing ? 'Save changes' : 'Add employee'}
            </button>
          </div>
        </form>
      </Modal>

      {faceFor && (
        <FaceEnrollModal
          employee={faceFor}
          onClose={() => setFaceFor(null)}
          onSaved={() => {
            setFaceFor(null);
            load();
          }}
        />
      )}

      <Modal
        open={!!confirm}
        title="Delete employee?"
        onClose={() => setConfirm(null)}
        width={440}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button className="btn btn-danger" onClick={remove}>
              Delete permanently
            </button>
          </>
        }
      >
        <p>
          This permanently removes <strong>{confirm?.name}</strong> along with all their attendance and leave history.
          To keep history, set the employee to <em>Inactive</em> instead.
        </p>
      </Modal>
    </>
  );
}
