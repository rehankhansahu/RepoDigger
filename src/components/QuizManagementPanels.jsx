import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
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
  Search,
  Send,
  ShieldAlert,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  adminAllowRetake,
  adminSubmitAttempt,
  buildSharedQuizUrl,
  deleteQuizAttempt,
  deleteSharedQuiz,
  toggleSharedQuizActive,
  warnAndContinueAttempt,
} from '../services/supabaseClient.js';
import {
  formatLocalDateTime,
  formatRemainingClock,
  getQuizScheduleStatus,
  getRemainingAttemptMs,
} from '../utils/quizAccess.js';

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
  if (Number(attempt?.warning_count || 0) > 0) {
    lines.push(`Warning Count  : ${attempt.warning_count}`);
  }
  if (attempt?.resolution) {
    lines.push(`Resolution     : ${attempt.resolution}`);
  }
  if (attempt?.admin_note) {
    lines.push(`Admin Note     : ${attempt.admin_note}`);
  }
  if (attempt?.resolved_by) {
    lines.push(`Resolved By    : ${attempt.resolved_by}`);
  }
  if (Number(attempt?.retake_count || 0) > 0) {
    lines.push(`Retake Count   : ${attempt.retake_count}`);
  }
  if (attempt?.retake_allowed) {
    lines.push('Retake Allowed : Yes');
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

export function LiveAlertsPanel({
  attempts = [],
  sharedQuizzes = [],
  onReload,
  onError,
  onToast,
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [notesById, setNotesById] = useState({});
  const [busyId, setBusyId] = useState('');

  const activeAlerts = useMemo(
    () => attempts.filter((a) => a.status === 'terminated_cheating'),
    [attempts]
  );

  useEffect(() => {
    if (activeAlerts.length === 0) return undefined;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [activeAlerts.length]);

  if (activeAlerts.length === 0) return null;

  const resolveQuiz = (attempt) => sharedQuizzes.find((q) => q.id === attempt?.quiz_id) || null;

  const handleWarn = async (attempt) => {
    setBusyId(attempt.id);
    try {
      const note = (notesById[attempt.id] || '').trim();
      await warnAndContinueAttempt(attempt.id, { note });
      onToast?.(`Warning sent to ${attempt.user_name || attempt.user_email}. Quiz resumed.`);
      await onReload?.();
    } catch (err) {
      onError?.(err?.message || 'Could not warn and resume attempt.');
    } finally {
      setBusyId('');
    }
  };

  const handleSubmit = async (attempt) => {
    setBusyId(attempt.id);
    try {
      const note = (notesById[attempt.id] || '').trim();
      await adminSubmitAttempt(attempt.id, note);
      onToast?.(`Attempt submitted for ${attempt.user_name || attempt.user_email}.`);
      await onReload?.();
    } catch (err) {
      onError?.(err?.message || 'Could not submit attempt.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <section
      className="card section-stack"
      style={{ borderColor: 'var(--danger-border)', background: 'var(--danger-bg)' }}
      role="alert"
      aria-label="Live Cheating Alerts"
    >
      <div className="row-between">
        <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700, color: 'var(--danger-text)', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
          <ShieldAlert size={17} />
          <span>Live Alerts ({activeAlerts.length})</span>
        </h3>
        <span className="badge badge-hard">Action Required</span>
      </div>

      <div className="admin-list">
        {activeAlerts.map((a) => {
          const remainingMs = getRemainingAttemptMs(a, nowMs, resolveQuiz(a));
          const canWarn = remainingMs === null || remainingMs > 0;
          return (
            <div key={a.id} className="review-item" style={{ background: 'var(--bg-surface)' }}>
              <div className="row-between">
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>
                    {a.user_name || a.user_email}{' '}
                    <span className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      ({a.user_email})
                    </span>
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    Quiz: <strong>{a.quiz_title || a.repo_full_name}</strong> · Violated{' '}
                    {formatDateTime(a.violated_at || a.completed_at)}
                  </div>
                  <div style={{ fontSize: '0.83rem', color: 'var(--danger-text)', fontWeight: 600, marginTop: '2px' }}>
                    Reason: {a.violation_reason || 'Suspicious activity detected'}
                  </div>
                </div>
                {remainingMs !== null && (
                  <span className={`badge mono ${remainingMs > 0 ? 'badge-medium' : 'badge-neutral'}`}>
                    <Clock size={12} />
                    <span>
                      {remainingMs > 0
                        ? `Time left in background: ${formatRemainingClock(remainingMs)}`
                        : 'Background Time Expired'}
                    </span>
                  </span>
                )}
              </div>

              <div className="input-row" style={{ marginTop: '6px' }}>
                <input
                  type="text"
                  className="text-input"
                  placeholder="Optional admin/mentor note..."
                  value={notesById[a.id] || ''}
                  onChange={(e) => setNotesById((prev) => ({ ...prev, [a.id]: e.target.value }))}
                  aria-label={`Admin note for ${a.user_email}`}
                />
                {canWarn && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busyId === a.id}
                    onClick={() => handleWarn(a)}
                  >
                    <RotateCcw size={14} />
                    <span>Warn &amp; Continue</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-danger-outline btn-sm"
                  disabled={busyId === a.id}
                  onClick={() => handleSubmit(a)}
                >
                  <Send size={14} />
                  <span>Submit for student</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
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
  const [submittingAttemptId, setSubmittingAttemptId] = useState('');
  const [retakingAttemptId, setRetakingAttemptId] = useState('');
  const [confirmRetakeId, setConfirmRetakeId] = useState('');
  const [retakeNoteById, setRetakeNoteById] = useState({});
  const [notesById, setNotesById] = useState({});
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

  const getAttemptRemaining = useCallback(
    (attempt) => {
      const linkedQuiz = sharedQuizzes.find((q) => q.id === attempt?.quiz_id) || null;
      return getRemainingAttemptMs(attempt, nowMs, linkedQuiz);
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
      const customNote = (notesById[attempt.id] || '').trim();
      await warnAndContinueAttempt(attempt.id, {
        warningMessage:
          customNote ||
          `Final Warning from Super Admin: Resume "${attempt.quiz_title || 'Quiz'}" with your remaining time. Any further violation will permanently lock this attempt.`,
        note: customNote,
      });
      onToast?.(`Warning sent — ${attempt.user_name || attempt.user_email} can now continue from remaining time.`);
      await onReload?.();
    } catch (err) {
      onError?.(err?.message || 'Could not resume attempt.');
    } finally {
      setResumingAttemptId('');
    }
  };

  const handleAdminSubmit = async (attempt) => {
    setSubmittingAttemptId(attempt.id);
    try {
      const customNote = (notesById[attempt.id] || '').trim();
      await adminSubmitAttempt(attempt.id, customNote);
      onToast?.(`Quiz submitted for ${attempt.user_name || attempt.user_email}.`);
      await onReload?.();
    } catch (err) {
      onError?.(err?.message || 'Could not submit attempt.');
    } finally {
      setSubmittingAttemptId('');
    }
  };

  const handleAllowRetake = async (attempt) => {
    setRetakingAttemptId(attempt.id);
    try {
      const note = (retakeNoteById[attempt.id] || '').trim();
      await adminAllowRetake(attempt.id, note);
      setConfirmRetakeId('');
      onToast?.(`Retake allowed for ${attempt.user_name || attempt.user_email}.`);
      await onReload?.();
    } catch (err) {
      onError?.(err?.message || 'Could not allow retake.');
    } finally {
      setRetakingAttemptId('');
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
            const remainingMs = isCheating ? getAttemptRemaining(a) : null;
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
                    {a.retake_allowed && <span className="badge badge-blue">Retake allowed</span>}
                    {Number(a.retake_count || 0) > 0 && (
                      <span className="badge badge-neutral">Retake x {a.retake_count}</span>
                    )}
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
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      {remainingMs !== null && (
                        <span className={`badge mono ${remainingMs > 0 ? 'badge-medium' : 'badge-neutral'}`}>
                          <Clock size={12} />
                          <span>
                            {remainingMs > 0
                              ? `Background Time Left: ${formatRemainingClock(remainingMs)}`
                              : 'Background Time Expired'}
                          </span>
                        </span>
                      )}
                      {Number(a.warning_count || 0) > 0 && (
                        <span className="badge badge-neutral">Warnings: {a.warning_count}</span>
                      )}
                    </div>
                    {canWarnResume && (
                      <input
                        type="text"
                        className="text-input"
                        placeholder="Optional note for student..."
                        value={notesById[a.id] || ''}
                        onChange={(e) => setNotesById((prev) => ({ ...prev, [a.id]: e.target.value }))}
                        aria-label={`Note for ${a.user_email}`}
                      />
                    )}
                  </div>
                )}

                {!isCheating && (Number(a.warning_count || 0) > 0 || a.resolution || a.admin_note) && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {Number(a.warning_count || 0) > 0 && <span className="badge badge-neutral">Warnings: {a.warning_count}</span>}
                    {a.resolution && <span className="badge badge-blue">{a.resolution}</span>}
                    {a.admin_note && <span>Note: {a.admin_note}</span>}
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
                  {isCheating && canWarnResume && (
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      disabled={submittingAttemptId === a.id}
                      onClick={() => handleAdminSubmit(a)}
                      title="Finalize and submit attempt with saved answers"
                    >
                      <Send size={14} />
                      <span>
                        {submittingAttemptId === a.id ? 'Submitting...' : 'Submit for student'}
                      </span>
                    </button>
                  )}
                  {(isCompleted || isCheating) && canWarnResume && !a.retake_allowed && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={retakingAttemptId === a.id}
                      onClick={() => setConfirmRetakeId((prev) => (prev === a.id ? '' : a.id))}
                      title="Allow this student to retake the quiz once (overwrites old attempt when started)"
                    >
                      <RotateCcw size={14} />
                      <span>Allow Retake</span>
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

                {confirmRetakeId === a.id && (
                  <div className="card-subtle section-stack" style={{ marginTop: '6px' }}>
                    <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>
                      Allow {a.user_name || a.user_email} to retake? Starting the retake will overwrite this attempt.
                    </div>
                    <input
                      type="text"
                      className="text-input"
                      placeholder="Optional note for retake..."
                      value={retakeNoteById[a.id] || ''}
                      onChange={(e) => setRetakeNoteById((prev) => ({ ...prev, [a.id]: e.target.value }))}
                      aria-label={`Retake note for ${a.user_email}`}
                    />
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={retakingAttemptId === a.id}
                        onClick={() => handleAllowRetake(a)}
                      >
                        <Check size={14} />
                        <span>{retakingAttemptId === a.id ? 'Allowing...' : 'Confirm Retake'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setConfirmRetakeId('')}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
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
              {(() => {
                const linkedQuiz = sharedQuizzes.find((q) => q.id === selectedAttempt.quiz_id);
                if (!linkedQuiz) return null;
                return (
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={async () => {
                        const url = buildSharedQuizUrl(linkedQuiz.id);
                        try {
                          await navigator.clipboard.writeText(url);
                          onToast?.('Quiz link copied!');
                        } catch {
                          onToast?.(`Quiz link: ${url}`);
                        }
                      }}
                    >
                      <Copy size={14} />
                      <span>Copy Link</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={async () => {
                        try {
                          await toggleSharedQuizActive(linkedQuiz.id, !linkedQuiz.is_active);
                          onToast?.(!linkedQuiz.is_active ? 'Quiz reopened.' : 'Quiz closed.');
                          await onReload?.();
                        } catch (err) {
                          onError?.(err?.message || 'Failed to update quiz status.');
                        }
                      }}
                    >
                      <span>{linkedQuiz.is_active ? 'Close' : 'Reopen'}</span>
                    </button>
                  </>
                );
              })()}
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
            const accessMode = qz.access_mode || (qz.assigned_emails?.length ? 'specific' : 'everyone');
            const schedStatus = getQuizScheduleStatus(qz);
            const schedBadgeClass =
              schedStatus === 'live'
                ? 'badge-easy'
                : schedStatus === 'not_started'
                  ? 'badge-medium'
                  : schedStatus === 'ended' || schedStatus === 'closed'
                    ? 'badge-hard'
                    : 'badge-neutral';
            const schedLabel =
              schedStatus === 'live'
                ? 'Live'
                : schedStatus === 'not_started'
                  ? 'Not Started'
                  : schedStatus === 'ended'
                    ? 'Ended'
                    : schedStatus === 'closed'
                      ? 'Closed'
                      : 'No Schedule';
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
                        <Users size={12} />
                        <span>
                          {accessMode === 'specific'
                            ? `${qz.assigned_emails?.length || 0} student${qz.assigned_emails?.length === 1 ? '' : 's'}`
                            : 'Everyone'}
                        </span>
                      </span>
                      <span className={`badge ${schedBadgeClass}`}>
                        <CalendarClock size={12} />
                        <span>{schedLabel}</span>
                      </span>
                      <span className="badge badge-neutral">
                        <Clock size={12} />
                        <span>{qz.time_limit_minutes ? `${qz.time_limit_minutes} min` : 'Full Time'}</span>
                      </span>
                      {qz.strict_proctoring && <span className="badge badge-hard">Anti-Cheat ON</span>}
                    </div>
                    {qz.schedule_mode === 'window' && qz.starts_at && qz.ends_at && (
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '3px' }}>
                        Window: {formatLocalDateTime(qz.starts_at)} – {formatLocalDateTime(qz.ends_at)}
                      </div>
                    )}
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

function downloadTextFile(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function buildLiveQuizReportText(quiz, quizAttempts = [], notStartedEmails = [], nowMs = Date.now()) {
  const lines = [
    '============================================================',
    'REPODIGGER - LIVE QUIZ REPORT',
    '============================================================',
    `Quiz Title     : ${quiz?.title || 'Quiz'}`,
    `Repository     : ${quiz?.repo_full_name || 'N/A'}`,
    `Generated At   : ${new Date(nowMs).toLocaleString()}`,
    `Total Attempts : ${quizAttempts.length}`,
    `Not Started    : ${notStartedEmails.length}`,
    '',
  ];
  for (const a of quizAttempts) {
    const answeredCount = a?.answers ? Object.keys(a.answers).length : 0;
    const totalQs = a?.total_questions ?? (Array.isArray(quiz?.questions) ? quiz.questions.length : 0);
    const remMs = getRemainingAttemptMs(a, nowMs, quiz);
    lines.push(
      `- ${a.user_name || a.user_email} (${a.user_email}) | ${a.status} | Answered ${answeredCount}/${totalQs}` +
        (a.status === 'completed' ? ` | Score ${a.score}/${totalQs}` : '') +
        (remMs !== null && a.status !== 'completed' ? ` | Left ${formatRemainingClock(remMs)}` : '') +
        (a.violation_reason ? ` | Violation: ${a.violation_reason}` : '')
    );
  }
  for (const email of notStartedEmails) {
    lines.push(`- ${email} | Not started`);
  }
  return lines.join('\n');
}

export function formatQuizDisplayTitle(item) {
  const rawTitle = (item?.quiz_title || item?.title || '').trim();
  const repo = (item?.repo_full_name || '').trim();
  const looksLikeId =
    /^(qz_)?[0-9a-f]{8}-[0-9a-f]{4}-/i.test(rawTitle) || /^qz_[a-z0-9]+$/i.test(rawTitle);
  if (rawTitle && !looksLikeId) return rawTitle;
  return repo ? `${repo} - Quiz` : 'Repository - Quiz';
}

export function formatAttemptStatusLabel(attempt) {
  if (!attempt) return 'Not Started';
  if (attempt.status === 'terminated_cheating') return 'Terminated (Cheating)';
  if (attempt.status === 'completed') return attempt.timed_out ? 'Timed Out' : 'Completed';
  return 'In Progress';
}

export function formatResolutionLabel(attempt) {
  if (!attempt) return '—';
  if (attempt.retake_allowed) return 'Retake Allowed';
  if (attempt.resolution === 'submitted_by_admin') return 'Submitted by Instructor';
  if (attempt.resolution === 'warned_continued') return 'Warned & Continued';
  return attempt.resolution || '—';
}

export function LiveQuizzesTab({
  sharedQuizzes = [],
  attempts = [],
  onReload,
  onError,
  onToast,
  canWarnResume = true,
  focusedAttemptId = '',
  dismissedIds = [],
  onDismissNotification,
}) {
  const [expandedQuizId, setExpandedQuizId] = useState('');
  const [showClosedQuizzes, setShowClosedQuizzes] = useState(false);
  const [copiedQuizId, setCopiedQuizId] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyId, setBusyId] = useState('');
  const [notesById, setNotesById] = useState({});
  const [confirmSubmitId, setConfirmSubmitId] = useState('');

  const liveQuizzes = useMemo(() => {
    return sharedQuizzes.filter((q) => {
      if (!q?.is_active) return false;
      const sched = getQuizScheduleStatus(q, nowMs);
      if (sched.state !== 'ended') return true;
      return attempts.some((a) => a.quiz_id === q.id && a.status === 'in_progress');
    });
  }, [sharedQuizzes, attempts, nowMs]);

  const liveQuizIds = useMemo(() => new Set(liveQuizzes.map((q) => q.id)), [liveQuizzes]);
  const closedQuizzes = useMemo(
    () => sharedQuizzes.filter((q) => !liveQuizIds.has(q.id)),
    [sharedQuizzes, liveQuizIds]
  );

  const handleCopyLink = async (quizId) => {
    const url = buildSharedQuizUrl(quizId);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedQuizId(quizId);
      setTimeout(() => setCopiedQuizId(''), 2000);
      onToast?.('Quiz link copied!');
    } catch {
      onToast?.(`Quiz link: ${url}`);
    }
  };

  const handleToggleOpenClose = async (qz) => {
    try {
      await toggleSharedQuizActive(qz.id, !qz.is_active);
      onToast?.(!qz.is_active ? 'Quiz reopened.' : 'Quiz closed.');
      await onReload?.();
    } catch (err) {
      onError?.(err?.message || 'Failed to update quiz status.');
    }
  };

  const handleDeleteQuizItem = async (quizId) => {
    try {
      await deleteSharedQuiz(quizId);
      onToast?.('Quiz deleted.');
      await onReload?.();
    } catch (err) {
      onError?.(err?.message || 'Failed to delete quiz.');
    }
  };
  const flaggedAttempts = useMemo(
    () =>
      attempts.filter(
        (a) =>
          a.status === 'terminated_cheating' &&
          !dismissedIds.includes(a.id) &&
          (liveQuizIds.size === 0 || liveQuizIds.has(a.quiz_id))
      ),
    [attempts, dismissedIds, liveQuizIds]
  );

  useEffect(() => {
    if (focusedAttemptId) {
      const target = attempts.find((a) => a.id === focusedAttemptId);
      if (target?.quiz_id) setExpandedQuizId(target.quiz_id);
    }
  }, [focusedAttemptId, attempts]);

  useEffect(() => {
    if (liveQuizzes.length === 0 && flaggedAttempts.length === 0) return undefined;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [liveQuizzes.length, flaggedAttempts.length]);

  const handleAction = async (fn, attemptId, successMsg) => {
    setBusyId(attemptId);
    try {
      await fn();
      setConfirmSubmitId('');
      onToast?.(successMsg);
      await onReload?.();
    } catch (err) {
      onError?.(err?.message || 'Action failed.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="section-stack">
      {flaggedAttempts.length > 0 && (
        <section
          className="card section-stack"
          style={{ borderColor: 'var(--danger-border)', background: 'var(--danger-bg)' }}
          role="region"
          aria-label="Flagged for Cheating"
        >
          <div className="row-between">
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--danger-text)', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <ShieldAlert size={18} />
              <span>Flagged for Cheating ({flaggedAttempts.length})</span>
            </h3>
          </div>
          <div className="admin-list">
            {flaggedAttempts.map((a) => {
              const qz = sharedQuizzes.find((q) => q.id === a.quiz_id) || null;
              const remMs = getRemainingAttemptMs(a, nowMs, qz);
              const canWarn = canWarnResume && (remMs === null || remMs > 0);
              return (
                <div
                  key={`flag-${a.id}`}
                  className="review-item section-stack"
                  style={{
                    gap: '8px',
                    borderColor: focusedAttemptId === a.id ? 'var(--primary-500)' : 'var(--danger-border)',
                  }}
                >
                  <div className="row-between">
                    <div>
                      <div style={{ fontWeight: 700 }}>
                        {a.user_name || a.user_email}{' '}
                        <span className="mono" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                          ({a.user_email})
                        </span>
                      </div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                        Quiz: <strong>{formatQuizDisplayTitle(qz || a)}</strong> · Flagged{' '}
                        {formatDateTime(a.violated_at || a.started_at)}
                      </div>
                      <div style={{ fontSize: '0.84rem', color: 'var(--danger-text)', fontWeight: 600, marginTop: '2px' }}>
                        Violation: {a.violation_reason || 'Suspicious activity detected'}
                      </div>
                    </div>
                    <span className={`badge mono ${remMs !== null && remMs > 0 ? 'badge-medium' : 'badge-neutral'}`}>
                      <Clock size={12} />
                      <span>
                        {remMs === null
                          ? 'No time limit'
                          : remMs > 0
                            ? `Time left in background: ${formatRemainingClock(remMs)}`
                            : 'Background time expired'}
                      </span>
                    </span>
                  </div>
                  {canWarnResume && (
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <input
                        type="text"
                        className="text-input"
                        style={{ maxWidth: '220px' }}
                        placeholder="Optional note for student..."
                        value={notesById[a.id] || ''}
                        onChange={(e) => setNotesById((p) => ({ ...p, [a.id]: e.target.value }))}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={!canWarn || busyId === a.id}
                        onClick={() =>
                          handleAction(
                            () => warnAndContinueAttempt(a.id, { note: (notesById[a.id] || '').trim() }),
                            a.id,
                            `Warning sent to ${a.user_email}.`
                          )
                        }
                      >
                        Warn &amp; Continue
                      </button>
                      {confirmSubmitId === a.id ? (
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          disabled={busyId === a.id}
                          onClick={() =>
                            handleAction(
                              () => adminSubmitAttempt(a.id, (notesById[a.id] || '').trim()),
                              a.id,
                              `Submitted quiz for ${a.user_email}.`
                            )
                          }
                        >
                          Confirm Submit
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          onClick={() => setConfirmSubmitId(a.id)}
                        >
                          Submit for Student
                        </button>
                      )}
                      {!a.retake_allowed && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={busyId === a.id}
                          onClick={() =>
                            handleAction(
                              () => adminAllowRetake(a.id, (notesById[a.id] || '').trim()),
                              a.id,
                              `Retake allowed for ${a.user_email}.`
                            )
                          }
                        >
                          Allow Retake
                        </button>
                      )}
                      {onDismissNotification && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onDismissNotification(a.id)}
                        >
                          Dismiss Alert
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="card section-stack">
        <div className="row-between">
          <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>
            Running Quizzes ({liveQuizzes.length})
          </h3>
        </div>

        {liveQuizzes.length === 0 ? (
          <p className="field-hint">No active running quizzes right now.</p>
        ) : (
          <div className="admin-list">
            {liveQuizzes.map((qz) => {
              const qAttempts = attempts.filter((a) => a.quiz_id === qz.id);
              const attemptedEmails = new Set(
                qAttempts.map((a) => (a.user_email || '').toLowerCase()).filter(Boolean)
              );
              const notStartedEmails =
                qz.access_mode === 'specific' && Array.isArray(qz.assigned_emails)
                  ? qz.assigned_emails.filter((e) => !attemptedEmails.has((e || '').toLowerCase()))
                  : [];
              const inProgressCount = qAttempts.filter((a) => a.status === 'in_progress').length;
              const completedCount = qAttempts.filter((a) => a.status === 'completed').length;
              const terminatedCount = qAttempts.filter((a) => a.status === 'terminated_cheating').length;
              const isExpanded = expandedQuizId === qz.id;
              const totalQs = Array.isArray(qz.questions) ? qz.questions.length : 0;
              const sched = getQuizScheduleStatus(qz, nowMs);

              return (
                <article
                  key={qz.id}
                  className="review-item section-stack"
                  style={{
                    gap: '10px',
                    borderColor: terminatedCount > 0 ? 'var(--danger-border)' : undefined,
                  }}
                >
                  <div className="row-between">
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.96rem', display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                        <span>{formatQuizDisplayTitle(qz)}</span>
                        <span className="badge badge-neutral">
                          {qz.access_mode === 'specific'
                            ? `${qz.assigned_emails?.length || 0} students`
                            : 'Everyone'}
                        </span>
                        <span className="badge badge-blue">
                          {sched.state === 'not_started'
                            ? 'Not Started'
                            : qz.schedule_mode === 'window' && qz.starts_at && qz.ends_at
                              ? `${formatLocalDateTime(qz.starts_at)} – ${formatLocalDateTime(qz.ends_at)}`
                              : 'No schedule'}
                        </span>
                        <span className="badge badge-neutral">
                          {qz.time_limit_minutes ? `${qz.time_limit_minutes} min` : 'Full Time'}
                        </span>
                      </div>
                      <div className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                        {qz.repo_full_name}
                      </div>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
                        <span className="badge badge-neutral">Not Started: {notStartedEmails.length}</span>
                        <span className="badge badge-blue">In Progress: {inProgressCount}</span>
                        <span className="badge badge-easy">Completed: {completedCount}</span>
                        <span className={`badge ${terminatedCount > 0 ? 'badge-hard' : 'badge-neutral'}`}>
                          Flagged (Cheating): {terminatedCount}
                        </span>
                      </div>
                    </div>

                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleCopyLink(qz.id)}
                    >
                      {copiedQuizId === qz.id ? <Check size={14} /> : <Copy size={14} />}
                      <span>{copiedQuizId === qz.id ? 'Copied!' : 'Copy Link'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleToggleOpenClose(qz)}
                    >
                      <span>{qz.is_active ? 'Close' : 'Reopen'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        const slug = (qz.title || 'quiz').replace(/[^a-zA-Z0-9_-]+/g, '-');
                        downloadTextFile(
                          `${slug}-live-report.txt`,
                          buildLiveQuizReportText(qz, qAttempts, notStartedEmails, nowMs)
                        );
                      }}
                    >
                      <Download size={14} />
                      <span>Live Report (.txt)</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => setExpandedQuizId((prev) => (prev === qz.id ? '' : qz.id))}
                    >
                      <Eye size={14} />
                      <span>{isExpanded ? 'Hide Students' : 'View Live Table'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      onClick={() => handleDeleteQuizItem(qz.id)}
                      title="Delete quiz"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div style={{ overflowX: 'auto' }}>
                    <table className="admin-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                      <thead>
                        <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-subtle)' }}>
                          <th style={{ padding: '6px' }}>Name</th>
                          <th style={{ padding: '6px' }}>Email</th>
                          <th style={{ padding: '6px' }}>Status</th>
                          <th style={{ padding: '6px' }}>Answered</th>
                          <th style={{ padding: '6px' }}>Time Left</th>
                          <th style={{ padding: '6px' }}>Score</th>
                          <th style={{ padding: '6px' }}>Violation / Warn</th>
                          <th style={{ padding: '6px' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {qAttempts.map((a) => {
                          const answeredCount = a?.answers ? Object.keys(a.answers).length : 0;
                          const qTotal = a.total_questions || totalQs;
                          const remMs = getRemainingAttemptMs(a, nowMs, qz);
                          const isCheating = a.status === 'terminated_cheating';
                          const isCompleted = a.status === 'completed';
                          const canWarn = isCheating && canWarnResume && (remMs === null || remMs > 0);
                          const isDismissed = dismissedIds.includes(a.id);

                          return (
                            <tr key={a.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                              <td style={{ padding: '6px', fontWeight: 600 }}>{a.user_name || '—'}</td>
                              <td className="mono" style={{ padding: '6px' }}>{a.user_email}</td>
                              <td style={{ padding: '6px' }}>
                                <span
                                  className={`badge ${
                                    isCheating ? 'badge-hard' : isCompleted ? 'badge-easy' : 'badge-medium'
                                  }`}
                                >
                                  {isCheating ? 'Terminated' : isCompleted ? 'Completed' : 'In Progress'}
                                </span>
                              </td>
                              <td className="mono" style={{ padding: '6px' }}>{answeredCount} / {qTotal}</td>
                              <td className="mono" style={{ padding: '6px' }}>
                                {isCompleted
                                  ? 'Done'
                                  : remMs === null
                                    ? 'No limit'
                                    : remMs > 0
                                      ? formatRemainingClock(remMs)
                                      : 'Expired'}
                              </td>
                              <td className="mono" style={{ padding: '6px' }}>
                                {isCompleted ? `${a.score} / ${qTotal}` : '—'}
                              </td>
                              <td style={{ padding: '6px' }}>
                                {a.violation_reason ? `${a.violation_reason} ` : ''}
                                {Number(a.warning_count || 0) > 0 ? `(Warn: ${a.warning_count})` : ''}
                              </td>
                              <td style={{ padding: '6px' }}>
                                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center' }}>
                                  {isCheating && canWarnResume && (
                                    <input
                                      type="text"
                                      className="text-input"
                                      style={{ maxWidth: '130px', padding: '4px 6px', fontSize: '0.76rem' }}
                                      placeholder="Note..."
                                      value={notesById[a.id] || ''}
                                      onChange={(e) => setNotesById((p) => ({ ...p, [a.id]: e.target.value }))}
                                    />
                                  )}
                                  {isCheating && canWarnResume && (
                                    <button
                                      type="button"
                                      className="btn btn-primary btn-sm"
                                      disabled={!canWarn || busyId === a.id}
                                      title={!canWarn ? 'Background time expired' : 'Warn & Continue'}
                                      onClick={() =>
                                        handleAction(
                                          () =>
                                            warnAndContinueAttempt(a.id, {
                                              note: (notesById[a.id] || '').trim(),
                                            }),
                                          a.id,
                                          `Warning sent to ${a.user_email}.`
                                        )
                                      }
                                    >
                                      Warn &amp; Continue
                                    </button>
                                  )}
                                  {isCheating && canWarnResume && (
                                    confirmSubmitId === a.id ? (
                                      <button
                                        type="button"
                                        className="btn btn-danger-outline btn-sm"
                                        disabled={busyId === a.id}
                                        onClick={() =>
                                          handleAction(
                                            () => adminSubmitAttempt(a.id, (notesById[a.id] || '').trim()),
                                            a.id,
                                            `Submitted quiz for ${a.user_email}.`
                                          )
                                        }
                                      >
                                        Confirm Submit
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        className="btn btn-danger-outline btn-sm"
                                        onClick={() => setConfirmSubmitId(a.id)}
                                      >
                                        Submit for Student
                                      </button>
                                    )
                                  )}
                                  {(isCompleted || isCheating) && canWarnResume && !a.retake_allowed && (
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      disabled={busyId === a.id}
                                      onClick={() =>
                                        handleAction(
                                          () => adminAllowRetake(a.id, (notesById[a.id] || '').trim()),
                                          a.id,
                                          `Retake allowed for ${a.user_email}.`
                                        )
                                      }
                                    >
                                      Allow Retake
                                    </button>
                                  )}
                                  {isCheating && !isDismissed && onDismissNotification && (
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-sm"
                                      onClick={() => onDismissNotification(a.id)}
                                    >
                                      Mark Resolved
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => {
                                      const qs =
                                        Array.isArray(a.questions_snapshot) && a.questions_snapshot.length > 0
                                          ? a.questions_snapshot
                                          : qz.questions || [];
                                      const slug = (a.user_email || 'student').replace(/[^a-zA-Z0-9_-]+/g, '-');
                                      downloadTextFile(`${slug}-attempt.txt`, buildAttemptReportText(a, qs));
                                    }}
                                  >
                                    <Download size={12} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        {notStartedEmails.map((email) => (
                          <tr key={`ns-${email}`} style={{ borderBottom: '1px solid var(--border-subtle)', opacity: 0.8 }}>
                            <td style={{ padding: '6px' }}>—</td>
                            <td className="mono" style={{ padding: '6px' }}>{email}</td>
                            <td style={{ padding: '6px' }}>
                              <span className="badge badge-neutral">Not Started</span>
                            </td>
                            <td className="mono" style={{ padding: '6px' }}>0 / {totalQs}</td>
                            <td style={{ padding: '6px' }}>—</td>
                            <td style={{ padding: '6px' }}>—</td>
                            <td style={{ padding: '6px' }}>—</td>
                            <td style={{ padding: '6px' }}>—</td>
                          </tr>
                        ))}
                        {qAttempts.length === 0 && notStartedEmails.length === 0 && (
                          <tr>
                            <td colSpan={8} style={{ padding: '10px', color: 'var(--text-muted)' }}>
                              No students have started this quiz yet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      </div>

      {closedQuizzes.length > 0 && (
        <div className="card section-stack">
          <div className="row-between">
            <h3 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 700 }}>
              Closed Quizzes ({closedQuizzes.length})
            </h3>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowClosedQuizzes((prev) => !prev)}
            >
              <span>{showClosedQuizzes ? 'Hide' : 'Show'}</span>
            </button>
          </div>
          {showClosedQuizzes && (
            <div className="admin-list">
              {closedQuizzes.map((qz) => (
                <div key={`closed-${qz.id}`} className="review-item row-between">
                  <div>
                    <div style={{ fontWeight: 700 }}>{formatQuizDisplayTitle(qz)}</div>
                    <div className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      {qz.repo_full_name} · {qz.is_active ? 'Ended' : 'Closed'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleCopyLink(qz.id)}
                    >
                      {copiedQuizId === qz.id ? <Check size={14} /> : <Copy size={14} />}
                      <span>{copiedQuizId === qz.id ? 'Copied!' : 'Copy Link'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleToggleOpenClose(qz)}
                    >
                      <span>{qz.is_active ? 'Close' : 'Reopen'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      onClick={() => handleDeleteQuizItem(qz.id)}
                      title="Delete quiz"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function QuizHistoryTab({
  sharedQuizzes = [],
  attempts = [],
  onReload,
  onError,
  onToast,
  canWarnResume = true,
  initialAttemptId = '',
  dismissedIds = [],
  onDismissNotification,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [quizFilter, setQuizFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'completed' | 'terminated_cheating' | 'timed_out' | 'in_progress'
  const [cheatingOnly, setCheatingOnly] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState('date_desc');
  const [visibleLimit, setVisibleLimit] = useState(25);
  const [selectedAttemptId, setSelectedAttemptId] = useState(initialAttemptId || '');
  const [actionNote, setActionNote] = useState('');
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialAttemptId) {
      setSelectedAttemptId(initialAttemptId);
      setConfirmSubmit(false);
    }
  }, [initialAttemptId]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = attempts.filter((a) => {
      if (quizFilter !== 'all' && a.quiz_id !== quizFilter) return false;
      if (cheatingOnly && a.status !== 'terminated_cheating') return false;
      if (statusFilter === 'timed_out') {
        if (!a.timed_out) return false;
      } else if (statusFilter !== 'all' && a.status !== statusFilter) {
        return false;
      }
      if (dateFrom) {
        const startMs = new Date(`${dateFrom}T00:00:00`).getTime();
        if (new Date(a.started_at || 0).getTime() < startMs) return false;
      }
      if (dateTo) {
        const endMs = new Date(`${dateTo}T23:59:59`).getTime();
        if (new Date(a.started_at || 0).getTime() > endMs) return false;
      }
      if (q) {
        const hay = `${a.user_name || ''} ${a.user_email || ''} ${a.quiz_title || ''} ${a.repo_full_name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'date_asc') return new Date(a.started_at || 0) - new Date(b.started_at || 0);
      if (sortBy === 'score_desc') return (b.score ?? 0) - (a.score ?? 0);
      if (sortBy === 'score_asc') return (a.score ?? 0) - (b.score ?? 0);
      return new Date(b.started_at || 0) - new Date(a.started_at || 0);
    });
  }, [attempts, searchQuery, quizFilter, statusFilter, cheatingOnly, dateFrom, dateTo, sortBy]);

  const selectedAttempt = useMemo(
    () => attempts.find((a) => a.id === selectedAttemptId) || null,
    [attempts, selectedAttemptId]
  );

  const resolveQuestions = (attempt) => {
    if (Array.isArray(attempt?.questions_snapshot) && attempt.questions_snapshot.length > 0) {
      return attempt.questions_snapshot;
    }
    const qz = sharedQuizzes.find((item) => item.id === attempt?.quiz_id);
    return Array.isArray(qz?.questions) ? qz.questions : [];
  };

  const handleExportCsv = () => {
    const headers = [
      'Student',
      'Email',
      'Quiz',
      'Repo',
      'Status',
      'Score',
      'Total',
      'Started',
      'Finished',
      'Violation',
      'Warnings',
      'Retakes',
      'Resolution',
    ];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filtered.map((a) =>
      [
        a.user_name || '',
        a.user_email || '',
        a.quiz_title || '',
        a.repo_full_name || '',
        a.status || '',
        a.score ?? 0,
        a.total_questions ?? 0,
        a.started_at || '',
        a.completed_at || '',
        a.violation_reason || '',
        a.warning_count ?? 0,
        a.retake_count ?? 0,
        a.resolution || '',
      ]
        .map(esc)
        .join(',')
    );
    downloadTextFile('quiz-history.csv', [headers.join(','), ...rows].join('\n'), 'text/csv;charset=utf-8');
  };

  const handleExportAllTxt = () => {
    const content = filtered.map((a) => buildAttemptReportText(a, resolveQuestions(a))).join('\n\n');
    downloadTextFile('quiz-history.txt', content || 'No matching attempts.');
  };

  const runAttemptAction = async (fn, msg) => {
    setBusy(true);
    try {
      await fn();
      setConfirmSubmit(false);
      onToast?.(msg);
      await onReload?.();
    } catch (err) {
      onError?.(err?.message || 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const visibleRows = filtered.slice(0, visibleLimit);

  return (
    <div className="card section-stack">
      <div className="row-between">
        <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>
          Quiz History ({filtered.length})
        </h3>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportAllTxt}>
            <Download size={14} />
            <span>Export Filtered List (.txt)</span>
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportCsv}>
            <Download size={14} />
            <span>Export Filtered List (CSV)</span>
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gap: '8px', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        <div style={{ position: 'relative' }}>
          <input
            type="text"
            className="text-input"
            placeholder="Search student, email, quiz..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search history"
          />
        </div>
        <select
          className="select-input"
          value={quizFilter}
          onChange={(e) => setQuizFilter(e.target.value)}
          aria-label="Filter by quiz"
        >
          <option value="all">All Quizzes</option>
          {sharedQuizzes.map((qz) => (
            <option key={qz.id} value={qz.id}>
              {qz.title}
            </option>
          ))}
        </select>
        <select
          className="select-input"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
        >
          <option value="all">All Statuses</option>
          <option value="completed">Completed</option>
          <option value="terminated_cheating">Terminated (Cheating)</option>
          <option value="timed_out">Timed Out</option>
          <option value="in_progress">In Progress</option>
        </select>
        <select
          className="select-input"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          aria-label="Sort history"
        >
          <option value="date_desc">Newest First</option>
          <option value="date_asc">Oldest First</option>
          <option value="score_desc">Highest Score</option>
          <option value="score_asc">Lowest Score</option>
        </select>
        <input
          type="date"
          className="text-input"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          aria-label="From date"
        />
        <input
          type="date"
          className="text-input"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          aria-label="To date"
        />
      </div>

      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.84rem', cursor: 'pointer' }}>
        <input
          type="checkbox"
          checked={cheatingOnly}
          onChange={(e) => setCheatingOnly(e.target.checked)}
        />
        <span>Cheating only</span>
      </label>

      {filtered.length === 0 ? (
        <p className="field-hint">No matching attempts found in history.</p>
      ) : (
        <>
          <div style={{ overflowX: 'auto' }}>
            <table className="admin-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-subtle)' }}>
                  <th style={{ padding: '6px' }}>Student</th>
                  <th style={{ padding: '6px' }}>Email</th>
                  <th style={{ padding: '6px' }}>Quiz</th>
                  <th style={{ padding: '6px' }}>Repository</th>
                  <th style={{ padding: '6px' }}>Status</th>
                  <th style={{ padding: '6px' }}>Score</th>
                  <th style={{ padding: '6px' }}>Started</th>
                  <th style={{ padding: '6px' }}>Finished</th>
                  <th style={{ padding: '6px' }}>Violation</th>
                  <th style={{ padding: '6px' }}>Warnings</th>
                  <th style={{ padding: '6px' }}>Retakes</th>
                  <th style={{ padding: '6px' }}>Resolution</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((a) => {
                  const isCheating = a.status === 'terminated_cheating';
                  const isCompleted = a.status === 'completed';
                  return (
                    <tr
                      key={a.id}
                      onClick={() => {
                        setSelectedAttemptId(a.id);
                        setConfirmSubmit(false);
                      }}
                      style={{
                        borderBottom: '1px solid var(--border-subtle)',
                        cursor: 'pointer',
                        background: selectedAttemptId === a.id ? 'var(--bg-subtle, rgba(59,130,246,0.08))' : undefined,
                      }}
                    >
                      <td style={{ padding: '6px', fontWeight: 600 }}>{a.user_name || '—'}</td>
                      <td className="mono" style={{ padding: '6px' }}>{a.user_email}</td>
                      <td style={{ padding: '6px' }}>{formatQuizDisplayTitle(a)}</td>
                      <td className="mono" style={{ padding: '6px' }}>{a.repo_full_name || '—'}</td>
                      <td style={{ padding: '6px' }}>
                        <span className={`badge ${isCheating ? 'badge-hard' : isCompleted ? 'badge-easy' : 'badge-medium'}`}>
                          {formatAttemptStatusLabel(a)}
                        </span>
                      </td>
                      <td className="mono" style={{ padding: '6px' }}>{a.score ?? 0} / {a.total_questions ?? 0}</td>
                      <td style={{ padding: '6px' }}>{formatDateTime(a.started_at)}</td>
                      <td style={{ padding: '6px' }}>{formatDateTime(a.completed_at)}</td>
                      <td style={{ padding: '6px' }}>{a.violation_reason || '—'}</td>
                      <td className="mono" style={{ padding: '6px' }}>{a.warning_count ?? 0}</td>
                      <td className="mono" style={{ padding: '6px' }}>{a.retake_count ?? 0}</td>
                      <td style={{ padding: '6px' }}>{formatResolutionLabel(a)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {filtered.length > visibleLimit && (
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setVisibleLimit((n) => n + 25)}
              >
                Load more ({filtered.length - visibleLimit} remaining)
              </button>
            </div>
          )}
        </>
      )}

      {selectedAttempt && (
        <div
          className="card-subtle section-stack"
          style={{ border: '1.5px solid var(--primary-500)', marginTop: '8px' }}
          role="region"
          aria-label="History Attempt Detail"
        >
          <div className="row-between">
            <div>
              <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>
                {selectedAttempt.user_name || selectedAttempt.user_email} — {selectedAttempt.quiz_title || 'Quiz'}
              </h4>
              <div className="mono" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {selectedAttempt.user_email} · Score {selectedAttempt.score ?? 0} / {selectedAttempt.total_questions ?? 0}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {(() => {
                const linkedQuiz = sharedQuizzes.find((q) => q.id === selectedAttempt.quiz_id);
                if (!linkedQuiz) return null;
                return (
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={async () => {
                        const url = buildSharedQuizUrl(linkedQuiz.id);
                        try {
                          await navigator.clipboard.writeText(url);
                          onToast?.('Quiz link copied!');
                        } catch {
                          onToast?.(`Quiz link: ${url}`);
                        }
                      }}
                    >
                      <Copy size={14} />
                      <span>Copy Link</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={async () => {
                        try {
                          await toggleSharedQuizActive(linkedQuiz.id, !linkedQuiz.is_active);
                          onToast?.(!linkedQuiz.is_active ? 'Quiz reopened.' : 'Quiz closed.');
                          await onReload?.();
                        } catch (err) {
                          onError?.(err?.message || 'Failed to update quiz status.');
                        }
                      }}
                    >
                      <span>{linkedQuiz.is_active ? 'Close' : 'Reopen'}</span>
                    </button>
                  </>
                );
              })()}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  const slug = (selectedAttempt.user_email || 'student').replace(/[^a-zA-Z0-9_-]+/g, '-');
                  downloadTextFile(
                    `${slug}-attempt-report.txt`,
                    buildAttemptReportText(selectedAttempt, resolveQuestions(selectedAttempt))
                  );
                }}
              >
                <Download size={14} />
                <span>Download Report (.txt)</span>
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelectedAttemptId('')}>
                <X size={15} />
              </button>
            </div>
          </div>

          {canWarnResume && (selectedAttempt.status === 'terminated_cheating' || selectedAttempt.status === 'completed') && (
            <div className="section-stack" style={{ gap: '8px' }}>
              <input
                type="text"
                className="text-input"
                placeholder="Optional note for student..."
                value={actionNote}
                onChange={(e) => setActionNote(e.target.value)}
              />
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {selectedAttempt.status === 'terminated_cheating' && (() => {
                  const qz = sharedQuizzes.find((q) => q.id === selectedAttempt.quiz_id) || null;
                  const remMs = getRemainingAttemptMs(selectedAttempt, Date.now(), qz);
                  const canWarn = remMs === null || remMs > 0;
                  return (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={!canWarn || busy}
                        title={!canWarn ? 'Background time expired' : 'Warn & Continue'}
                        onClick={() =>
                          runAttemptAction(
                            () => warnAndContinueAttempt(selectedAttempt.id, { note: actionNote.trim() }),
                            `Warning sent to ${selectedAttempt.user_email}.`
                          )
                        }
                      >
                        <RotateCcw size={14} />
                        <span>
                          Warn &amp; Continue{remMs !== null && remMs > 0 ? ` (${formatRemainingClock(remMs)})` : !canWarn ? ' (Expired)' : ''}
                        </span>
                      </button>
                      {confirmSubmit ? (
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          disabled={busy}
                          onClick={() =>
                            runAttemptAction(
                              () => adminSubmitAttempt(selectedAttempt.id, actionNote.trim()),
                              `Submitted quiz for ${selectedAttempt.user_email}.`
                            )
                          }
                        >
                          Confirm Submit
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          disabled={busy}
                          onClick={() => setConfirmSubmit(true)}
                        >
                          <Send size={14} />
                          <span>Submit for Student</span>
                        </button>
                      )}
                    </>
                  );
                })()}
                {!selectedAttempt.retake_allowed && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busy}
                    onClick={() =>
                      runAttemptAction(
                        () => adminAllowRetake(selectedAttempt.id, actionNote.trim()),
                        `Retake allowed for ${selectedAttempt.user_email}.`
                      )
                    }
                  >
                    <RotateCcw size={14} />
                    <span>Allow Retake</span>
                  </button>
                )}
                {selectedAttempt.status === 'terminated_cheating' &&
                  !dismissedIds.includes(selectedAttempt.id) &&
                  onDismissNotification && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onDismissNotification(selectedAttempt.id)}
                    >
                      <Check size={14} />
                      <span>Mark Resolved</span>
                    </button>
                  )}
              </div>
            </div>
          )}

          {selectedAttempt.status === 'completed' && (
            <div className="section-stack" style={{ gap: '8px' }}>
              {resolveQuestions(selectedAttempt).map((q, idx) => {
                const choice = selectedAttempt.answers?.[q.id];
                return (
                  <div key={q.id || idx} className="card" style={{ padding: '10px', fontSize: '0.84rem' }}>
                    <div style={{ fontWeight: 700 }}>Q{idx + 1}. {q.question}</div>
                    <div style={{ color: 'var(--text-secondary)', marginTop: '4px' }}>
                      Student: <strong>{choice ? `${choice}. ${q.options?.[choice] || ''}` : 'Not answered'}</strong> · Correct:{' '}
                      <strong style={{ color: 'var(--success-text)' }}>
                        {q.correctAnswer}. {q.options?.[q.correctAnswer] || ''}
                      </strong>
                    </div>
                    {q.explanation && (
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                        {q.explanation}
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
