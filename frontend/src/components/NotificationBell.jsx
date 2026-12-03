import { useCallback, useEffect, useRef, useState } from 'react';
import { AlarmClock, Bell } from 'lucide-react';
import api from '../api/client';

const POLL_MS = 60000;
const ago = (d) => {
  const m = Math.round((Date.now() - new Date(d)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

// Late-arrival alerts (and other admin notifications) in the top bar
export default function NotificationBell() {
  const [data, setData] = useState({ items: [], unread: 0 });
  const [open, setOpen] = useState(false);
  const box = useRef(null);

  const load = useCallback(() => {
    api
      .get('/notifications')
      .then(({ data: d }) => setData(d))
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => !box.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const toggle = () => {
    setOpen((o) => !o);
    if (!open && data.unread) {
      api.post('/notifications/read-all').catch(() => {});
      setData((d) => ({ ...d, unread: 0 }));
    }
  };

  return (
    <div className="bell" ref={box}>
      <button className="icon-btn bell-btn" onClick={toggle} aria-label={`Notifications (${data.unread} unread)`}>
        <Bell size={18} />
        {data.unread > 0 && <span className="bell-count">{data.unread > 99 ? '99+' : data.unread}</span>}
      </button>
      {open && (
        <div className="bell-panel">
          <div className="bell-head">Alerts</div>
          {!data.items.length && <p className="muted small bell-empty">No alerts yet. Late arrivals will show up here.</p>}
          {data.items.map((n) => (
            <div key={n._id} className={`bell-item ${n.read ? '' : 'unread'}`}>
              <span className="bell-icon">
                <AlarmClock size={15} />
              </span>
              <div>
                <div>{n.message}</div>
                <div className="muted small">{ago(n.createdAt)}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
