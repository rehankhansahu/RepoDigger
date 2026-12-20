import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  Mail,
  Plus,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  buildSharedQuizUrl,
  deleteQuizAttempt,
  deleteSharedQuiz,
  toggleSharedQuizActive,
  warnAndContinueAttempt,
} from '../services/supabaseClient.js';

export function buildAttemptReportText(attempt, questions = []) {
  const qs = Array.isArray(questions) ? questions : [];
  const answers = attempt?.answers || {};
  const lines = [
    '============================================================',
    'REPODIGGER - STUDENT ATTEMPT REPORT',
    '============================================================',
    `Student Name   : ${attempt?.user_name || 'N/A'}`,
    `Student Email  : ${attempt?.user_email || 'N/A'}`,
    `Quiz Title     : ${attempt?.quiz_title || attempt?.repo_full_name || 'Quiz'}`,
    `Repository     : ${attempt?.repo_full_name || 'N/A'}`,
    `Status         : ${attempt?.status || 'N/A'}${attempt?.timed_out ? ' (Time Expired)' : ''}`,
    `Score          : ${attempt?.score ?? 0} / ${attempt?.total_questions ?? qs.length}`,
    `Started At     : ${attempt?.started_at ? new Date(attempt.started_at).toLocaleString() : 'N/A'}`,
    `Completed At   : ${attempt?.completed_at ? new Date(attempt.completed_at).toLocaleString() : 'N/A'}`,
  ];

  if (attempt?.violation_reason) {
    lines.push(`Violation      : ${attempt.violation_reason}`);
  }

  lines.push(
    '',
    '------------------------------------------------------------',
    'QUESTIONS, OPTIONS & STUDENT ANSWERS',
    '------------------------------------------------------------'
  );

  if (qs.length === 0) {
    lines.push('No question snapshot stored for this attempt.');
  } else {
    qs.forEach((q, idx) => {
      const userChoice = answers[q.id];
      const isCorrect = userChoice === q.correctAnswer;
      lines.push('');
      lines.push(`Q${idx + 1}. [${q.difficulty || 'N/A'}] ${q.question}`);
      if (q.codeSnippet) {
        lines.push('Code:');
        lines.push(q.codeSnippet);
      }
      for (const key of ['A', 'B', 'C', 'D']) {
        lines.push(`  ${key}. ${q.options?.[key] || ''}`);
      }
      lines.push(
        `Student Answer : ${userChoice ? `${userChoice}. ${q.options?.[userChoice] || ''} (${isCorrect ? 'Correct' : 'Incorrect'})` : 'Not answered'}`
      );
      lines.push(`Correct Answer : ${q.correctAnswer}. ${q.options?.[q.correctAnswer] || ''}`);
      if (q.explanation) lines.push(`Explanation    : ${q.explanation}`);
      if (q.sourceFile) lines.push(`Source File    : ${q.sourceFile}`);
    });
  }

  lines.push(
    '',
    '============================================================',
    'Developed by Muhammad Rehan - https://rehankhansahu.github.io/muhammad-rehan-portfolio/',
    '============================================================'
  );

  return lines.join('\n');
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function formatRemainingClock(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function AttemptsMonitorTab({
  attempts,
  sharedQuizzes,
  onReload,
  onError,
  onToast,
  canWarnResume = false,
  title = 'Live Student Attempts & Anti-Cheat Log',
}) {
  const [attemptFilter, setAttemptFilter] = useState('all'); // 'all' | 'cheating' | 'completed'
  const [viewingAttempt, setViewingAttempt] = useState(null);
  const [confirmPermanentDelete, setConfirmPermanentDelete] = useState(false);
  const [resumingAttemptId, setResumingAttemptId] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const cheatingAttempts = useMemo(
    () => attempts.filter((a) => a.status === 'terminated_cheating'),
    [attempts]
  );

  useEffect(() => {
    if (cheatingAttempts.length === 0) return undefined;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [cheatingAttempts.length]);

  const getRemainingAttemptMs = useCallback(
    (attempt) => {
      const linkedQuiz = sharedQuizzes.find((q) => q.id === attempt?.quiz_id);
      const limitMins = Number(attempt?.time_limit_minutes || linkedQuiz?.time_limit_minutes || 0);
      if (!limitMins || limitMins <= 0 || !attempt?.started_at) return null;
      const deadlineMs = new Date(attempt.started_at).getTime() + limitMins * 60_000;
      return Math.max(0, deadlineMs - nowMs);
    },
    [sharedQuizzes, nowMs]
  );

  const filteredAttempts = useMemo(() => {
    if (attemptFilter === 'cheating') return cheatingAttempts;
    if (attemptFilter === 'completed') return attempts.filter((a) => a.status === 'completed');
    return attempts;
  }, [attempts, cheatingAttempts, attemptFilter]);

  const resolveAttemptQuestions = useCallback(
    (attempt) => {
      if (Array.isArray(attempt?.questions_snapshot) && attempt.questions_snapshot.length > 0) {
        return attempt.questions_snapshot;
      }
      const linkedQuiz = sharedQuizzes.find((q) => q.id === attempt?.quiz_id);
      return Array.isArray(linkedQuiz?.questions) ? linkedQuiz.questions : [];
    },
    [sharedQuizzes]
  );

  const handleDownloadAttemptTxt = (attempt) => {
    const qs = resolveAttemptQuestions(attempt);
    const report = buildAttemptReportText(attempt, qs);
    const slug = (attempt?.user_email || 'student')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-|-$/g, '');
    const blob = new Blob([report], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slug}-attempt-report.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDeleteAttemptPermanently = async (attemptId) => {
    try {
      await deleteQuizAttempt(attemptId);
      setViewingAttempt(null);
      setConfirmPermanentDelete(false);
      onToast?.('Student attempt permanently removed.');
      await onReload?.();
    } catch (err) {
      onError?.(err?.message || 'Failed to delete attempt.');
    }
  };

  const handleWarnAndContinue = async (attempt) => {
    setResumingAttemptId(attempt.id);
    try {
      await warnAndContinueAttempt(attempt.id, {
        warningMessage: `Final Warning from Super Admin: Resume "${attempt.quiz_title || 'Quiz'}" with your remaining time. Any further violation will permanently lock this attempt.`,
        existingEvents: attempt.violation_events,
      });
      onToast?.(`Warning sent — ${attempt.user_name || attempt.user_email} can now continue from remaining time.`);
      await onReload?.();
    } catch (err) {
      onError?.(err?.message || 'Could not resume attempt.');
    } finally {
      setResumingAttemptId('');
    }
  };

  return (
    <div className="card section-stack">
      <div className="row-between">
        <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>{title}</h3>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn btn-sm ${attemptFilter === 'all' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setAttemptFilter('all')}
          >
            All ({attempts.length})
          </button>
          <button
            type="button"
            className={`btn btn-sm ${attemptFilter === 'cheating' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setAttemptFilter('cheating')}
          >
            Cheating Alerts ({cheatingAttempts.length})
          </button>
          <button
            type="button"
            className={`btn btn-sm ${attemptFilter === 'completed' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setAttemptFilter('completed')}
          >
            Completed
          </button>
        </div>
      </div>

      {filteredAttempts.length === 0 ? (
        <p className="field-hint">No student quiz attempts or violations recorded yet.</p>
      ) : (
        <div className="admin-list">
          {filteredAttempts.map((a) => {
            const isCheating = a.status === 'terminated_cheating';
            const isCompleted = a.status === 'completed';
            const remainingMs = isCheating ? getRemainingAttemptMs(a) : null;
            const canContinueWithWarning =
              isCheating && canWarnResume && (remainingMs === null || remainingMs > 0);

            return (
              <article
                key={a.id}
                className="review-item"
                style={
                  isCheating
                    ? { borderColor: 'var(--danger-border)', background: 'var(--danger-bg)' }
                    : undefined
                }
              >
                <div className="row-between">
                  <div>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: '0.96rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <span>{a.user_name || a.user_email}</span>
                      <span className="mono" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        ({a.user_email})
                      </span>
                    </div>
                    <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                      Quiz: <strong>{a.quiz_title || a.repo_full_name || 'Quiz'}</strong> · Started{' '}
                      {formatDateTime(a.started_at)}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span className="badge badge-neutral mono">
                      Score: {a.score} / {a.total_questions}
                    </span>
                    <span
                      className={`badge ${
                        isCheating ? 'badge-hard' : isCompleted ? 'badge-easy' : 'badge-medium'
                      }`}
                    >
                      {isCheating ? 'TERMINATED — CHEATING' : isCompleted ? 'Completed' : 'In Progress'}
                    </span>
                  </div>
                </div>

                {isCheating && (
                  <div className="section-stack" style={{ gap: '6px' }}>
                    <div
                      style={{
                        fontSize: '0.86rem',
                        color: 'var(--danger-text)',
                        fontWeight: 600,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <ShieldAlert size={15} />
                      <span>Violation: {a.violation_reason || 'Suspicious activity / tab switch detected'}</span>
                    </div>
                    {remainingMs !== null && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span className={`badge mono ${remainingMs > 0 ? 'badge-medium' : 'badge-neutral'}`}>
                          <Clock size={12} />
                          <span>
                            {remainingMs > 0
                              ? `Background Time Left: ${formatRemainingClock(remainingMs)}`
                              : 'Background Time Expired'}
                          </span>
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
                  {canContinueWithWarning && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={resumingAttemptId === a.id}
                      onClick={() => handleWarnAndContinue(a)}
                      title="Send final warning and let student resume from remaining time"
                    >
                      <RotateCcw size={14} />
                      <span>
                        {resumingAttemptId === a.id ? 'Resuming...' : 'Warn & Continue Quiz'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setViewingAttempt(a);
                      setConfirmPermanentDelete(false);
                    }}
                  >
                    <Eye size={14} />
                    <span>View Questions &amp; Answers</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleDownloadAttemptTxt(a)}
                  >
                    <Download size={14} />
                    <span>Save .txt</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    onClick={() => handleDeleteAttemptPermanently(a.id)}
                    title="Remove attempt permanently"
                  >
                    <Trash2 size={14} />
                    <span>Remove</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {viewingAttempt && (
        <div
          className="card-subtle section-stack"
          style={{
            border: '1.5px solid var(--primary-500)',
            marginTop: '10px',
          }}
          role="region"
          aria-label="Attempt Details Viewer"
        >
          <div className="row-between">
            <div>
              <h4 style={{ margin: '0 0 4px', fontSize: '1.05rem', fontWeight: 700 }}>
                {viewingAttempt.user_name || viewingAttempt.user_email} —{' '}
                {viewingAttempt.quiz_title || 'Quiz Review'}
              </h4>
              <div className="mono" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {viewingAttempt.user_email} · Score: {viewingAttempt.score} / {viewingAttempt.total_questions} ·
                Status: {viewingAttempt.status}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => handleDownloadAttemptTxt(viewingAttempt)}
              >
                <Download size={14} />
                <span>Save Questions (.txt)</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setViewingAttempt(null);
                  setConfirmPermanentDelete(false);
                }}
              >
                <span>Keep &amp; Close</span>
              </button>
              <button
                type="button"
                className="btn btn-danger-outline btn-sm"
                onClick={() => setConfirmPermanentDelete(true)}
                title="Closing with X permanently removes this attempt"
              >
                <X size={14} />
                <span>✕ Remove Permanently</span>
              </button>
            </div>
          </div>

          {confirmPermanentDelete && (
            <div className="alert alert-danger" role="alert">
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  flexWrap: 'wrap',
                }}
              >
                <span>
                  <strong>Warning:</strong> Closing via ✕ will permanently remove this student attempt &amp; answers
                  from the database. Save <code>.txt</code> first if you want a backup.
                </span>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    onClick={() => handleDeleteAttemptPermanently(viewingAttempt.id)}
                  >
                    Confirm Permanent Delete
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setConfirmPermanentDelete(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}

          {resolveAttemptQuestions(viewingAttempt).length === 0 ? (
            <p className="field-hint">No saved question snapshot found for this attempt.</p>
          ) : (
            <div className="admin-list">
              {resolveAttemptQuestions(viewingAttempt).map((q, idx) => {
                const studentAns = viewingAttempt.answers?.[q.id];
                const isRight = studentAns === q.correctAnswer;
                return (
                  <div key={q.id || idx} className="review-item">
                    <div className="row-between">
                      <span className="badge badge-neutral">
                        Q{idx + 1} · {q.difficulty || 'Question'}
                      </span>
                      <span className={`badge ${isRight ? 'badge-easy' : 'badge-hard'}`}>
                        {isRight ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                        <span>{studentAns ? (isRight ? 'Correct' : 'Incorrect') : 'Not Answered'}</span>
                      </span>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>{q.question}</div>
                    {q.codeSnippet && (
                      <pre className="code-snippet-block">
                        <code>{q.codeSnippet}</code>
                      </pre>
                    )}
                    <div style={{ display: 'grid', gap: '4px', fontSize: '0.86rem' }}>
                      {['A', 'B', 'C', 'D'].map((optKey) => {
                        const isPicked = studentAns === optKey;
                        const isCorrectOpt = q.correctAnswer === optKey;
                        return (
                          <div
                            key={optKey}
                            style={{
                              padding: '5px 8px',
                              borderRadius: '6px',
                              background: isCorrectOpt
                                ? 'var(--success-bg)'
                                : isPicked
                                  ? 'var(--danger-bg)'
                                  : 'transparent',
                              color: isCorrectOpt
                                ? 'var(--success-text)'
                                : isPicked
                                  ? 'var(--danger-text)'
                                  : 'var(--text-secondary)',
                              fontWeight: isPicked || isCorrectOpt ? 600 : 400,
                            }}
                          >
                            <strong>{optKey}.</strong> {q.options?.[optKey] || ''}{' '}
                            {isPicked && <span>(Student picked)</span>}
                            {isCorrectOpt && <span>(Correct answer)</span>}
                          </div>
                        );
                      })}
                    </div>
                    {q.sourceFile && (
                      <div>
                        <span className="source-pill">
                          <FileCode2 size={13} />
                          <span>{q.sourceFile}</span>
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function SharedQuizzesTab({
  sharedQuizzes,
  onGoToGenerator,
  onReload,
  onError,
  onToast,
  title = 'Published Student Quiz URLs',
  showCreator = false,
}) {
  const [copiedQuizId, setCopiedQuizId] = useState('');

  const handleCopyQuizUrl = async (quizId) => {
    const url = buildSharedQuizUrl(quizId);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedQuizId(quizId);
      setTimeout(() => setCopiedQuizId(''), 2000);
    } catch {
      // Ignore clipboard fallback
    }
  };

  const handleToggleQuizActive = async (quiz) => {
    try {
      await toggleSharedQuizActive(quiz.id, !quiz.is_active);
      await onReload?.();
    } catch (err) {
      onError?.(err?.message || 'Failed to update quiz status.');
    }
  };

  const handleDeleteQuiz = async (quizId) => {
    try {
      await deleteSharedQuiz(quizId);
      onToast?.('Shared quiz deleted.');
      await onReload?.();
    } catch (err) {
      onError?.(err?.message || 'Failed to delete quiz.');
    }
  };

  return (
    <div className="card section-stack">
      <div className="row-between">
        <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>{title}</h3>
        {onGoToGenerator && (
          <button type="button" className="btn btn-primary btn-sm" onClick={onGoToGenerator}>
            <Plus size={14} />
            <span>New Repo Quiz URL</span>
          </button>
        )}
      </div>

      {sharedQuizzes.length === 0 ? (
        <p className="field-hint">
          No shared quizzes created yet. Generate MCQs from any repository, then click &quot;Create Student URL&quot;.
        </p>
      ) : (
        <div className="admin-list">
          {sharedQuizzes.map((qz) => {
            const url = buildSharedQuizUrl(qz.id);
            const qCount = Array.isArray(qz.questions) ? qz.questions.length : 0;
            return (
              <div key={qz.id} className="review-item">
                <div className="row-between">
                  <div>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: '0.96rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <span>{qz.title}</span>
                      <span className="badge badge-blue">{qCount} Qs</span>
                      <span className="badge badge-neutral">
                        <Clock size={12} />
                        <span>{qz.time_limit_minutes ? `${qz.time_limit_minutes} min` : 'Full Time'}</span>
                      </span>
                      {qz.strict_proctoring && <span className="badge badge-hard">Anti-Cheat ON</span>}
                      <span className={`badge ${qz.is_active ? 'badge-easy' : 'badge-neutral'}`}>
                        {qz.is_active ? 'Open' : 'Closed'}
                      </span>
                    </div>
                    <div className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                      {qz.repo_full_name} · {formatDateTime(qz.created_at)}
                      {showCreator && qz.created_by_email ? ` · By ${qz.created_by_email}` : ''}
                    </div>
                    {Array.isArray(qz.assigned_emails) && qz.assigned_emails.length > 0 && (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          marginTop: '4px',
                          fontSize: '0.78rem',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <Mail size={12} />
                        <span className="mono">Assigned to: {qz.assigned_emails.join(', ')}</span>
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleCopyQuizUrl(qz.id)}>
                      {copiedQuizId === qz.id ? <Check size={14} /> : <Copy size={14} />}
                      <span>{copiedQuizId === qz.id ? 'Copied!' : 'Copy URL'}</span>
                    </button>
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-ghost btn-sm"
                      title="Open quiz URL"
                    >
                      <ExternalLink size={14} />
                    </a>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleToggleQuizActive(qz)}>
                      {qz.is_active ? 'Close' : 'Reopen'}
                    </button>
                    <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => handleDeleteQuiz(qz.id)}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
