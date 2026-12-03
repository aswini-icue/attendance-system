import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LogIn, LogOut, RefreshCw, ScanFace, Undo2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { EmptyState, Modal, PageHeader, PersonCell } from '../components/UI';
import Loader from '../components/Loader';
import { formatTime, todayInTz } from '../utils/format';

// Entry / exit events recorded by the face-recognition cameras, with manual correction by HR
export default function EntryLog() {
  const { settings } = useAuth();
  const [date, setDate] = useState(todayInTz(settings.timezone));
  const [items, setItems] = useState(null);
  const [photos, setPhotos] = useState({});
  const [fix, setFix] = useState(null); // event being corrected
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api
      .get('/access-logs', { params: { date } })
      .then(({ data }) => { setItems(data.items); setPhotos(data.photos || {}); })
      .catch((e) => toast.error(errMsg(e)));
  }, [date]);

  useEffect(() => {
    setItems(null);
    load();
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [load]);

  const correct = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post(`/access-logs/${fix._id}/void`, { note });
      toast.success(data.message);
      setFix(null);
      setNote('');
      load();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const valid = items?.filter((x) => x.ok && !x.voidedAt) || [];
  const entries = valid.filter((x) => x.direction === 'entry').length;
  const exits = valid.filter((x) => x.direction === 'exit').length;
  const corrected = items?.filter((x) => x.voidedAt).length || 0;

  return (
    <>
      <PageHeader
        title="Entry / Exit Log"
        subtitle="Every person recognised by the face-recognition cameras. Correct a wrong recognition with “Correct”."
        actions={
          <>
            <input type="date" value={date} max={todayInTz(settings.timezone)} onChange={(e) => e.target.value && setDate(e.target.value)} />
            <button className="btn btn-outline" onClick={load}>
              <RefreshCw size={15} /> Refresh
            </button>
            <Link className="btn btn-primary" to="/face">
              <ScanFace size={15} /> Open Face Attendance
            </Link>
          </>
        }
      />
      <div className="card flush">
        <div className="card-head padded">
          <strong>
            {entries} entries · {exits} exits{corrected ? ` · ${corrected} corrected` : ''}
          </strong>
        </div>
        {!items ? (
          <Loader />
        ) : !items.length ? (
          <EmptyState title="No camera activity" text="Nobody was recognised by a camera on this day." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Employee</th>
                  <th>Direction</th>
                  <th>Camera</th>
                  <th className="num">Confidence</th>
                  <th>Result</th>
                  <th className="right">Correction</th>
                </tr>
              </thead>
              <tbody>
                {items.map((x) => (
                  <tr key={x._id} className={x.voidedAt ? 'row-voided' : ''}>
                    <td className="mono nowrap">{formatTime(x.at, settings.timezone)}</td>
                    <td>
                      <PersonCell name={x.employee?.name || 'Deleted employee'} sub={x.employee?.employeeId} photo={photos[x.employee?._id]} />
                    </td>
                    <td>
                      <span className={`badge ${x.direction === 'entry' ? 'badge-present' : 'badge-leave'}`}>
                        {x.direction === 'entry' ? <LogIn size={12} /> : <LogOut size={12} />} {x.direction}
                      </span>
                    </td>
                    <td>{x.camera}</td>
                    <td className="num mono">{x.confidence ?? (x.distance != null ? Math.round((1 - x.distance) * 100) : '—')}%</td>
                    <td className="wrap">
                      <span className={x.ok ? '' : 'warn-text'}>{x.message}</span>
                      {x.voidedAt && (
                        <div className="small warn-text">
                          Corrected by {x.voidedBy?.name || 'HR'}: {x.voidNote}
                        </div>
                      )}
                    </td>
                    <td className="right nowrap">
                      {x.voidedAt ? (
                        <Link className="link small" to={`/attendance?date=${x.date}`}>
                          Fix in register →
                        </Link>
                      ) : (
                        <button className="btn btn-ghost btn-sm" onClick={() => setFix(x)}>
                          <Undo2 size={14} /> Correct
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={!!fix}
        title="Correct camera event"
        onClose={() => setFix(null)}
        width={480}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setFix(null)}>
              Cancel
            </button>
            <button className="btn btn-danger" form="void-form" disabled={busy || !note.trim()}>
              {busy ? 'Saving…' : 'Mark as wrong & undo'}
            </button>
          </>
        }
      >
        {fix && (
          <form id="void-form" onSubmit={correct}>
            <p style={{ marginTop: 0 }}>
              The camera recorded <strong>{fix.employee?.name}</strong> — <strong>{fix.direction}</strong> at {formatTime(fix.at, settings.timezone)} on{' '}
              {fix.camera}. Marking it wrong {fix.ok ? `undoes that ${fix.direction === 'entry' ? 'clock-in' : 'clock-out'}` : 'keeps it out of the counts'}.
              The event stays in the log with your note. Record the right person or time in the Attendance Register.
            </p>
            <label className="field">
              <span>Reason *</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Recognised as wrong person (it was Ravi)" maxLength={300} autoFocus />
            </label>
          </form>
        )}
      </Modal>
    </>
  );
}
