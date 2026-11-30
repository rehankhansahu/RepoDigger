import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
  Sparkles,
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

  const handleGoogleSignIn = async () => {
    setLocalError('');
    setIsSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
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
    <section className="card" style={{ maxWidth: '620px', margin: '12px auto' }}>
      <div className="section-stack">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div className="row-between" style={{ marginBottom: '8px' }}>
            <span className="badge badge-blue">
              <ShieldCheck size={13} />
              <span>User &amp; Admin Portal</span>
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
          <h2 className="card-title">
            {isSharedQuizPending ? 'Sign In Required for Proctored Quiz' : 'Welcome to Repo Quiz Generator'}
          </h2>
          <p className="card-subtitle">
            {isSharedQuizPending
              ? 'Sign in with your Google account to verify your identity and start the assigned quiz.'
              : 'Sign in with Google to access the User Portal (generate & take quizzes) or Admin Portal (manage users, quiz links & live proctoring).'}
          </p>
        </div>

        {(localError || authError) && (
          <div className="alert alert-danger" role="alert">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{localError || authError}</span>
          </div>
        )}

        {setupMsg && (
          <div className="alert alert-success" role="status">
            <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{setupMsg}</span>
          </div>
        )}

        {configured && (
          <div className="card-subtle section-stack" style={{ gap: '14px', textAlign: 'center', alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', padding: '13px 20px', fontSize: '1rem' }}
              onClick={handleGoogleSignIn}
              disabled={isSigningIn}
            >
              {isSigningIn ? <Loader2 size={18} className="spin" /> : <Sparkles size={18} />}
              <span>{isSigningIn ? 'Redirecting to Google...' : 'Sign in with Google'}</span>
            </button>
            <p className="field-hint">
              Admin emails automatically unlock the <strong>Admin Portal</strong>; all other verified Google users enter the <strong>User Portal</strong>.
            </p>
          </div>
        )}

        {showSetup && (
          <form className="card-subtle section-stack" style={{ gap: '14px' }} onSubmit={handleSaveConfig}>
            <div className="row-between">
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '0.94rem' }}>
                <Database size={16} style={{ color: 'var(--primary-600)' }} />
                <span>Connect Supabase Backend (Auth + PostgreSQL)</span>
              </div>
              <span className="badge badge-neutral">Required for Google Login</span>
            </div>

            <div className="field-group">
              <label htmlFor="sb-url-input" className="field-label">
                Supabase Project URL
              </label>
              <input
                id="sb-url-input"
                type="url"
                className="text-input mono"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://your-project.supabase.co"
              />
            </div>

            <div className="field-group">
              <label htmlFor="sb-key-input" className="field-label">
                Supabase Anon Public Key
              </label>
              <input
                id="sb-key-input"
                type="password"
                className="text-input mono"
                value={anonKeyInput}
                onChange={(e) => setAnonKeyInput(e.target.value)}
                placeholder="eyJhbGciOi..."
              />
            </div>

            <div className="field-group">
              <label htmlFor="sb-admins-input" className="field-label">
                Admin Google Email(s) (comma-separated)
              </label>
              <input
                id="sb-admins-input"
                type="text"
                className="text-input mono"
                value={adminEmailsInput}
                onChange={(e) => setAdminEmailsInput(e.target.value)}
                placeholder="sir@gmail.com"
              />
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
