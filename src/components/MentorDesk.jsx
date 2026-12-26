import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  GraduationCap,
  History,
  Plus,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  fetchAdminSharedQuizzes,
  fetchAllQuizAttempts,
  subscribeAdminUpdates,
} from '../services/supabaseClient.js';
import { getQuizScheduleStatus } from '../utils/quizAccess.js';
import {
  LiveQuizzesTab,
  QuizHistoryTab,
} from './QuizManagementPanels.jsx';

export const MENTOR_DEMO_REPOS = [
  {
    label: 'elementalsouls/Claude-BugHunter',
    url: 'https://github.com/elementalsouls/Claude-BugHunter',
  },
  {
    label: 'cursor/plugins',
    url: 'https://github.com/cursor/plugins',
  },
  {
    label: 'mjmirza/app-store-compliance',
    url: 'https://github.com/mjmirza/app-store-compliance',
  },
];

export function MentorDesk({
  currentUser,
  onGoToGenerator,
  focusedAttemptId = '',
  focusedView = '',
  dismissedIds = [],
  onDismissNotification,
}) {
  const [mentorView, setMentorView] = useState('home'); // 'home' | 'running' | 'history'
  const [sharedQuizzes, setSharedQuizzes] = useState([]);
  const [attempts, setAttempts] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  useEffect(() => {
    if (focusedView === 'running' || focusedView === 'history') {
      setMentorView(focusedView);
    } else if (focusedAttemptId) {
      const target = attempts.find((a) => a.id === focusedAttemptId);
      setMentorView(target?.status === 'completed' ? 'history' : 'running');
    }
  }, [focusedAttemptId, focusedView, attempts]);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  };

  const loadMentorData = useCallback(async () => {
    if (!currentUser?.id) return;
    setIsLoading(true);
    setError('');
    try {
      const quizzes = await fetchAdminSharedQuizzes({ createdBy: currentUser.id });
      const quizIds = quizzes.map((q) => q.id);
      const atts = await fetchAllQuizAttempts({ quizIds });
      setSharedQuizzes(quizzes);
      setAttempts(atts);
    } catch (err) {
      setError(err?.message || 'Failed to load Mentor Desk data.');
    } finally {
      setIsLoading(false);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    loadMentorData();
    const unsubscribe = subscribeAdminUpdates({
      onAttemptChange: () => {
        loadMentorData();
      },
    });
    const poll = setInterval(loadMentorData, 15000);
    return () => {
      unsubscribe();
      clearInterval(poll);
    };
  }, [loadMentorData]);

  const runningCount = useMemo(() => {
    const now = Date.now();
    return sharedQuizzes.filter((q) => {
      if (!q?.is_active) return false;
      const sched = getQuizScheduleStatus(q, now);
      return sched.state !== 'ended' || attempts.some((a) => a.quiz_id === q.id && a.status === 'in_progress');
    }).length;
  }, [sharedQuizzes, attempts]);

  const inProgressTotal = useMemo(
    () => attempts.filter((a) => a.status === 'in_progress').length,
    [attempts]
  );

  const flaggedCount = useMemo(
    () => attempts.filter((a) => a.status === 'terminated_cheating' && !dismissedIds.includes(a.id)).length,
    [attempts, dismissedIds]
  );

  const runningStatLine = useMemo(() => {
    const parts = [];
    if (inProgressTotal > 0) {
      parts.push(`${inProgressTotal} ${inProgressTotal === 1 ? 'student' : 'students'} in progress`);
    }
    if (flaggedCount > 0) {
      parts.push(`${flaggedCount} flagged`);
    }
    return parts.join(', ');
  }, [inProgressTotal, flaggedCount]);

  const historyStatLine = useMemo(() => {
    if (attempts.length === 0) return '';
    const latest = attempts.reduce((maxTs, a) => {
      const ts = new Date(a.completed_at || a.started_at || 0).getTime();
      return ts > maxTs ? ts : maxTs;
    }, 0);
    const datePart = latest
      ? `, last on ${new Date(latest).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`
      : '';
    return `${attempts.length} ${attempts.length === 1 ? 'attempt' : 'attempts'}${datePart}`;
  }, [attempts]);

  return (
    <section
      className="section-stack"
      style={{ maxWidth: '1100px', width: '100%', margin: '0 auto' }}
    >
      {error && (
        <div className="alert alert-danger" role="alert">
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>{error}</span>
        </div>
      )}

      {toast && (
        <div className="alert alert-success" role="status">
          <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>{toast}</span>
        </div>
      )}

      {mentorView === 'home' ? (
        <div className="card portal-hero-mentor section-stack" style={{ gap: '24px' }}>
          <div className="row-between" style={{ alignItems: 'flex-start' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginBottom: '8px', flexWrap: 'wrap', maxWidth: '100%' }}>
                <span className="badge badge-mentor">
                  <GraduationCap size={13} />
                  <span>Mentor Desk</span>
                </span>
                <span className="badge badge-neutral mono mentor-email-chip" title={currentUser?.email || ''}>
                  {currentUser?.email}
                </span>
              </div>
              <h2 className="card-title" style={{ fontSize: '1.65rem', marginBottom: '4px' }}>
                Mentor Home
              </h2>
              <p className="card-subtitle" style={{ margin: 0 }}>
                Create quizzes, monitor students live and review results.
              </p>
            </div>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ flexShrink: 0 }}
              onClick={loadMentorData}
              disabled={isLoading}
            >
              <RefreshCw size={14} className={isLoading ? 'spin' : ''} />
              <span>Refresh</span>
            </button>
          </div>

          {/* Three Equal-Width, Equal-Height Portal-Style Action Cards */}
          <div className="mentor-cards-grid" data-testid="mentor-home-grid">
            <div className="portal-card portal-card-user mentor-home-card">
              <div className="section-stack" style={{ gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '12px',
                      color: 'var(--primary-600)',
                      fontWeight: 600,
                      fontSize: '1.25rem',
                    }}
                  >
                    <span className="mentor-icon-lg portal-icon-user">
                      <Plus size={22} />
                    </span>
                    <span>Generate Quiz</span>
                  </div>
                </div>
                <p style={{ margin: 0, fontSize: '1rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                  Create a new quiz from a GitHub repository and share it with a link.
                </p>
                <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                  Takes about a minute
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary mentor-card-cta"
                onClick={() => onGoToGenerator?.('')}
              >
                <span>Open Generator</span>
                <ArrowRight size={16} className="portal-arrow" />
              </button>
            </div>

            <div className="portal-card portal-card-mentor mentor-home-card">
              <div className="section-stack" style={{ gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '12px',
                      color: 'var(--success-text)',
                      fontWeight: 600,
                      fontSize: '1.25rem',
                    }}
                  >
                    <span className="mentor-icon-lg portal-icon-mentor">
                      <Activity size={22} />
                    </span>
                    <span>Running Quizzes</span>
                  </div>
                  <div style={{ display: 'inline-flex', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: 0 }}>
                    <span className="badge badge-blue">{runningCount} Live</span>
                    {flaggedCount > 0 && (
                      <span className="badge badge-hard">
                        <ShieldAlert size={11} />
                        <span>{flaggedCount} need action</span>
                      </span>
                    )}
                  </div>
                </div>
                <p style={{ margin: 0, fontSize: '1rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                  Monitor students live, including anyone flagged for cheating.
                </p>
                {runningStatLine && (
                  <p style={{ margin: 0, fontSize: '0.84rem', color: flaggedCount > 0 ? 'var(--danger-text)' : 'var(--text-muted)', fontWeight: flaggedCount > 0 ? 600 : 400 }}>
                    {runningStatLine}
                  </p>
                )}
              </div>
              <button
                type="button"
                className="btn btn-mentor mentor-card-cta"
                onClick={() => setMentorView('running')}
              >
                <span>Monitor Live</span>
                <ArrowRight size={16} className="portal-arrow" />
              </button>
            </div>

            <div className="portal-card portal-card-admin mentor-home-card">
              <div className="section-stack" style={{ gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '12px',
                      color: 'var(--admin-600)',
                      fontWeight: 600,
                      fontSize: '1.25rem',
                    }}
                  >
                    <span className="mentor-icon-lg portal-icon-admin">
                      <History size={22} />
                    </span>
                    <span>Quiz History</span>
                  </div>
                  <span className="badge badge-neutral" style={{ flexShrink: 0 }}>{attempts.length}</span>
                </div>
                <p style={{ margin: 0, fontSize: '1rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                  Review all completed quizzes and every student&apos;s results.
                </p>
                {historyStatLine && (
                  <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                    {historyStatLine}
                  </p>
                )}
              </div>
              <button
                type="button"
                className="btn btn-admin mentor-card-cta"
                onClick={() => setMentorView('history')}
              >
                <span>View History</span>
                <ArrowRight size={16} className="portal-arrow" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="row-between">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setMentorView('home')}
            >
              <ArrowLeft size={14} />
              <span>Back to Mentor Home</span>
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={loadMentorData} disabled={isLoading}>
              <RefreshCw size={14} className={isLoading ? 'spin' : ''} />
              <span>Refresh</span>
            </button>
          </div>

          {mentorView === 'running' && (
            <LiveQuizzesTab
              sharedQuizzes={sharedQuizzes}
              attempts={attempts}
              onReload={loadMentorData}
              onError={setError}
              onToast={showToast}
              canWarnResume
              focusedAttemptId={focusedAttemptId}
              dismissedIds={dismissedIds}
              onDismissNotification={onDismissNotification}
            />
          )}

          {mentorView === 'history' && (
            <QuizHistoryTab
              sharedQuizzes={sharedQuizzes}
              attempts={attempts}
              onReload={loadMentorData}
              onError={setError}
              onToast={showToast}
              canWarnResume
              initialAttemptId={focusedAttemptId}
              dismissedIds={dismissedIds}
              onDismissNotification={onDismissNotification}
            />
          )}
        </>
      )}
    </section>
  );
}
