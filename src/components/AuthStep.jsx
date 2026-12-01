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

export function AuthStep({
  authError = '',
  blockedProfile = null,
  isSharedQuizPending = false,
  onSignOut,
  onConfigSaved,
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
    <section className="card" style={{ maxWidth: '840px', margin: '12px auto', padding: '28px' }}>
      <div className="section-stack" style={{ gap: '20px' }}>
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div className="row-between" style={{ marginBottom: '10px' }}>
            <span className="badge badge-blue" style={{ padding: '6px 12px', fontSize: '0.8rem' }}>
              <ShieldCheck size={14} />
              <span>User, Mentor &amp; Admin Portals</span>
            </span>
            {configured && !initialCfg.fromEnv && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowSetup((s) => !s)}
              >
                <Database size={14} />
                <span>{showSetup ? 'Hide Backend Setup' : 'Supabase Config'}</span>
              </button>
            )}
          </div>
          <h2 className="card-title" style={{ fontSize: '1.75rem', marginBottom: '6px' }}>
            {isSharedQuizPending ? 'Sign In Required for Proctored Quiz' : 'Welcome to RepoDigger'}
          </h2>
          <p className="card-subtitle" style={{ fontSize: '1rem', lineHeight: 1.55 }}>
            {isSharedQuizPending
              ? 'Sign in with your Google account to verify your identity, check your assigned timer, and start the quiz.'
              : 'Dig into any GitHub repository with AI-generated, code-grounded MCQs, timed assessments, and live anti-cheat monitoring.'}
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

        {configured && !showUserPortalOptions && (
          <div className="section-stack" style={{ gap: '16px' }}>
            {/* Large Primary Google Sign-In CTA */}
            <button
              type="button"
              className="btn btn-primary"
              style={{
                width: '100%',
                minHeight: '60px',
                padding: '16px 24px',
                fontSize: '1.12rem',
                fontWeight: 700,
                borderRadius: '14px',
                boxShadow: '0 8px 24px rgba(37, 99, 235, 0.28)',
              }}
              onClick={() => handleGoogleSignIn()}
              disabled={isSigningIn}
            >
              {isSigningIn ? <Loader2 size={22} className="spin" /> : <Sparkles size={22} />}
              <span>{isSigningIn ? 'Redirecting to Google...' : 'Sign in with Google'}</span>
              {!isSigningIn && <ArrowRight size={20} />}
            </button>

            {/* 3 Large Role Entry Cards with Crisp Action Buttons */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: '14px',
              }}
            >
              <div
                className="card-subtle"
                style={{
                  textAlign: 'left',
                  padding: '18px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '14px',
                  border: '1.5px solid var(--border-subtle)',
                }}
              >
                <div>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      color: 'var(--primary-600)',
                      fontWeight: 700,
                      fontSize: '1.02rem',
                      marginBottom: '6px',
                    }}
                  >
                    <User size={18} />
                    <span>User Portal</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    Attempt a test assigned by your teacher or generate your own practice quiz from any GitHub repo.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setShowUserPortalOptions(true)}
                  disabled={isSigningIn}
                  style={{ alignSelf: 'flex-start', borderRadius: '9px' }}
                >
                  <span>Enter as Student</span>
                  <ArrowRight size={14} />
                </button>
              </div>

              <div
                className="card-subtle"
                style={{
                  textAlign: 'left',
                  padding: '18px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '14px',
                  border: '1.5px solid var(--border-subtle)',
                }}
              >
                <div>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      color: 'var(--success-text)',
                      fontWeight: 700,
                      fontSize: '1.02rem',
                      marginBottom: '6px',
                    }}
                  >
                    <GraduationCap size={18} />
                    <span>Mentor Desk</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    For Teachers: Publish timed &amp; proctored quiz links, assign emails, and export .txt reports.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handleGoogleSignIn('mentor')}
                  disabled={isSigningIn}
                  style={{
                    alignSelf: 'flex-start',
                    borderRadius: '9px',
                    background: 'var(--success-bg)',
                    color: 'var(--success-text)',
                    border: '1px solid var(--success-border, rgba(16, 185, 129, 0.35))',
                    fontWeight: 700,
                  }}
                >
                  <span>Open Mentor Desk</span>
                  <ArrowRight size={14} />
                </button>
              </div>

              <div
                className="card-subtle"
                style={{
                  textAlign: 'left',
                  padding: '18px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '14px',
                  border: '1.5px solid var(--border-subtle)',
                }}
              >
                <div>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      color: 'var(--text-primary)',
                      fontWeight: 700,
                      fontSize: '1.02rem',
                      marginBottom: '6px',
                    }}
                  >
                    <ShieldCheck size={18} />
                    <span>Admin Portal</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    Manage Google accounts, assign Teacher roles, restrict emails, and audit cheating logs.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleGoogleSignIn('admin')}
                  disabled={isSigningIn}
                  style={{ alignSelf: 'flex-start', borderRadius: '9px', fontWeight: 700 }}
                >
                  <span>Admin Control</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>

            <p className="field-hint" style={{ textAlign: 'center', margin: 0 }}>
              Your Google account automatically routes you to <strong>Admin Portal</strong>, <strong>Mentor Desk</strong>, or <strong>User Portal</strong> based on your assigned role.
            </p>
          </div>
        )}

        {configured && showUserPortalOptions && (
          <div className="section-stack" style={{ gap: '16px' }}>
            <div className="row-between">
              <div>
                <div style={{ fontWeight: 700, fontSize: '1.05rem', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <User size={18} style={{ color: 'var(--primary-600)' }} />
                  <span>Choose User Portal Mode</span>
                </div>
                <p className="field-hint" style={{ margin: '4px 0 0' }}>
                  Select whether you want to attempt a teacher-assigned test or create your own practice quiz.
                </p>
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
                    <span>Assigned Test (Sir / Teacher)</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    Sign in with Google to open timed &amp; proctored quizzes assigned to your email.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => handleGoogleSignIn('assigned')}
                  disabled={isSigningIn}
                  style={{
                    alignSelf: 'flex-start',
                    borderRadius: '9px',
                    whiteSpace: 'normal',
                    textAlign: 'left',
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
                  border: '1.5px solid var(--border-subtle)',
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
                      color: 'var(--text-primary)',
                      marginBottom: '6px',
                    }}
                  >
                    <Code2 size={18} style={{ color: 'var(--primary-600)' }} />
                    <span>Self Practice Test</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    Sign in with Google and paste any GitHub repo URL to generate your own custom MCQs.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleGoogleSignIn('self')}
                  disabled={isSigningIn}
                  style={{
                    alignSelf: 'flex-start',
                    borderRadius: '9px',
                    whiteSpace: 'normal',
                    textAlign: 'left',
                    fontWeight: 700,
                  }}
                >
                  <Sparkles size={14} />
                  <span>Sign in &amp; Take Self Test</span>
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
                These Google accounts automatically get Admin Portal access.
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
