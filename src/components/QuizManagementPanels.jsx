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
