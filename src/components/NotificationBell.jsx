import { useState } from 'react';
import { Bell, BellOff, Check, CheckCheck, ShieldAlert, Volume2, VolumeX } from 'lucide-react';
import { formatTimeAgo } from '../utils/notifications.js';

export function NotificationBell({
  notifications = [],
  unreadCount = 0,
  muted = false,
  onToggleMute,
  onMarkAllRead,
  onSelectNotification,
  onDismissNotification,
}) {
  const [open, setOpen] = useState(false);
  const [desktopPerm, setDesktopPerm] = useState(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const handleRequestDesktopPerm = async () => {
    if (typeof Notification === 'undefined') return;
    try {
      const res = await Notification.requestPermission();
      setDesktopPerm(res);
    } catch {
      // Ignore permission errors
    }
  };

  return (
    <div style={{ position: 'relative' }}>
      <button
        type="button"
        className={`icon-btn ${open ? 'active-status' : ''}`}
        onClick={() => setOpen((prev) => !prev)}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={open}
        title="Cheating & Quiz Notifications"
      >
        <Bell size={15} style={unreadCount > 0 ? { color: 'var(--danger-accent)' } : undefined} />
        {unreadCount > 0 && (
          <span
            className="badge badge-hard"
            style={{ padding: '1px 6px', fontSize: '0.7rem', lineHeight: 1.3 }}
          >
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="card"
          role="region"
          aria-label="Notifications Panel"
          style={{
            position: 'absolute',
            top: 'calc(100% + 8px)',
            right: 0,
            width: '360px',
            maxWidth: '92vw',
            maxHeight: '460px',
            overflowY: 'auto',
            padding: '14px',
            zIndex: 70,
            boxShadow: '0 14px 32px rgba(15, 23, 42, 0.22)',
          }}
        >
          <div className="section-stack" style={{ gap: '10px' }}>
            <div className="row-between">
              <strong style={{ fontSize: '0.9rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Bell size={15} />
                <span>Notifications ({notifications.length})</span>
              </strong>
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={onToggleMute}
                  title={muted ? 'Unmute cheating alert beep' : 'Mute cheating alert beep'}
                  aria-label={muted ? 'Unmute alert sound' : 'Mute alert sound'}
                >
                  {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={onMarkAllRead}
                >
                  <CheckCheck size={13} />
                  <span>Mark all as read</span>
                </button>
              </div>
            </div>

            {desktopPerm === 'default' && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleRequestDesktopPerm}
              >
                <Bell size={13} />
                <span>Enable Desktop Alerts</span>
              </button>
            )}

            {notifications.length === 0 ? (
              <p className="field-hint" style={{ margin: '6px 0' }}>
                No quiz alerts or completions yet.
              </p>
            ) : (
              <div style={{ display: 'grid', gap: '8px' }}>
                {notifications.slice(0, 30).map((n) => (
                  <div
                    key={n.id}
                    className="card-subtle"
                    style={{
                      padding: '10px',
                      borderColor: n.needsAction ? 'var(--danger-border)' : undefined,
                      background: n.needsAction ? 'var(--danger-bg)' : undefined,
                      display: 'grid',
                      gap: '5px',
                    }}
                  >
                    <div className="row-between" style={{ gap: '6px' }}>
                      <strong style={{ fontSize: '0.84rem' }}>
                        {n.studentName}
                      </strong>
                      <span
                        className={`badge ${n.needsAction ? 'badge-hard' : 'badge-easy'}`}
                        style={{ fontSize: '0.7rem', padding: '1px 6px' }}
                      >
                        {n.statusChip}
                      </span>
                    </div>
                    {n.studentEmail && (
                      <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        {n.studentEmail}
                      </div>
                    )}
                    <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                      {n.quizTitle}
                    </div>
                    <div
                      style={{
                        fontSize: '0.8rem',
                        color: n.type === 'cheating' ? 'var(--danger-text)' : 'var(--text-secondary)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '5px',
                      }}
                    >
                      {n.type === 'cheating' && <ShieldAlert size={13} />}
                      <span>{n.eventText}</span>
                    </div>
                    <div className="row-between" style={{ marginTop: '2px' }}>
                      <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        {formatTimeAgo(n.timestamp)}
                      </span>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        {(n.type === 'cheating' || n.type === 'mentor_request') && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => {
                              setOpen(false);
                              onSelectNotification?.(n);
                            }}
                          >
                            <span>{n.type === 'mentor_request' ? 'Review Request' : 'Open Actions'}</span>
                          </button>
                        )}
                        {n.needsAction && onDismissNotification && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => onDismissNotification(n.attemptId || n.requestId)}
                            title="Mark resolved"
                          >
                            <Check size={12} />
                            <span>Resolved</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
