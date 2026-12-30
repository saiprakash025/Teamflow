import { useEffect, useState, useCallback } from 'react';
import { notificationsApi } from '../api/endpoints';
import NotificationPanel from './NotificationPanel';

export default function NotificationBell() {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    notificationsApi
      .list()
            .then((res) => {
        setNotifications(res.data);
        setUnreadCount(Number(res.headers['x-unread-count']) || 0);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const interval = setInterval(load, 30000); // poll every 30s
    return () => clearInterval(interval);
  }, [load]);

  async function markRead(id) {
    const wasUnread = notifications.some((n) => n._id === id && !n.isRead);
    await notificationsApi.markRead(id);
    if (wasUnread) setUnreadCount((c) => Math.max(0, c - 1));
    setNotifications((prev) => prev.map((n) => (n._id === id ? { ...n, isRead: true } : n)));
  }

  async function markAllRead() {
    await notificationsApi.markAllRead();
    setUnreadCount(0);
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  }

  return (
    <div style={{ position: 'relative' }}>
      <button className="btn-icon" style={{ position: 'relative', fontSize: 18 }} onClick={() => setOpen((o) => !o)}>
        🔔
        {unreadCount > 0 && <span className="notification-badge">{unreadCount}</span>}
      </button>
      {open && (
        <NotificationPanel
          notifications={notifications}
          onMarkRead={markRead}
          onMarkAllRead={markAllRead}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
