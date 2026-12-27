import { useState } from 'react';
import {
  Activity,
  ChevronDown,
  Cpu,
  Github,
  GraduationCap,
  KeyRound,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import { t } from '../utils/i18n.js';
import { getGeminiQuotaSummary, useApiStats } from '../utils/apiStats.js';
import { NotificationBell } from './NotificationBell.jsx';

function RepoDiggerLogo() {
  return (
    <svg
      width="23"
      height="23"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {/* Git branch & commit nodes */}
      <circle cx="5.5" cy="6" r="2" />
      <circle cx="5.5" cy="18" r="2" />
      <path d="M5.5 8v8" />
      <path d="M5.5 15c0-2.2 1.8-3 4.2-3" />
      <circle cx="11.5" cy="12" r="1.7" stroke="#93C5FD" />
      {/* Pickaxe / digger */}
      <path d="M15 7l4.8 11.8" />
      <path d="M10.8 9.6Q15 5.4 19.6 6.4" />
    </svg>
  );
}

export function Header({
  theme,
  onToggleTheme,
  onOpenSettings,
  onLogoClick,
  user = null,
  isGuest = false,
  isAdmin = false,
  isTeacher = false,
  readOnlyMode = false,
  activePortal = 'user',
  onSwitchPortal,
  onSignOut,
  onExitGuest,
  lockNavigation = false,
  notifications = [],
  unreadCount = 0,
  notifMuted = false,
  onToggleNotifMute,
  onMarkAllNotifRead,
  onSelectNotification,
  onDismissNotification,
}) {
  const apiStats = useApiStats();
  const [showStatusMenu, setShowStatusMenu] = useState(false);

  const ghLimit = apiStats.github.limit || 60;
  const ghRemaining = apiStats.github.remaining;
  const geminiQuota = getGeminiQuotaSummary(apiStats.gemini);
  const geminiPctLeft = Math.round((geminiQuota.remainingToday / geminiQuota.dailyLimit) * 100);
  const geminiBadgeTone =
    apiStats.gemini.rateLimitHits > 0 || geminiQuota.remainingToday <= 20
      ? 'var(--danger-text)'
      : geminiQuota.remainingToday <= 60
        ? 'var(--warning-text)'
        : 'var(--success-text)';

  return (
    <header className="app-header">
      <div className="container container-wide header-inner">
        <button
          type="button"
          className="brand"
          onClick={onLogoClick}
          disabled={lockNavigation}
          title={t('en', 'appName')}
        >
          <span className="brand-icon" aria-hidden="true">
            <RepoDiggerLogo />
          </span>
          <div>
            <h1 className="brand-title">{t('en', 'appName')}</h1>
            <p className="brand-subtitle">{t('en', 'appTagline')}</p>
          </div>
        </button>

        <div className="header-actions" style={{ position: 'relative' }}>
          {(user || isGuest) && (
            <div style={{ position: 'relative' }}>
              <button
                type="button"
                className={`icon-btn mono ${showStatusMenu ? 'active-status' : ''}`}
                onClick={() => setShowStatusMenu((prev) => !prev)}
                aria-expanded={showStatusMenu}
                aria-label="Gemini Status"
                title="Click for Gemini & GitHub API request limits"
                style={{ fontSize: '0.76rem', whiteSpace: 'nowrap', gap: '6px' }}
              >
                <Activity size={13} style={{ color: geminiBadgeTone }} />
                <span>
                  Gemini {geminiQuota.remainingToday}/{geminiQuota.dailyLimit} left · GH{' '}
                  {ghRemaining !== null ? `${ghRemaining}/${ghLimit}` : `${ghLimit}/hr`}
                </span>
                <ChevronDown size={13} />
              </button>

              {showStatusMenu && (
                <div
                  className="card"
                  role="region"
                  aria-label="Gemini API Status Details"
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 8px)',
                    right: 0,
                    width: '305px',
                    padding: '14px',
                    zIndex: 60,
                    boxShadow: '0 14px 32px rgba(15, 23, 42, 0.22)',
                  }}
                >
                  <div className="section-stack" style={{ gap: '12px' }}>
                    <div className="row-between">
                      <strong style={{ fontSize: '0.88rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <Cpu size={15} style={{ color: 'var(--primary-600)' }} />
                        <span>Gemini API Status</span>
                      </strong>
                      <span
                        className={`badge ${
                          apiStats.gemini.rateLimitHits > 0 ? 'badge-hard' : 'badge-easy'
                        }`}
                      >
                        {apiStats.gemini.rateLimitHits > 0 ? 'Rate Limited' : 'Ready'}
                      </span>
                    </div>

                    <div className="card-subtle" style={{ padding: '10px', display: 'grid', gap: '6px', fontSize: '0.8rem' }}>
                      <div className="row-between">
                        <span style={{ color: 'var(--text-secondary)' }}>Daily Limit (est.):</span>
                        <strong className="mono">{geminiQuota.dailyLimit} req/day</strong>
                      </div>
                      <div className="row-between">
                        <span style={{ color: 'var(--text-secondary)' }}>Used Today:</span>
                        <strong className="mono">{geminiQuota.usedToday} req</strong>
                      </div>
                      <div className="row-between">
                        <span style={{ color: 'var(--text-secondary)' }}>Remaining Left:</span>
                        <strong className="mono" style={{ color: geminiBadgeTone }}>
                          {geminiQuota.remainingToday} req ({geminiPctLeft}%)
                        </strong>
                      </div>
                      <div
                        style={{
                          height: '6px',
                          borderRadius: '999px',
                          background: 'var(--border-subtle)',
                          overflow: 'hidden',
                          marginTop: '2px',
                        }}
                      >
                        <div
                          style={{
                            width: `${geminiPctLeft}%`,
                            height: '100%',
                            background: geminiBadgeTone,
                          }}
                        />
                      </div>
                      <div className="row-between" style={{ marginTop: '4px' }}>
                        <span style={{ color: 'var(--text-secondary)' }}>This Minute (RPM):</span>
                        <strong className="mono">
                          {geminiQuota.usedLastMinute} / {geminiQuota.rpmLimit}
                        </strong>
                      </div>
                      <div className="row-between">
                        <span style={{ color: 'var(--text-secondary)' }}>Model:</span>
                        <strong className="mono">{apiStats.gemini.lastModel || 'Auto Flash'}</strong>
                      </div>
                    </div>

                    <div className="card-subtle" style={{ padding: '10px', display: 'grid', gap: '4px', fontSize: '0.8rem' }}>
                      <div className="row-between">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 700 }}>
                          <Github size={13} />
                          GitHub Quota
                        </span>
                        <strong className="mono">
                          {ghRemaining !== null ? `${ghRemaining} / ${ghLimit}` : `-- / ${ghLimit}`}
                        </strong>
                      </div>
                      <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        {apiStats.github.authenticated
                          ? 'Authenticated (5,000 req/hr)'
                          : 'Public quota (60 req/hr)'}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {user && (isAdmin || isTeacher) && !lockNavigation && (
            <NotificationBell
              notifications={notifications}
              unreadCount={unreadCount}
              muted={notifMuted}
              onToggleMute={onToggleNotifMute}
              onMarkAllRead={onMarkAllNotifRead}
              onSelectNotification={onSelectNotification}
              onDismissNotification={onDismissNotification}
            />
          )}

          {user && isAdmin && onSwitchPortal && !lockNavigation && (
            <>
              {!readOnlyMode && (
                <>
                  <button
                    type="button"
                    className={`icon-btn ${activePortal === 'user' ? 'active-status' : ''}`}
                    onClick={() => onSwitchPortal('user')}
                  >
                    <User size={15} />
                    <span>User Portal</span>
                  </button>
                  {activePortal !== 'mentor' && (
                    <button
                      type="button"
                      className={`icon-btn ${activePortal === 'mentor' ? 'active-status' : ''}`}
                      onClick={() => onSwitchPortal('mentor')}
                    >
                      <GraduationCap size={15} />
                      <span>Mentor Desk</span>
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                className={`icon-btn ${activePortal === 'admin' ? 'active-status' : ''}`}
                onClick={() => onSwitchPortal('admin')}
              >
                <ShieldCheck size={15} />
                <span>Super Admin</span>
              </button>
            </>
          )}

          {(user || isGuest) && !isAdmin && !isTeacher && !readOnlyMode && (
            <span
              className={`badge ${activePortal === 'mentor' ? 'badge-mentor' : 'badge-blue'}`}
              style={{ padding: '6px 10px' }}
            >
              {activePortal === 'mentor' ? <GraduationCap size={13} /> : <User size={13} />}
              <span>
                {activePortal === 'mentor'
                  ? 'Mentor Desk'
                  : isGuest && !user
                    ? 'Self Practice'
                    : 'User Portal'}
              </span>
            </span>
          )}

          {(user || isGuest) &&
            !lockNavigation &&
            !readOnlyMode &&
            !(activePortal === 'mentor' && !isAdmin && !isTeacher) && (
            <button
              type="button"
              className="icon-btn"
              onClick={onOpenSettings}
              title="API Key"
            >
              <KeyRound size={15} />
              <span>API Key</span>
            </button>
          )}

          <button
            type="button"
            className="icon-btn"
            onClick={onToggleTheme}
            aria-label={t('en', 'header.toggleTheme')}
            title={t('en', 'header.toggleTheme')}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            <span>
              {theme === 'dark' ? t('en', 'header.lightMode') : t('en', 'header.darkMode')}
            </span>
          </button>

          {user && onSignOut && !lockNavigation && (
            <button
              type="button"
              className="icon-btn"
              onClick={onSignOut}
              title={`Signed in as ${user.email}`}
            >
              <LogOut size={15} />
              <span>Sign Out</span>
            </button>
          )}

          {!user && isGuest && onExitGuest && !lockNavigation && (
            <button
              type="button"
              className="icon-btn"
              onClick={onExitGuest}
              title="Back to Sign-In / Portals"
            >
              <LogOut size={15} />
              <span>Portals</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
