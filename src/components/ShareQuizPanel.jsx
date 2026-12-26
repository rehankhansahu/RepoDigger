import { useState } from 'react';
import {
  CalendarClock,
  Check,
  Clock,
  Copy,
  Link2,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { createSharedQuiz, isSupabaseConfigured } from '../services/supabaseClient.js';
import {
  MAX_ASSIGNED_EMAILS,
  formatQuizPublishSummary,
  parseAndValidateEmails,
  validateScheduleWindow,
} from '../utils/quizAccess.js';

export function ShareQuizPanel({
  repoFullName,
  repoUrl,
  language,
  questions,
  user,
  onGenerateDifferentQuestions,
  onQuizShared,
  onReturnToMentorDesk,
}) {
  const [title, setTitle] = useState(`${repoFullName || 'Repository'} Quiz`);
  const [questionSource, setQuestionSource] = useState('same'); // 'same' | 'different'

  // Part A: Access mode
  const [accessMode, setAccessMode] = useState('everyone'); // 'everyone' | 'specific'
  const [emailInput, setEmailInput] = useState('');
  const [emailChips, setEmailChips] = useState([]);
  const [emailHintError, setEmailHintError] = useState('');

  // Part B: Schedule & duration
  const [scheduleMode, setScheduleMode] = useState('none'); // 'none' | 'window'
  const [startsAtLocal, setStartsAtLocal] = useState('');
  const [endsAtLocal, setEndsAtLocal] = useState('');
  const [timeMode, setTimeMode] = useState('full'); // 'full' | 'timed'
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(10);
  const [strictProctoring, setStrictProctoring] = useState(true);

  const [isPublishing, setIsPublishing] = useState(false);
  const [publishStatus, setPublishStatus] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const configured = isSupabaseConfigured();

  const handleAddEmails = () => {
    if (!emailInput.trim()) return;
    const res = parseAndValidateEmails(emailInput, emailChips);
    setEmailChips(res.emails);
    if (res.invalid.length > 0) {
      setEmailHintError(`Skipped invalid email(s): ${res.invalid.slice(0, 5).join(', ')}`);
    } else if (res.overLimit) {
      setEmailHintError(`Maximum ${MAX_ASSIGNED_EMAILS} students allowed.`);
    } else if (res.duplicates.length > 0) {
      setEmailHintError(`Skipped duplicate email(s): ${res.duplicates.slice(0, 3).join(', ')}`);
    } else {
      setEmailHintError('');
    }
    setEmailInput('');
  };

  const handleRemoveEmail = (email) => {
    setEmailChips((prev) => prev.filter((item) => item !== email));
  };

  const handlePublish = async () => {
    if (!questions || questions.length === 0) return;
    setError('');
    setPublishStatus('');

    // Parse any pending text inside textarea alongside existing chips
    let finalEmails = [...emailChips];
    if (accessMode === 'specific') {
      if (emailInput.trim()) {
        const parsed = parseAndValidateEmails(emailInput, emailChips);
        if (parsed.invalid.length > 0) {
          setError(`Invalid email address(es): ${parsed.invalid.slice(0, 5).join(', ')}`);
          return;
        }
        if (parsed.overLimit) {
          setError(`Maximum ${MAX_ASSIGNED_EMAILS} students allowed.`);
          return;
        }
        finalEmails = parsed.emails;
        setEmailChips(finalEmails);
        setEmailInput('');
      }
      if (finalEmails.length === 0) {
        setError('Please add at least one valid student email for Specific students only mode.');
        return;
      }
    }

    const sched = validateScheduleWindow({
      scheduleMode,
      startsAtLocal,
      endsAtLocal,
      timeMode: scheduleMode === 'window' ? 'timed' : timeMode,
      timeLimitMinutes,
    });
    if (!sched.valid) {
      setError(sched.error);
      return;
    }

    setIsPublishing(true);
    try {
      let targetQuestions = questions;
      if (questionSource === 'different' && onGenerateDifferentQuestions) {
        setPublishStatus('Generating a fresh set of different questions for the student...');
        targetQuestions = await onGenerateDifferentQuestions();
        if (!Array.isArray(targetQuestions) || targetQuestions.length === 0) {
          throw new Error('Could not generate a new question set. Try again.');
        }
      }

      setPublishStatus('Creating shareable quiz link...');
      const result = await createSharedQuiz({
        title,
        repoFullName,
        repoUrl,
        language,
        questions: targetQuestions,
        strictProctoring,
        accessMode,
        assignedEmails: accessMode === 'specific' ? finalEmails : [],
        scheduleMode,
        startsAt: sched.startsAtIso,
        endsAt: sched.endsAtIso,
        timeLimitMinutes: sched.durationMinutes,
        user,
      });
      setShareUrl(result.shareUrl);
      setPublishStatus('');
      onQuizShared?.(result.quiz);
    } catch (err) {
      setPublishStatus('');
      setError(err?.message || 'Failed to create shareable quiz link.');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const pendingValidCount =
    accessMode === 'specific'
      ? parseAndValidateEmails(emailInput, emailChips).emails.length
      : 0;

  const summaryText = formatQuizPublishSummary({
    accessMode,
    emailsCount: pendingValidCount,
    scheduleMode,
    startsAtLocal,
    endsAtLocal,
    timeMode: scheduleMode === 'window' ? 'timed' : timeMode,
    timeLimitMinutes,
    language,
  });

  return (
    <div
      className="card-subtle section-stack"
      style={{ gap: '14px', border: '1px solid var(--primary-200)' }}
    >
      <div className="row-between">
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            fontWeight: 700,
            fontSize: '0.96rem',
          }}
        >
          <Link2 size={17} style={{ color: 'var(--primary-600)' }} />
          <span>Create Student Quiz Link</span>
        </div>
        <span className="badge badge-blue">
          <ShieldCheck size={12} />
          <span>{strictProctoring ? 'Anti-Cheat ON' : 'Standard'}</span>
        </span>
      </div>

      {!configured ? (
        <p className="field-hint">
          Connect Supabase in Setup / Admin Settings to publish cross-device student quiz URLs.
        </p>
      ) : (
        <>
          <div className="field-group">
            <label htmlFor="share-quiz-title" className="field-label">
              Quiz Title
            </label>
            <input
              id="share-quiz-title"
              type="text"
              className="text-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Quiz title for students"
            />
          </div>

          {/* Question Source Choice */}
          <div className="field-group">
            <span className="field-label">Questions for Student URL</span>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-sm ${questionSource === 'same' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setQuestionSource('same')}
              >
                <Sparkles size={14} />
                <span>Use These Same Questions ({questions?.length || 0})</span>
              </button>
              {onGenerateDifferentQuestions && (
                <button
                  type="button"
                  className={`btn btn-sm ${questionSource === 'different' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setQuestionSource('different')}
                >
                  <RefreshCw size={14} />
                  <span>Generate New / Different Questions</span>
                </button>
              )}
            </div>
          </div>

          {/* PART A: Who can take? */}
          <div className="field-group">
            <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <Users size={14} />
              <span>Who can take?</span>
            </span>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-sm ${accessMode === 'everyone' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setAccessMode('everyone');
                  setError('');
                }}
              >
                Everyone with the link
              </button>
              <button
                type="button"
                className={`btn btn-sm ${accessMode === 'specific' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setAccessMode('specific');
                  setError('');
                }}
              >
                Specific students only
              </button>
            </div>

            {accessMode === 'specific' && (
              <div className="section-stack" style={{ gap: '8px', marginTop: '6px' }}>
                <label htmlFor="share-student-emails" className="field-hint" style={{ margin: 0 }}>
                  Enter student email(s) separated by comma or new line (max {MAX_ASSIGNED_EMAILS}).
                </label>
                <div className="input-row" style={{ alignItems: 'flex-start' }}>
                  <textarea
                    id="share-student-emails"
                    className="text-input mono"
                    rows={2}
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="student1@gmail.com, student2@gmail.com"
                    aria-label="Assign to Specific Student Email(s)"
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleAddEmails}
                    style={{ whiteSpace: 'nowrap' }}
                  >
                    <Plus size={14} />
                    <span>Add</span>
                  </button>
                </div>
                {emailHintError && (
                  <span style={{ fontSize: '0.8rem', color: 'var(--danger-text)' }}>{emailHintError}</span>
                )}
                {emailChips.length > 0 && (
                  <div className="chip-list">
                    {emailChips.map((email) => (
                      <span key={email} className="badge badge-blue mono" style={{ gap: '6px', padding: '4px 10px' }}>
                        <Mail size={11} />
                        <span>{email}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveEmail(email)}
                          aria-label={`Remove ${email}`}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: 'inherit',
                            cursor: 'pointer',
                            padding: 0,
                            display: 'inline-flex',
                          }}
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* PART B: When can it be taken? */}
          <div className="field-group">
            <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <CalendarClock size={14} />
              <span>When can it be taken?</span>
            </span>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-sm ${scheduleMode === 'none' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setScheduleMode('none');
                  setError('');
                }}
              >
                No schedule (open until closed)
              </button>
              <button
                type="button"
                className={`btn btn-sm ${scheduleMode === 'window' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setScheduleMode('window');
                  setTimeMode('timed');
                  setError('');
                }}
              >
                Scheduled window
              </button>
            </div>

            {scheduleMode === 'window' && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                  gap: '10px',
                  marginTop: '6px',
                }}
              >
                <div className="field-group">
                  <label htmlFor="share-window-start" className="field-hint" style={{ margin: 0 }}>
                    Start Date &amp; Time
                  </label>
                  <input
                    id="share-window-start"
                    type="datetime-local"
                    className="text-input"
                    value={startsAtLocal}
                    onChange={(e) => setStartsAtLocal(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="share-window-end" className="field-hint" style={{ margin: 0 }}>
                    End Date &amp; Time
                  </label>
                  <input
                    id="share-window-end"
                    type="datetime-local"
                    className="text-input"
                    value={endsAtLocal}
                    onChange={(e) => setEndsAtLocal(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Duration */}
          <div className="field-group">
            <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <Clock size={14} />
              <span>Time Limit</span>
            </span>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              {scheduleMode === 'none' && (
                <button
                  type="button"
                  className={`btn btn-sm ${timeMode === 'full' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setTimeMode('full')}
                >
                  Full Time (No Limit)
                </button>
              )}
              <button
                type="button"
                className={`btn btn-sm ${timeMode === 'timed' || scheduleMode === 'window' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setTimeMode('timed')}
              >
                Specific Time
              </button>
              {(timeMode === 'timed' || scheduleMode === 'window') && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <input
                    id="share-time-minutes"
                    type="number"
                    min="1"
                    max="300"
                    className="number-input"
                    style={{ width: '90px', padding: '6px 10px' }}
                    value={timeLimitMinutes}
                    onChange={(e) => setTimeLimitMinutes(e.target.value)}
                    aria-label="Time limit in minutes"
                  />
                  <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>minutes (1–300)</span>
                </div>
              )}
            </div>
          </div>

          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              fontSize: '0.84rem',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={strictProctoring}
              onChange={(e) => setStrictProctoring(e.target.checked)}
            />
            <span>Enable 1-strike Anti-Cheat</span>
          </label>

          {/* Live Summary Line */}
          <div className="alert alert-info" style={{ padding: '8px 12px', fontSize: '0.84rem' }} role="status">
            <span>
              <strong>Summary:</strong> {summaryText}
            </span>
          </div>

          <div className="row-between">
            <button
              type="button"
              className="btn btn-primary"
              onClick={handlePublish}
              disabled={isPublishing || !questions?.length}
            >
              {isPublishing ? <Loader2 size={15} className="spin" /> : <Link2 size={15} />}
              <span>
                {isPublishing
                  ? 'Publishing...'
                  : shareUrl
                    ? 'Create Another Student URL'
                    : 'Create Student URL'}
              </span>
            </button>
            {publishStatus && (
              <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{publishStatus}</span>
            )}
          </div>

          {error && (
            <div className="alert alert-danger" role="alert" style={{ padding: '8px 12px', fontSize: '0.84rem' }}>
              <span>{error}</span>
            </div>
          )}

          {shareUrl && (
            <div className="section-stack" style={{ gap: '8px' }}>
              <div className="input-row" style={{ alignItems: 'center' }}>
                <input
                  type="text"
                  readOnly
                  className="text-input mono"
                  value={shareUrl}
                  aria-label="Shareable student quiz URL"
                  onClick={(e) => e.currentTarget.select()}
                />
                <button type="button" className="btn btn-secondary" onClick={handleCopy}>
                  {copied ? <Check size={15} /> : <Copy size={15} />}
                  <span>{copied ? 'Copied!' : 'Copy URL'}</span>
                </button>
              </div>
              {onReturnToMentorDesk && (
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={onReturnToMentorDesk}
                  >
                    Back to Mentor Desk
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
