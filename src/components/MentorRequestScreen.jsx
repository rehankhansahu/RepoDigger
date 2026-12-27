import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  GraduationCap,
  Loader2,
  LogOut,
  RefreshCw,
  Send,
  XCircle,
} from 'lucide-react';
import { t } from '../utils/i18n.js';
import {
  MENTOR_REQUEST_LIMITS,
  getFriendlyMentorRequestError,
  validateMentorRequestInput,
} from '../utils/mentorValidation.js';

export function MentorRequestScreen({
  language = 'en',
  user,
  mentorStatus,
  onSubmitRequest,
  onRefreshStatus,
  onOpenMentorHome,
  onSignOut,
}) {
  const [fullName, setFullName] = useState(user?.user_metadata?.full_name || '');
  const [institution, setInstitution] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [forceForm, setForceForm] = useState(false);

  const role = mentorStatus?.role || 'user';
  const latest = mentorStatus?.latest_request || null;
  const isApproved = role === 'teacher' || role === 'admin' || latest?.status === 'approved';
  const isPending = !isApproved && !forceForm && latest?.status === 'pending';
  const isRejected = !isApproved && !forceForm && latest?.status === 'rejected';

  useEffect(() => {
    if (isApproved) {
      setForceForm(false);
    }
  }, [isApproved]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const check = validateMentorRequestInput({ fullName, institution, reason });
    if (!check.valid) {
      setError(t(language, 'mentorApproval.errInvalidInput'));
      return;
    }
    setSubmitting(true);
    try {
      await onSubmitRequest(check.cleaned);
      setForceForm(false);
    } catch (err) {
      setError(getFriendlyMentorRequestError(err, language));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheck = async () => {
    setChecking(true);
    setError('');
    try {
      await onRefreshStatus?.();
    } catch (err) {
      setError(getFriendlyMentorRequestError(err, language));
    } finally {
      setChecking(false);
    }
  };

  return (
    <section
      className="card portal-hero-mentor section-stack"
      style={{ maxWidth: '640px', margin: '18px auto', gap: '18px' }}
    >
      <div style={{ textAlign: 'center' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
          <span className="badge badge-mentor">
            <GraduationCap size={13} />
            <span>Mentor Desk</span>
          </span>
          {user?.email && <span className="badge badge-neutral mono">{user.email}</span>}
        </div>
        <h2 className="card-title" style={{ marginBottom: '6px' }}>
          {t(language, 'mentorApproval.title')}
        </h2>
        <p className="card-subtitle" style={{ margin: 0 }}>
          {t(language, 'mentorApproval.subtitle')}
        </p>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>{error}</span>
        </div>
      )}

      {isApproved ? (
        <div className="card-subtle section-stack" style={{ gap: '12px' }}>
          <div className="alert alert-success" role="status" style={{ margin: 0 }}>
            <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{t(language, 'mentorApproval.approvedMsg')}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button type="button" className="btn btn-mentor" onClick={onOpenMentorHome}>
              <GraduationCap size={16} />
              <span>{t(language, 'mentorApproval.openMentorHomeBtn')}</span>
            </button>
          </div>
        </div>
      ) : isPending ? (
        <div className="card-subtle section-stack" style={{ gap: '12px' }}>
          <div className="alert alert-info" role="status" style={{ margin: 0 }}>
            <Clock size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>
              <div style={{ fontWeight: 700 }}>{t(language, 'mentorApproval.pendingTitle')}</div>
              <div style={{ fontSize: '0.85rem', marginTop: '2px' }}>
                {t(language, 'mentorApproval.pendingDesc')}
              </div>
              {latest?.created_at && (
                <div className="mono" style={{ fontSize: '0.78rem', marginTop: '4px', color: 'var(--text-muted)' }}>
                  Submitted: {new Date(latest.created_at).toLocaleString()}
                </div>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
            {onSignOut && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onSignOut}>
                <LogOut size={14} />
                <span>Sign Out</span>
              </button>
            )}
            <button type="button" className="btn btn-primary btn-sm" onClick={handleCheck} disabled={checking}>
              <RefreshCw size={14} className={checking ? 'spin' : ''} />
              <span>{t(language, 'mentorApproval.checkStatusBtn')}</span>
            </button>
          </div>
        </div>
      ) : isRejected ? (
        <div className="card-subtle section-stack" style={{ gap: '12px' }}>
          <div className="alert alert-danger" role="status" style={{ margin: 0 }}>
            <XCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>
              <div style={{ fontWeight: 700 }}>{t(language, 'mentorApproval.rejectedTitle')}</div>
              {latest?.admin_note && (
                <div style={{ fontSize: '0.86rem', marginTop: '4px' }}>
                  <strong>Note:</strong> {latest.admin_note}
                </div>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
            {onSignOut && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onSignOut}>
                <LogOut size={14} />
                <span>Sign Out</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setReason(latest?.reason || '');
                setInstitution(latest?.institution || '');
                setForceForm(true);
              }}
            >
              <span>{t(language, 'mentorApproval.requestAgainBtn')}</span>
            </button>
          </div>
        </div>
      ) : (
        <form className="section-stack" style={{ gap: '12px' }} onSubmit={handleSubmit} noValidate>
          <div className="field-group">
            <label htmlFor="mentor-req-name" className="field-label">
              <span>{t(language, 'mentorApproval.fullNameLabel')}</span>
            </label>
            <input
              id="mentor-req-name"
              type="text"
              className="text-input"
              maxLength={MENTOR_REQUEST_LIMITS.NAME_MAX}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Prof. Ayesha Khan"
              required
            />
          </div>

          <div className="field-group">
            <label htmlFor="mentor-req-inst" className="field-label">
              <span>{t(language, 'mentorApproval.institutionLabel')}</span>
            </label>
            <input
              id="mentor-req-inst"
              type="text"
              className="text-input"
              maxLength={MENTOR_REQUEST_LIMITS.INSTITUTION_MAX}
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              placeholder="e.g. Computer Science Department"
            />
          </div>

          <div className="field-group">
            <label htmlFor="mentor-req-reason" className="field-label">
              <span>{t(language, 'mentorApproval.reasonLabel')}</span>
              <span className="mono" style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                {reason.trim().length} / {MENTOR_REQUEST_LIMITS.REASON_MAX}
              </span>
            </label>
            <textarea
              id="mentor-req-reason"
              className="text-input"
              rows={3}
              maxLength={MENTOR_REQUEST_LIMITS.REASON_MAX}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Briefly describe your courses or why you need mentor access (min 10 chars)..."
              required
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
            {onSignOut && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onSignOut}>
                <LogOut size={14} />
                <span>Sign Out</span>
              </button>
            )}
            <button type="submit" className="btn btn-mentor" disabled={submitting}>
              {submitting ? <Loader2 size={15} className="spin" /> : <Send size={15} />}
              <span>{t(language, 'mentorApproval.submitBtn')}</span>
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
