import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Code2,
  Database,
  GraduationCap,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import {
  getSupabaseConfig,
  isSupabaseConfigured,
  saveSupabaseConfig,
  signInWithGoogle,
} from '../services/supabaseClient.js';

function GoogleGIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

export function AuthStep({
  authError = '',
  blockedProfile = null,
  isSharedQuizPending = false,
  readOnlyMode = false,
  onSignOut,
  onConfigSaved,
  onStartSelfPractice,
}) {
  const configured = isSupabaseConfigured();
  const initialCfg = getSupabaseConfig();

  const [showSetup, setShowSetup] = useState(!configured);
  const [urlInput, setUrlInput] = useState(initialCfg.url || '');
  const [anonKeyInput, setAnonKeyInput] = useState(initialCfg.anonKey || '');
  const [adminEmailsInput, setAdminEmailsInput] = useState(initialCfg.adminEmailsRaw || '');
  const [setupMsg, setSetupMsg] = useState('');
  const [localError, setLocalError] = useState('');
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [fallbackAuthUrl, setFallbackAuthUrl] = useState('');
  const [showUserPortalOptions, setShowUserPortalOptions] = useState(false);
  const redirectTimerRef = useRef(null);

  useEffect(() => {
    const resetSignIn = () => {
      setIsSigningIn(false);
    };
    window.addEventListener('pageshow', resetSignIn);
    return () => {
      window.removeEventListener('pageshow', resetSignIn);
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  const handleGoogleSignIn = async (intent = '') => {
    setLocalError('');
    setFallbackAuthUrl('');
    setIsSigningIn(true);
    if (redirectTimerRef.current) {
      clearTimeout(redirectTimerRef.current);
    }
    redirectTimerRef.current = setTimeout(() => {
      setIsSigningIn(false);
    }, 5000);

    try {
      if (intent && typeof window !== 'undefined') {
        window.localStorage.setItem('rd_user_portal_intent', intent);
        window.sessionStorage.setItem('rd_user_portal_intent', intent);
      }
      const url = await signInWithGoogle();
      if (url) setFallbackAuthUrl(url);
    } catch (err) {
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
      setLocalError(err?.message || 'Google Sign-In failed. Check your Supabase Auth configuration.');
      setIsSigningIn(false);
    }
  };

  const handleSaveConfig = (e) => {
    e.preventDefault();
    if (!urlInput.trim() || !anonKeyInput.trim()) {
      setLocalError('Both Supabase Project URL and Anon Key are required.');
      return;
    }
    saveSupabaseConfig({
      url: urlInput.trim(),
      anonKey: anonKeyInput.trim(),
      adminEmails: adminEmailsInput.trim(),
    });
    setLocalError('');
    setSetupMsg('Supabase configuration saved! You can now Sign in with Google.');
    setShowSetup(false);
    onConfigSaved?.();
  };

  if (blockedProfile) {
    return (
      <section className="card" style={{ maxWidth: '580px', margin: '18px auto' }}>
        <div className="section-stack" style={{ textAlign: 'center', alignItems: 'center' }}>
          <div
            style={{
              width: '54px',
              height: '54px',
              borderRadius: '14px',
              background: 'var(--danger-bg)',
              color: 'var(--danger-accent)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '1px solid var(--danger-border)',
            }}
          >
            <Lock size={26} />
          </div>

          <div>
            <h2 className="card-title" style={{ marginBottom: '6px' }}>
              {blockedProfile.is_restricted ? 'Email Restricted by Admin' : 'Account Deactivated'}
            </h2>
            <p className="card-subtitle">
              Access for <strong>{blockedProfile.email}</strong> has been blocked by the Administrator.
            </p>
          </div>

          {blockedProfile.restrictionReason && (
            <div className="alert alert-danger" style={{ width: '100%', textAlign: 'left' }}>
              <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>
                <strong>Reason:</strong> {blockedProfile.restrictionReason}
              </span>
            </div>
          )}

          <button type="button" className="btn btn-secondary" onClick={onSignOut}>
            <LogOut size={16} />
            <span>Sign out and try another Google account</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      className="card auth-hero-card"
      style={{
        width: '100%',
        maxWidth: '880px',
        margin: '0 auto',
        padding: '28px 30px',
      }}
    >
        <div className="section-stack" style={{ gap: '20px' }}>
          <div className="card-header" style={{ marginBottom: 0, textAlign: 'center' }}>
            {configured && !initialCfg.fromEnv && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '6px' }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowSetup((s) => !s)}
                >
                  <Database size={14} />
                  <span>{showSetup ? 'Hide Backend Setup' : 'Supabase Config'}</span>
                </button>
              </div>
            )}
            <div className="auth-pill-badge">
              <Sparkles size={13} />
              <span>GitHub Repo &rarr; AI Technical Assessment</span>
            </div>
            <h2 className="card-title" style={{ fontSize: '1.85rem', marginBottom: '6px' }}>
              {isSharedQuizPending ? 'Sign In Required for Quiz' : 'Welcome to RepoDigger'}
            </h2>
            <p className="card-subtitle" style={{ fontSize: '0.95rem', maxWidth: '540px', margin: '0 auto' }}>
              {isSharedQuizPending
                ? 'Sign in with Google to start your assigned quiz.'
                : 'Turn any GitHub repository into an interactive, proctored technical quiz in seconds.'}
            </p>
          </div>

        {(localError || authError) && (
          <div className="alert alert-danger" role="alert">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{localError || authError}</span>
          </div>
        )}

        {fallbackAuthUrl && !isSigningIn && (
          <div className="alert alert-info" role="status">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>
              Google redirect took too long?{' '}
              <a href={fallbackAuthUrl} style={{ fontWeight: 700, textDecoration: 'underline' }}>
                Click here to continue to Google Sign-In
              </a>
              .
            </span>
          </div>
        )}

        {setupMsg && (
          <div className="alert alert-success" role="status">
            <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{setupMsg}</span>
          </div>
        )}

        {readOnlyMode && (
          <div className="alert alert-danger" role="alert">
            <Lock size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>
              <strong>Read-Only Mode Active:</strong> User Portal and Mentor Desk are currently disabled. Only <strong>Super Admin</strong> can sign in and manage the site.
            </span>
          </div>
        )}

        {configured && !showUserPortalOptions && (
          <div className="section-stack" style={{ gap: '18px' }}>
            {/* Centered Primary Google Sign-In CTA */}
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <button
                type="button"
                className="btn-google-hero"
                onClick={() => handleGoogleSignIn()}
                disabled={isSigningIn}
              >
                {isSigningIn ? <Loader2 size={19} className="spin" /> : <GoogleGIcon />}
                <span>{isSigningIn ? 'Redirecting to Google...' : 'Sign in with Google'}</span>
                {!isSigningIn && <ArrowRight size={17} style={{ color: 'var(--primary-600)' }} />}
              </button>
            </div>

            {/* 3 Role Entry Cards with Clear Visual Hierarchy */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: '14px',
              }}
            >
              <div className="portal-card portal-card-user">
                <div>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '10px',
                      color: 'var(--primary-600)',
                      fontWeight: 700,
                      fontSize: '1.02rem',
                      marginBottom: '8px',
                    }}
                  >
                    <span className="portal-icon-chip portal-icon-user">
                      <User size={17} />
                    </span>
                    <span>User Portal</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    Assigned tests or self practice.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setShowUserPortalOptions(true)}
                  disabled={isSigningIn || readOnlyMode}
                  style={{ width: '100%', borderRadius: '9px' }}
                >
                  <span>{readOnlyMode ? 'Read-Only Locked' : 'Enter as Student'}</span>
                  {!readOnlyMode && <ArrowRight size={14} className="portal-arrow" />}
                </button>
              </div>

              <div className="portal-card portal-card-mentor">
                <div>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '10px',
                      color: 'var(--success-text)',
                      fontWeight: 700,
                      fontSize: '1.02rem',
                      marginBottom: '8px',
                    }}
                  >
                    <span className="portal-icon-chip portal-icon-mentor">
                      <GraduationCap size={17} />
                    </span>
                    <span>Mentor Desk</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    Publish &amp; grade quizzes.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-mentor-soft btn-sm"
                  onClick={() => handleGoogleSignIn('mentor')}
                  disabled={isSigningIn || readOnlyMode}
                  style={{ width: '100%', borderRadius: '9px' }}
                >
                  <span>{readOnlyMode ? 'Read-Only Locked' : 'Open Mentor Desk'}</span>
                  {!readOnlyMode && <ArrowRight size={14} className="portal-arrow" />}
                </button>
              </div>

              <div className="portal-card portal-card-admin">
                <div>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '10px',
                      color: 'var(--text-primary)',
                      fontWeight: 700,
                      fontSize: '1.02rem',
                      marginBottom: '8px',
                    }}
                  >
                    <span className="portal-icon-chip portal-icon-admin">
                      <ShieldCheck size={17} />
                    </span>
                    <span>Super Admin</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    Manage users, roles &amp; logs.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-admin-soft btn-sm"
                  onClick={() => handleGoogleSignIn('admin')}
                  disabled={isSigningIn}
                  style={{ width: '100%', borderRadius: '9px' }}
                >
                  <span>Open Super Admin</span>
                  <ArrowRight size={14} className="portal-arrow" />
                </button>
              </div>
            </div>

            <div className="auth-feature-strip" aria-label="Platform highlights">
              <span className="auth-feature-chip">
                <Code2 size={13} style={{ color: 'var(--primary-600)' }} />
                <span>Client-Side Code Digest</span>
              </span>
              <span className="auth-feature-chip">
                <ClipboardCheck size={13} style={{ color: 'var(--mentor-600)' }} />
                <span>Anti-Cheat Proctoring</span>
              </span>
              <span className="auth-feature-chip">
                <Sparkles size={13} style={{ color: 'var(--admin-600)' }} />
                <span>English &amp; Roman Urdu</span>
              </span>
            </div>
          </div>
        )}

        {configured && showUserPortalOptions && (
          <div className="section-stack" style={{ gap: '16px' }}>
            <div className="row-between">
              <div style={{ fontWeight: 700, fontSize: '1.05rem', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                <User size={18} style={{ color: 'var(--primary-600)' }} />
                <span>Choose User Portal Mode</span>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowUserPortalOptions(false)}
                disabled={isSigningIn}
                style={{ borderRadius: '9px' }}
              >
                <ArrowLeft size={14} />
                <span>Back</span>
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
                gap: '14px',
              }}
            >
              <div
                className="card-subtle"
                style={{
                  padding: '18px',
                  borderRadius: '14px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '14px',
                  border: '1.5px solid var(--primary-300, var(--border-subtle))',
                  minWidth: 0,
                }}
              >
                <div>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      fontSize: '1rem',
                      fontWeight: 700,
                      color: 'var(--primary-600)',
                      marginBottom: '6px',
                    }}
                  >
                    <ClipboardCheck size={18} />
                    <span>Assigned Test</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                    Quizzes assigned by your teacher.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => handleGoogleSignIn('assigned')}
                  disabled={isSigningIn}
                  style={{
                    width: '100%',
                    borderRadius: '9px',
                    whiteSpace: 'normal',
                  }}
                >
                  {isSigningIn ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
                  <span>Sign in &amp; Take Assigned Test</span>
                  <ArrowRight size={14} />
                </button>
              </div>

              <div
                className="card-subtle"
                style={{
                  padding: '18px',
                  borderRadius: '14px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '14px',
                  border: '1.5px solid var(--primary-300, var(--border-subtle))',
                  minWidth: 0,
                }}
              >
                <div>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      fontSize: '1rem',
                      fontWeight: 700,
                      color: 'var(--primary-600)',
                      marginBottom: '6px',
                    }}
                  >
                    <Code2 size={18} />
                    <span>Self Practice Test</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                    Generate your own quiz from any GitHub repo.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => onStartSelfPractice?.()}
                  disabled={isSigningIn}
                  style={{
                    width: '100%',
                    borderRadius: '9px',
                    whiteSpace: 'normal',
                  }}
                >
                  <Code2 size={14} />
                  <span>Start Self Test</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          </div>
        )}

        {showSetup && (
          <form className="card-subtle section-stack" style={{ gap: '14px' }} onSubmit={handleSaveConfig}>
            <div className="row-between">
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '0.94rem' }}>
                <Database size={16} style={{ color: 'var(--primary-600)' }} />
                <span>Connect Supabase Backend (Auth + PostgreSQL)</span>
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="sb-url" className="field-label">
                Supabase Project URL
              </label>
              <input
                id="sb-url"
                type="url"
                className="text-input mono"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://your-project.supabase.co"
              />
            </div>

            <div className="field-group">
              <label htmlFor="sb-key" className="field-label">
                Supabase Anon / Publishable Key
              </label>
              <input
                id="sb-key"
                type="password"
                className="text-input mono"
                value={anonKeyInput}
                onChange={(e) => setAnonKeyInput(e.target.value)}
                placeholder="eyJ..."
              />
            </div>

            <div className="field-group">
              <label htmlFor="sb-admins" className="field-label">
                Admin Google Email(s) (comma-separated)
              </label>
              <input
                id="sb-admins"
                type="text"
                className="text-input mono"
                value={adminEmailsInput}
                onChange={(e) => setAdminEmailsInput(e.target.value)}
                placeholder="sir@gmail.com"
              />
              <span className="field-hint">
                These Google accounts automatically get Super Admin access.
              </span>
            </div>

            <button type="submit" className="btn btn-primary">
              Save Supabase Configuration
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
