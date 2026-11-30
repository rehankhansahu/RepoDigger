import { Activity, GraduationCap, KeyRound, LogOut, Moon, ShieldCheck, Sun, User } from 'lucide-react';
import { t } from '../utils/i18n.js';
import { useApiStats } from '../utils/apiStats.js';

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
  isAdmin = false,
  isTeacher = false,
  activePortal = 'user',
  onSwitchPortal,
  onSignOut,
  lockNavigation = false,
}) {
  const apiStats = useApiStats();
  const ghLimit = apiStats.github.limit || 60;
  const ghRemaining = apiStats.github.remaining;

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

        <div className="header-actions">
          <span
            className="badge badge-neutral mono"
            title="GitHub API Remaining / Limit & Gemini Session Requests"
            style={{ padding: '6px 10px', fontSize: '0.75rem', whiteSpace: 'nowrap' }}
          >
            <Activity size={13} style={{ color: 'var(--primary-600)' }} />
            <span>
              GH {ghRemaining !== null ? `${ghRemaining}/${ghLimit}` : `${ghLimit}/hr`} · Gemini{' '}
              {apiStats.gemini.requestsThisSession}
            </span>
          </span>

          {user && (isAdmin || isTeacher) && onSwitchPortal && !lockNavigation && (
            <>
              <button
                type="button"
                className={`icon-btn ${activePortal === 'user' ? 'active-status' : ''}`}
                onClick={() => onSwitchPortal('user')}
              >
                <User size={15} />
                <span>User Portal</span>
              </button>
              <button
                type="button"
                className={`icon-btn ${activePortal === 'mentor' ? 'active-status' : ''}`}
                onClick={() => onSwitchPortal('mentor')}
              >
                <GraduationCap size={15} />
                <span>Mentor Desk</span>
              </button>
              {isAdmin && (
                <button
                  type="button"
                  className={`icon-btn ${activePortal === 'admin' ? 'active-status' : ''}`}
                  onClick={() => onSwitchPortal('admin')}
                >
                  <ShieldCheck size={15} />
                  <span>Admin Portal</span>
                </button>
              )}
            </>
          )}

          {user && !isAdmin && !isTeacher && (
            <span className="badge badge-blue" style={{ padding: '6px 10px' }}>
              <User size={13} />
              <span>User Portal</span>
            </span>
          )}

          {user && !lockNavigation && (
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
        </div>
      </div>
    </header>
  );
}
