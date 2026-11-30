import { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { PageHeader } from '../components/UI';
import Loader from '../components/Loader';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function Section({ title, text, children }) {
  return (
    <section className="card settings-section">
      <div className="settings-head">
        <h3>{title}</h3>
        {text && <p className="muted small">{text}</p>}
      </div>
      <div className="form-grid">{children}</div>
    </section>
  );
}

export default function Settings() {
  const { setSettings } = useAuth();
  const [s, setS] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .get('/settings')
      .then(({ data }) => setS(data))
      .catch((e) => toast.error(errMsg(e)));
  }, []);

  if (!s) return <Loader />;

  const set = (k) => (e) => setS({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const setShift = (i, k) => (e) => setS({ ...s, shifts: s.shifts.map((sh, j) => (j === i ? { ...sh, [k]: e.target.value } : sh)) });
  const setCam = (i, k) => (e) => setS({ ...s, cameras: s.cameras.map((c, j) => (j === i ? { ...c, [k]: e.target.value } : c)) });
  const toggleDay = (d) =>
    setS({ ...s, weeklyOffDays: s.weeklyOffDays.includes(d) ? s.weeklyOffDays.filter((x) => x !== d) : [...s.weeklyOffDays, d] });

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.put('/settings', s);
      setS(data);
      setSettings?.(data);
      toast.success('Settings saved');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save}>
      <PageHeader
        title="Settings"
        subtitle="Company rules for shifts, late arrivals, payroll and face-recognition cameras"
        actions={
          <button className="btn btn-primary" disabled={saving}>
            <Save size={15} /> {saving ? 'Saving…' : 'Save settings'}
          </button>
        }
      />

      <Section title="Company">
        <label className="field">
          <span>Company name</span>
          <input value={s.company} onChange={set('company')} />
        </label>
        <label className="field">
          <span>Timezone</span>
          <input value={s.timezone} onChange={set('timezone')} placeholder="Asia/Kolkata" />
        </label>
      </Section>

      <Section title="Shifts & working days" text="Clock-in opens before each shift; anyone clocking in after start + grace minutes is marked Late.">
        {s.shifts.map((sh, i) => (
          <div key={sh.key} className="field">
            <span>{sh.label} shift</span>
            <div className="inline-pair">
              <input type="time" value={sh.start} onChange={setShift(i, 'start')} required />
              <span className="muted">to</span>
              <input type="time" value={sh.end} onChange={setShift(i, 'end')} required />
            </div>
          </div>
        ))}
        <label className="field">
          <span>Clock-in opens (minutes before shift)</span>
          <input type="number" min="0" max="180" value={s.openEarlyMinutes} onChange={set('openEarlyMinutes')} />
        </label>
        <label className="field">
          <span>Expected working hours per day</span>
          <input type="number" min="1" max="16" step="0.5" value={s.expectedDailyHours} onChange={set('expectedDailyHours')} />
        </label>
        <div className="field">
          <span>Weekly off days</span>
          <div className="day-pills">
            {DAYS.map((d, i) => (
              <button type="button" key={d} className={`day-pill ${s.weeklyOffDays.includes(i) ? 'on' : ''}`} onClick={() => toggleDay(i)}>
                {d}
              </button>
            ))}
          </div>
        </div>
      </Section>

      <Section title="Late arrival alerts" text="Shown under the bell in the top bar as people clock in late (kiosk, face camera or workspace).">
        <label className="field">
          <span>Grace period (minutes)</span>
          <input type="number" min="0" max="120" value={s.lateGraceMinutes} onChange={set('lateGraceMinutes')} />
        </label>
        <label className="check field-check">
          <input type="checkbox" checked={!!s.lateAlerts} onChange={set('lateAlerts')} /> Send in-app late arrival alerts
        </label>
      </Section>

      <Section title="Salary deductions">
        <label className="field">
          <span>Professional tax (₹ / month)</span>
          <input type="number" min="0" value={s.professionalTax} onChange={set('professionalTax')} />
        </label>
        <label className="field">
          <span>Professional tax applies above salary (₹)</span>
          <input type="number" min="0" value={s.professionalTaxThreshold} onChange={set('professionalTaxThreshold')} />
        </label>
        <label className="field">
          <span>Salary issued on (day of next month, 1–28)</span>
          <input type="number" min="1" max="28" value={s.salaryPayDay ?? 1} onChange={set('salaryPayDay')} />
        </label>
      </Section>

      <Section
        title="Face recognition"
        text="A face is accepted only at or above the minimum confidence, and only when no other employee is a near-equal match. Higher = stricter (fewer wrong matches, more “Unknown”). 50% suits most webcams; try 45% for distant CCTV."
      >
        <label className="field">
          <span>Minimum recognition confidence ({Math.round((1 - s.faceMatchThreshold) * 100)}%)</span>
          <input
            type="range"
            min="30"
            max="70"
            step="1"
            value={Math.round((1 - s.faceMatchThreshold) * 100)}
            onChange={(e) => setS({ ...s, faceMatchThreshold: Math.round(100 - Number(e.target.value)) / 100 })}
          />
        </label>
        <label className="field">
          <span>Duplicate prevention: ignore the same person on any camera for (minutes)</span>
          <input type="number" min="0" max="60" value={s.faceCooldownMinutes} onChange={set('faceCooldownMinutes')} />
        </label>
      </Section>

      <section className="card settings-section">
        <div className="settings-head">
          <h3>CCTV cameras</h3>
          <p className="muted small">
            RTSP stream of each IP / CCTV camera, e.g. <code>rtsp://user:pass@192.168.1.64:554/Streaming/Channels/101</code>. The server relays it with
            ffmpeg; pick it on the Face Attendance page. Entry cameras clock people in, exit cameras clock them out, toggle does both.
          </p>
        </div>
        {s.cameras.map((c, i) => (
          <div className="camera-row" key={c.id || i}>
            <input placeholder="Name (e.g. Main gate)" value={c.name} onChange={setCam(i, 'name')} required />
            <input placeholder="rtsp://…" value={c.rtspUrl} onChange={setCam(i, 'rtspUrl')} required />
            <select value={c.mode} onChange={setCam(i, 'mode')}>
              <option value="entry">Entry</option>
              <option value="exit">Exit</option>
              <option value="auto">Entry &amp; exit (toggle)</option>
            </select>
            <button type="button" className="icon-btn danger" title="Remove camera" onClick={() => setS({ ...s, cameras: s.cameras.filter((_, j) => j !== i) })}>
              <Trash2 size={16} />
            </button>
          </div>
        ))}
        <button type="button" className="btn btn-outline" onClick={() => setS({ ...s, cameras: [...s.cameras, { id: `cam${Date.now()}`, name: '', rtspUrl: '', mode: 'entry' }] })}>
          <Plus size={15} /> Add camera
        </button>
      </section>
    </form>
  );
}
