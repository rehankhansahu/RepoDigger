import { Activity, Code2, KeyRound, LogOut, Moon, ShieldCheck, Sun, User } from 'lucide-react';
import { t } from '../utils/i18n.js';
import { useApiStats } from '../utils/apiStats.js';

export function Header({
  theme,
  onToggleTheme,
  onOpenSettings,
  onLogoClick,
  user = null,
  isAdmin = false,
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
      <div className="container header-inner">
        <button
          type="button"
          className="brand"
          onClick={onLogoClick}
          disabled={lockNavigation}
          title={t('en', 'appName')}
        >
          <span className="brand-icon" aria-hidden="true">
            <Code2 size={22} />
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
            style={{ padding: '6px 10px', fontSize: '0.75rem' }}
          >
            <Activity size={13} style={{ color: 'var(--primary-600)' }} />
            <span>
              GH {ghRemaining !== null ? `${ghRemaining}/${ghLimit}` : `${ghLimit}/hr`} · Gemini{' '}
              {apiStats.gemini.requestsThisSession}
            </span>
          </span>

          {user && isAdmin && onSwitchPortal && !lockNavigation && (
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
                className={`icon-btn ${activePortal === 'admin' ? 'active-status' : ''}`}
                onClick={() => onSwitchPortal('admin')}
              >
                <ShieldCheck size={15} />
                <span>Admin Portal</span>
              </button>
            </>
          )}

          {user && !isAdmin && (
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
