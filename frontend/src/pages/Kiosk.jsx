import { useState } from 'react';
import axios from 'axios';
import toast from 'react-hot-toast';
import { ScanFace } from 'lucide-react';
import { errMsg } from '../api/client';

// Device activation for Face Attendance (webcam / CCTV). The device uses its own token
// (not a user session), stored on this device only.
const KEY = 'kioskToken';
export const kiosk = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api' });
kiosk.interceptors.request.use((cfg) => {
  const t = localStorage.getItem(KEY);
  if (t) cfg.headers.Authorization = `Bearer ${t}`;
  return cfg;
});

export function Activate({ onDone }) {
  const [form, setForm] = useState({ email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await kiosk.post('/kiosk/activate', form);
      localStorage.setItem(KEY, data.token);
      toast.success(`Device activated by ${data.activatedBy}`);
      onDone();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="kiosk-activate">
      <form className="card" onSubmit={submit}>
        <div className="ot-choice-icon" style={{ marginBottom: 12 }}>
          <ScanFace size={20} />
        </div>
        <h2>Activate this device for Face Attendance</h2>
        <p className="muted small">An admin signs in once. After that, this device marks attendance from the camera. No one is logged in on this device.</p>
        <label className="field">
          <span>Admin email</span>
          <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
        </label>
        <label className="field">
          <span>Admin password</span>
          <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
        </label>
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'Activating…' : 'Activate device'}
        </button>
      </form>
    </div>
  );
}
