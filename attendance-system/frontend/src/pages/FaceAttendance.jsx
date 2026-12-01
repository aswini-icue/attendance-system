import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { CalendarCheck, LogIn, LogOut, ScanFace, UserX } from 'lucide-react';
import { errMsg } from '../api/client';
import { Activate, kiosk } from './Kiosk';
import { detectFaces, drawBoxes, loadFaceModels } from '../utils/face';

// Automatic attendance from a camera: this device's webcam, or a CCTV (RTSP) camera relayed by the server.
// Each recognised face clocks the person in (entry) or out (exit). Uses the kiosk device activation.
const KEY = 'kioskToken';
const SCAN_MS = 1200;
const MAX_FACES = 3; // faces sent to the server per scan
const REUSE_MS = 8000; // reuse a recent result for the same face instead of asking the server again

const dist = (a, b) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0));
const timeStr = (d) => new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });

export default function FaceAttendance() {
  const navigate = useNavigate();
  const [active, setActive] = useState(!!localStorage.getItem(KEY));
  const [webcams, setWebcams] = useState([]);
  const [cctv, setCctv] = useState([]);
  const [source, setSource] = useState(''); // 'webcam:<deviceId>' | 'cctv:<id>'
  const [mode, setMode] = useState('auto');
  const [status, setStatus] = useState('Loading face models…');
  const [events, setEvents] = useState([]);
  const [clock, setClock] = useState(new Date());
  const video = useRef(null);
  const img = useRef(null);
  const overlay = useRef(null);
  const recent = useRef([]); // [{ descriptor, label, color, at }]

  useEffect(() => {
    const id = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  // Models + list of sources
  useEffect(() => {
    if (!active) return;
    loadFaceModels()
      .then(() => setStatus('Ready'))
      .catch((e) => setStatus(`Could not load face models: ${e.message}`));
    kiosk
      .get('/kiosk/cameras')
      .then(({ data }) => setCctv(data))
      .catch((e) => {
        if (e.response?.status === 401) {
          localStorage.removeItem(KEY);
          setActive(false);
        }
        toast.error(errMsg(e));
      });
    navigator.mediaDevices
      ?.getUserMedia({ video: true })
      .then((s) => {
        s.getTracks().forEach((t) => t.stop()); // permission first, so device labels are visible
        return navigator.mediaDevices.enumerateDevices();
      })
      .then((list) => {
        const cams = list.filter((d) => d.kind === 'videoinput');
        setWebcams(cams);
        setSource((cur) => cur || (cams[0] ? `webcam:${cams[0].deviceId}` : ''));
      })
      .catch(() => setWebcams([]));
  }, [active]);

  const cam = source.startsWith('cctv:') ? cctv.find((c) => `cctv:${c.id}` === source) : null;
  const cameraName = cam ? cam.name : webcams.find((w) => `webcam:${w.deviceId}` === source)?.label || 'Webcam';
  const effectiveMode = cam ? cam.mode : mode;

  // Start the selected webcam
  useEffect(() => {
    if (!source.startsWith('webcam:')) return undefined;
    let stream;
    let stopped = false;
    navigator.mediaDevices
      .getUserMedia({ video: { deviceId: { exact: source.slice(7) }, width: 1280, height: 720 } })
      .then((s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        video.current.srcObject = s;
        return video.current.play();
      })
      .catch((e) => toast.error(`Camera error: ${e.message}`));
    return () => {
      stopped = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [source]);

  // Scan loop
  useEffect(() => {
    if (!active || status !== 'Ready' || !source) return undefined;
    let cancelled = false;
    let timer;
    const el = () => (source.startsWith('cctv:') ? img.current : video.current);

    const handle = async (face) => {
      const now = Date.now();
      recent.current = recent.current.filter((r) => now - r.at < REUSE_MS);
      const hit = recent.current.find((r) => dist(r.descriptor, face.descriptor) < 0.4);
      if (hit) return { ...face, label: hit.label, color: hit.color };

      const { data } = await kiosk.post('/kiosk/face', { descriptor: face.descriptor, camera: cameraName, mode: effectiveMode });
      let label = data.uncertain ? 'Uncertain - look at the camera' : 'Unknown';
      let color = data.uncertain ? '#d97706' : '#dc2626';
      if (data.matched) {
        label = `${data.person.name} ${data.person.confidence}%`;
        color = '#16a34a';
        if (!data.skipped) {
          if (!data.ok) color = '#d97706';
          setEvents((ev) => [{ ...data, at: new Date(), camera: cameraName }, ...ev].slice(0, 40));
          if (data.ok) toast.success(`${data.person.name}: ${data.message}`);
        }
      }
      recent.current.push({ descriptor: face.descriptor, label, color, at: now });
      return { ...face, label, color };
    };

    const tick = async () => {
      const source_ = el();
      const ready = source_ && (source_.readyState >= 2 || source_.naturalWidth > 0);
      if (ready) {
        try {
          const faces = (await detectFaces(source_)).sort((a, b) => b.box.area - a.box.area).slice(0, MAX_FACES);
          const labelled = await Promise.all(faces.map(handle));
          if (!cancelled) drawBoxes(overlay.current, source_, labelled);
        } catch (e) {
          if (e.response?.status === 401) {
            localStorage.removeItem(KEY);
            setActive(false);
            return;
          }
          if (e.response) toast.error(errMsg(e), { id: 'face-err' });
          // canvas / decode hiccups on a live stream: try again next tick
        }
      }
      if (!cancelled) timer = setTimeout(tick, SCAN_MS);
    };
    tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, status, source, cameraName, effectiveMode]);

  const [streamUrl, setStreamUrl] = useState('');
  const camId = cam?.id;
  useEffect(() => {
    setStreamUrl('');
    if (!camId) return;
    let stale = false;
    kiosk
      .get(`/kiosk/cameras/${camId}/ticket`)
      .then(({ data }) => !stale && setStreamUrl(`${import.meta.env.VITE_API_URL || '/api'}/kiosk/cameras/${camId}/stream?ticket=${encodeURIComponent(data.ticket)}`))
      .catch((e) => toast.error(errMsg(e), { id: 'face-err' }));
    return () => {
      stale = true;
    };
  }, [camId]);

  return (
    <div className="kiosk">
      <header className="kiosk-head">
        <div className="brand">
          <span className="brand-logo">
            <CalendarCheck size={20} />
          </span>
          <div>
            <div className="brand-name">AttendPro</div>
            <div className="brand-sub">Face Attendance</div>
          </div>
        </div>
        <div className="kiosk-clock">
          <div id="k-clock">{clock.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}</div>
          <div>{cameraName}</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {active && (
            <button
              className="btn kiosk-exit"
              onClick={() => {
                localStorage.removeItem(KEY);
                setActive(false);
              }}
            >
              Deactivate
            </button>
          )}
          <button className="btn kiosk-exit" onClick={() => navigate('/')}>
            <LogOut size={16} /> Exit
          </button>
        </div>
      </header>

      {!active ? (
        <Activate onDone={() => setActive(true)} />
      ) : (
        <main className="face-page">
          <section className="card face-main">
            <div className="face-controls">
              <label className="field">
                <span>Camera</span>
                <select value={source} onChange={(e) => setSource(e.target.value)}>
                  {!webcams.length && !cctv.length && <option value="">No camera found</option>}
                  {webcams.length > 0 && (
                    <optgroup label="This device">
                      {webcams.map((w, i) => (
                        <option key={w.deviceId} value={`webcam:${w.deviceId}`}>
                          {w.label || `Webcam ${i + 1}`}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {cctv.length > 0 && (
                    <optgroup label="CCTV cameras">
                      {cctv.map((c) => (
                        <option key={c.id} value={`cctv:${c.id}`}>
                          {c.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>
              <label className="field">
                <span>Records</span>
                <select value={effectiveMode} onChange={(e) => setMode(e.target.value)} disabled={!!cam} title={cam ? 'Set per camera on the Settings page' : ''}>
                  <option value="auto">Entry &amp; exit (toggle)</option>
                  <option value="entry">Entry only (clock in)</option>
                  <option value="exit">Exit only (clock out)</option>
                </select>
              </label>
              <span className={`face-status ${status === 'Ready' ? 'ok' : ''}`}>
                <ScanFace size={15} /> {status === 'Ready' ? 'Scanning' : status}
              </span>
            </div>
            <div className="face-stage">
              {cam ? <img ref={img} src={streamUrl || undefined} alt={cam.name} key={cam.id} /> : <video ref={video} muted playsInline />}
              <canvas ref={overlay} />
            </div>
          </section>

          <aside className="card face-events">
            <h3>Today’s activity</h3>
            {!events.length && <p className="muted small">Recognised people appear here.</p>}
            {events.map((ev, i) => (
              <div key={i} className={`face-event ${ev.ok ? '' : 'warn'}`}>
                <span className={`face-event-icon ${ev.direction}`}>{!ev.ok ? <UserX size={16} /> : ev.direction === 'entry' ? <LogIn size={16} /> : <LogOut size={16} />}</span>
                <div>
                  <strong>{ev.person.name}</strong>
                  <div className="muted small">{ev.message}</div>
                </div>
                <span className="muted small nowrap">{timeStr(ev.at)}</span>
              </div>
            ))}
          </aside>
        </main>
      )}
    </div>
  );
}
