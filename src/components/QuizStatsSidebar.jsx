import { useEffect, useState } from 'react';
import {
  Activity,
  Clock,
  Cpu,
  Github,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Target,
} from 'lucide-react';
import { useApiStats } from '../utils/apiStats.js';

function formatElapsed(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function QuizStatsSidebar({
  questions = [],
  submittedAnswers = {},
  isProctored = false,
  isSharedQuiz = false,
  isTerminated = false,
  violationsCount = 0,
  quizStartedAt = null,
  timeLimitMinutes = null,
  onTimeExpired,
  onRefreshGitHubLimit,
}) {
  const apiStats = useApiStats();
  const [elapsedSec, setElapsedSec] = useState(0);
  const [refreshingLimit, setRefreshingLimit] = useState(false);

  const totalLimitSeconds =
    timeLimitMinutes && Number(timeLimitMinutes) > 0 ? Math.round(Number(timeLimitMinutes) * 60) : null;

  useEffect(() => {
    if (isTerminated) return;
    const start = quizStartedAt || Date.now();
    const tick = () => {
      const nextElapsed = Math.max(0, Math.floor((Date.now() - start) / 1000));
      setElapsedSec(nextElapsed);
      if (totalLimitSeconds !== null && nextElapsed >= totalLimitSeconds) {
        onTimeExpired?.();
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [quizStartedAt, totalLimitSeconds, onTimeExpired, isTerminated]);

  const remainingSec =
    totalLimitSeconds !== null ? Math.max(0, totalLimitSeconds - elapsedSec) : null;
  const isLowTime = remainingSec !== null && remainingSec <= 60;

  const total = questions.length;
  const answeredList = questions.filter((q) => Boolean(submittedAnswers[q.id]));
  const answeredCount = answeredList.length;
  const correctCount = answeredList.filter(
    (q) => submittedAnswers[q.id] === q.correctAnswer
  ).length;
  const wrongCount = answeredCount - correctCount;
  const accuracyPct = answeredCount > 0 ? Math.round((correctCount / answeredCount) * 100) : 0;

  const difficultyStats = ['Easy', 'Medium', 'Hard'].map((level) => {
    const items = questions.filter((q) => q.difficulty === level);
    const right = items.filter((q) => submittedAnswers[q.id] === q.correctAnswer).length;
    const done = items.filter((q) => Boolean(submittedAnswers[q.id])).length;
    return { level, total: items.length, right, done };
  });

  const ghLimit = apiStats.github.limit || 60;
  const ghRemaining = apiStats.github.remaining;
  const ghPct =
    ghRemaining !== null && ghLimit > 0
      ? Math.max(0, Math.min(100, Math.round((ghRemaining / ghLimit) * 100)))
      : 100;
  const ghResetTime = apiStats.github.resetAt
    ? new Date(apiStats.github.resetAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

  const handleRefreshLimit = async () => {
    if (!onRefreshGitHubLimit) return;
    setRefreshingLimit(true);
    try {
      await onRefreshGitHubLimit();
    } finally {
      setRefreshingLimit(false);
    }
  };

  return (
    <aside className="quiz-stats-sidebar" aria-label="Live Quiz Stats and API Limits">
      {/* Live Quiz Stats Card */}
      <div className="card stats-side-card">
        <div className="stats-side-header">
          <div className="stats-side-title">
            <Activity size={16} />
            <span>Live Quiz Stats</span>
          </div>
          <span className={`badge ${isTerminated || isLowTime ? 'badge-hard' : 'badge-blue'}`}>
            <Clock size={12} />
            <span>
              {isTerminated
                ? '00:00 · Ended'
                : remainingSec !== null
                  ? `${formatElapsed(remainingSec)} left`
                  : formatElapsed(elapsedSec)}
            </span>
          </span>
        </div>

        <div className="stats-mini-grid">
          {isSharedQuiz ? (
            <div className="stat-tile" style={{ gridColumn: '1 / -1' }}>
              <div className="stat-label">Answered</div>
              <div className="stat-value">
                {answeredCount} / {total}
              </div>
            </div>
          ) : (
            <>
              <div className="stat-tile">
                <div className="stat-label">Score</div>
                <div className="stat-value">
                  {correctCount} / {total}
                </div>
              </div>
              <div className="stat-tile">
                <div className="stat-label">Accuracy</div>
                <div className="stat-value">{accuracyPct}%</div>
              </div>
              <div className="stat-tile">
                <div className="stat-label">Correct</div>
                <div className="stat-value" style={{ color: 'var(--success-text)' }}>
                  {correctCount}
                </div>
              </div>
              <div className="stat-tile">
                <div className="stat-label">Wrong</div>
                <div className="stat-value" style={{ color: 'var(--danger-text)' }}>
                  {wrongCount}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="field-group" style={{ gap: '6px' }}>
          <div className="row-between" style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 600 }}>
              <Target size={13} />
              Progress
            </span>
            <span className="mono">
              {answeredCount} / {total} answered
            </span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{
                width: `${total > 0 ? Math.round((answeredCount / total) * 100) : 0}%`,
              }}
            />
          </div>
        </div>

        <div className="stats-diff-list">
          {difficultyStats.map((d) => (
            <div key={d.level} className="stats-diff-row">
              <span
                className={`badge ${
                  d.level === 'Easy'
                    ? 'badge-easy'
                    : d.level === 'Medium'
                      ? 'badge-medium'
                      : 'badge-hard'
                }`}
              >
                {d.level}
              </span>
              <span className="mono" style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                {isSharedQuiz ? `${d.done}/${d.total} done` : `${d.right}/${d.total} (${d.done} done)`}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Proctoring Integrity Card */}
      <div
        className={`card stats-side-card ${isProctored ? 'proctor-active-card' : ''}`}
      >
        <div className="stats-side-header">
          <div className="stats-side-title">
            {violationsCount > 0 ? (
              <ShieldAlert size={16} style={{ color: 'var(--danger-accent)' }} />
            ) : (
              <ShieldCheck size={16} style={{ color: isProctored ? 'var(--primary-600)' : 'var(--success-accent)' }} />
            )}
            <span>Integrity Monitor</span>
          </div>
          <span className={`badge ${violationsCount > 0 ? 'badge-hard' : isProctored ? 'badge-blue' : 'badge-neutral'}`}>
            {isProctored ? 'Strict 1-Strike' : 'Standard'}
          </span>
        </div>
      </div>

      {/* API Requests Limit Card */}
      <div className="card stats-side-card">
        <div className="stats-side-header">
          <div className="stats-side-title">
            <Cpu size={16} />
            <span>API Request Limits</span>
          </div>
          {onRefreshGitHubLimit && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '4px 8px' }}
              onClick={handleRefreshLimit}
              disabled={refreshingLimit}
              title="Refresh GitHub API limit"
            >
              <RefreshCw size={13} className={refreshingLimit ? 'spin' : ''} />
            </button>
          )}
        </div>

        <div className="api-limit-item">
          <div className="row-between" style={{ fontSize: '0.82rem' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}>
              <Github size={14} />
              GitHub REST API
            </span>
            <span className="mono" style={{ fontWeight: 700 }}>
              {ghRemaining !== null ? `${ghRemaining} / ${ghLimit}` : `-- / ${ghLimit}`}
            </span>
          </div>
          <div className="progress-track" style={{ height: '7px' }}>
            <div
              className="progress-fill"
              style={{
                width: `${ghPct}%`,
                background:
                  ghPct < 20
                    ? 'var(--danger-accent)'
                    : 'linear-gradient(90deg, var(--primary-500), var(--primary-600))',
              }}
            />
          </div>
          <div className="row-between" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            <span>{apiStats.github.authenticated ? 'Token Auth (5,000/hr)' : 'Public Quota (60/hr)'}</span>
            {ghResetTime && <span>Resets {ghResetTime}</span>}
          </div>
        </div>

        <div className="api-limit-item">
          <div className="row-between" style={{ fontSize: '0.82rem' }}>
            <span style={{ fontWeight: 600 }}>Gemini API Calls</span>
            <span className="mono" style={{ fontWeight: 700 }}>
              {apiStats.gemini.requestsThisSession} req
            </span>
          </div>
          <div className="row-between" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            <span>{apiStats.gemini.lastModel || 'Auto Flash'}</span>
            <span>{apiStats.gemini.tokensUsedSession.toLocaleString()} tokens</span>
          </div>
        </div>
      </div>
    </aside>
  );
}
