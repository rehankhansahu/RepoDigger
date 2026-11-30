import { useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Link2,
  Loader2,
  Mail,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { createSharedQuiz, isSupabaseConfigured } from '../services/supabaseClient.js';

export function ShareQuizPanel({
  repoFullName,
  repoUrl,
  language,
  questions,
  user,
  onGenerateDifferentQuestions,
  onQuizShared,
}) {
  const [title, setTitle] = useState(`${repoFullName || 'Repository'} Quiz`);
  const [questionSource, setQuestionSource] = useState('same'); // 'same' | 'different'
  const [assignedEmailsInput, setAssignedEmailsInput] = useState('');
  const [timeMode, setTimeMode] = useState('full'); // 'full' | 'timed'
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(10);
  const [strictProctoring, setStrictProctoring] = useState(true);

  const [isPublishing, setIsPublishing] = useState(false);
  const [publishStatus, setPublishStatus] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const configured = isSupabaseConfigured();

  const handlePublish = async () => {
    if (!questions || questions.length === 0) return;
    setIsPublishing(true);
    setError('');
    setPublishStatus('');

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
      const parsedEmails = assignedEmailsInput
        .split(/[\s,;]+/)
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);

      const resolvedTime =
        timeMode === 'timed' && Number(timeLimitMinutes) > 0
          ? Math.round(Number(timeLimitMinutes))
          : null;

      const result = await createSharedQuiz({
        title,
        repoFullName,
        repoUrl,
        language,
        questions: targetQuestions,
        strictProctoring,
        assignedEmails: parsedEmails,
        timeLimitMinutes: resolvedTime,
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
          <span>Create Student Quiz Link (Admin)</span>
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

          {/* Question Source Choice: Same vs Different */}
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

          {/* Specific Student Email(s) */}
          <div className="field-group">
            <label htmlFor="share-student-emails" className="field-label">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Mail size={14} />
                <span>Assign to Specific Student Email(s) (Optional)</span>
              </span>
            </label>
            <input
              id="share-student-emails"
              type="text"
              className="text-input mono"
              value={assignedEmailsInput}
              onChange={(e) => setAssignedEmailsInput(e.target.value)}
              placeholder="student@gmail.com (comma-separated, or leave blank for any signed-in student)"
            />
            <p className="field-hint">
              When that student signs in with their email, this quiz appears in their portal with{' '}
              <strong>Generated by: {user?.email || 'Admin'}</strong>.
            </p>
          </div>

          {/* Time Limit Assignment */}
          <div className="field-group">
            <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <Clock size={14} />
              <span>Time Limit</span>
            </span>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-sm ${timeMode === 'full' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setTimeMode('full')}
              >
                Full Time (No Limit)
              </button>
              <button
                type="button"
                className={`btn btn-sm ${timeMode === 'timed' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setTimeMode('timed')}
              >
                Specific Time
              </button>
              {timeMode === 'timed' && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <input
                    id="share-time-minutes"
                    type="number"
                    min="1"
                    max="180"
                    className="number-input"
                    style={{ width: '90px', padding: '6px 10px' }}
                    value={timeLimitMinutes}
                    onChange={(e) => setTimeLimitMinutes(e.target.value)}
                    aria-label="Time limit in minutes"
                  />
                  <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>minutes</span>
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
            <span>
              Enable 1-strike Anti-Cheat (terminates quiz &amp; alerts Admin if student switches tab/window or copies)
            </span>
          </label>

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
            <div className="alert alert-danger" style={{ padding: '8px 12px', fontSize: '0.84rem' }}>
              <span>{error}</span>
            </div>
          )}

          {shareUrl && (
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
          )}
        </>
      )}
    </div>
  );
}
