import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { KeyRound, Pencil } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Avatar, PageHeader } from '../components/UI';
import { formatDate } from '../utils/format';

export default function Profile() {
  const { user, setUser, isAdmin } = useAuth();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(null); // null = viewing, object = editing draft
  const [saving, setSaving] = useState(false);
  const [params, setParams] = useSearchParams();

  const startEdit = () =>
    setEdit({ name: user.name || '', phone: user.phone || '', designation: user.designation || '', address: user.address || '' });

  // Sidebar "Edit profile" button links to /profile?edit=1
  useEffect(() => {
    if (params.get('edit')) {
      startEdit();
      setParams({}, { replace: true });
    }
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.put('/auth/profile', edit);
      setUser((u) => ({ ...u, ...data.user, photo: data.user.photo ?? u?.photo }));
      setEdit(null);
      toast.success(data.message);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (form.newPassword !== form.confirm) return toast.error('New passwords do not match');
    setBusy(true);
    try {
      const { data } = await api.put('/auth/password', {
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      });
      toast.success(data.message);
      setForm({ currentPassword: '', newPassword: '', confirm: '' });
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const rows = [
    ['Email', user.email],
    ['Role', isAdmin ? 'Administrator' : 'Employee'],
    ['Phone', user.phone],
    ['Address', user.address],
    ...(isAdmin
      ? []
      : [
          ['Employee ID', user.employeeId],
          ['Department', user.department],
          ['Designation', user.designation],
          ['Joined', user.joinDate ? formatDate(user.joinDate) : ''],
        ]),
  ];

  return (
    <>
      <PageHeader title="My Profile" subtitle="Your account details and security settings" />
      <div className="grid-2">
        {edit ? (
          <form className="card" onSubmit={saveProfile}>
            <div className="card-head">
              <h3>
                <Pencil size={18} /> Edit profile
              </h3>
            </div>
            {[
              ['name', 'Full name', 'text'],
              ['phone', 'Phone', 'tel'],
              ['designation', 'Designation', 'text'],
            ].map(([k, label, type]) => (
              <label className="field" key={k}>
                <span>{label}</span>
                <input
                  type={type}
                  value={edit[k]}
                  required={k === 'name'}
                  maxLength={100}
                  onChange={(e) => setEdit({ ...edit, [k]: e.target.value })}
                />
              </label>
            ))}
            <label className="field">
              <span>Address</span>
              <textarea rows={3} maxLength={300} value={edit.address} onChange={(e) => setEdit({ ...edit, address: e.target.value })} />
            </label>
            <label className="field">
              <span>Email (login — cannot be changed here)</span>
              <input type="email" value={user.email} disabled />
            </label>
            {[
              ['Role', isAdmin ? 'Administrator' : 'Employee'],
              ['Employee ID', user.employeeId],
              ['Department', user.department],
              ['Joined date', user.joinDate ? formatDate(user.joinDate) : ''],
            ].map(([label, v]) => (
              <label className="field" key={label}>
                <span>{label}</span>
                <input value={v || '—'} disabled />
              </label>
            ))}
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save changes'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setEdit(null)} disabled={saving}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
        <div className="card">
          <div className="profile-head">
            <Avatar name={user.name} photo={user.photo} size={64} />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <h3>{user.name}</h3>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={startEdit}
                  title="Edit profile"
                  aria-label="Edit profile"
                >
                  <Pencil size={15} />
                </button>
              </div>
              <span className="muted">{user.designation || (isAdmin ? 'Administrator' : 'Employee')}</span>
            </div>
          </div>
          <dl className="details">
            {rows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v || '—'}</dd>
              </div>
            ))}
          </dl>
        </div>
        )}

        <form className="card" onSubmit={submit}>
          <div className="card-head">
            <h3>
              <KeyRound size={18} /> Change password
            </h3>
          </div>
          <label className="field">
            <span>Current password</span>
            <input
              type="password"
              autoComplete="current-password"
              value={form.currentPassword}
              onChange={(e) => setForm({ ...form, currentPassword: e.target.value })}
              required
            />
          </label>
          <label className="field">
            <span>New password</span>
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={form.newPassword}
              onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
              required
            />
          </label>
          <label className="field">
            <span>Confirm new password</span>
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={form.confirm}
              onChange={(e) => setForm({ ...form, confirm: e.target.value })}
              required
            />
          </label>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Updating…' : 'Update password'}
          </button>
        </form>
      </div>
    </>
  );
}
