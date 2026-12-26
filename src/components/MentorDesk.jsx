import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FolderGit2,
  GraduationCap,
  History,
  Link2,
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
  SharedQuizzesTab,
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
  const [mentorView, setMentorView] = useState('home'); // 'home' | 'running' | 'history' | 'links'
  const [sharedQuizzes, setSharedQuizzes] = useState([]);
  const [attempts, setAttempts] = useState([]);
  const [selectedDemoRepo, setSelectedDemoRepo] = useState(MENTOR_DEMO_REPOS[0].url);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  useEffect(() => {
    if (focusedView === 'running' || focusedView === 'history' || focusedView === 'links') {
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

  const flaggedCount = useMemo(
    () => attempts.filter((a) => a.status === 'terminated_cheating' && !dismissedIds.includes(a.id)).length,
    [attempts, dismissedIds]
  );

  return (
    <section className="section-stack">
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
        <>
          <div className="card portal-hero-mentor">
            <div className="row-between" style={{ marginBottom: '16px' }}>
              <div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                  <span className="badge badge-mentor">
                    <GraduationCap size={13} />
                    <span>Mentor Desk</span>
                  </span>
                  <span className="badge badge-neutral mono">{currentUser?.email}</span>
                </div>
                <h2 className="card-title">Mentor Home</h2>
              </div>

              <button type="button" className="btn btn-secondary btn-sm" onClick={loadMentorData} disabled={isLoading}>
                <RefreshCw size={14} className={isLoading ? 'spin' : ''} />
                <span>Refresh</span>
              </button>
            </div>

            {/* Three Primary Mentor Home Cards */}
            <div className="portal-grid">
              <button
                type="button"
                className="portal-card"
                style={{ textAlign: 'left', cursor: 'pointer' }}
                onClick={() => onGoToGenerator?.('')}
              >
                <div className="portal-card-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Plus size={18} style={{ color: 'var(--primary-600)' }} />
                  <span>Generate Quiz</span>
                </div>
                <p className="portal-card-desc">
                  Create a new quiz from a GitHub repository and share it with a link.
                </p>
                <span className="btn btn-mentor btn-sm" style={{ marginTop: 'auto', width: 'fit-content' }}>
                  <span>Open Generator</span>
                  <ArrowRight size={14} />
                </span>
              </button>

              <button
                type="button"
                className="portal-card"
                style={{ textAlign: 'left', cursor: 'pointer' }}
                onClick={() => setMentorView('running')}
              >
                <div className="portal-card-title" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <Activity size={18} style={{ color: 'var(--primary-600)' }} />
                  <span>Running Quizzes</span>
                  <span className="badge badge-blue">{runningCount} Live</span>
                  {flaggedCount > 0 && (
                    <span className="badge badge-hard">
                      <ShieldAlert size={12} />
                      <span>{flaggedCount} Flagged</span>
                    </span>
                  )}
                </div>
                <p className="portal-card-desc">
                  Monitor students live, including anyone flagged for cheating.
                </p>
                <span className="btn btn-secondary btn-sm" style={{ marginTop: 'auto', width: 'fit-content' }}>
                  <span>Monitor Live</span>
                  <ArrowRight size={14} />
                </span>
              </button>

              <button
                type="button"
                className="portal-card"
                style={{ textAlign: 'left', cursor: 'pointer' }}
                onClick={() => setMentorView('history')}
              >
                <div className="portal-card-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <History size={18} style={{ color: 'var(--primary-600)' }} />
                  <span>Quiz History</span>
                  <span className="badge badge-neutral">{attempts.length}</span>
                </div>
                <p className="portal-card-desc">
                  Review all completed quizzes and every student&apos;s results.
                </p>
                <span className="btn btn-secondary btn-sm" style={{ marginTop: 'auto', width: 'fit-content' }}>
                  <span>View History</span>
                  <ArrowRight size={14} />
                </span>
              </button>
            </div>

            {/* Quick Demo Repositories */}
            <div
              className="card-subtle"
              style={{
                marginTop: '16px',
                display: 'grid',
                gap: '8px',
              }}
            >
              <label
                htmlFor="mentor-demo-repo-select"
                className="field-label"
                style={{ justifyContent: 'flex-start', gap: '6px' }}
              >
                <FolderGit2 size={15} style={{ color: 'var(--primary-600)' }} />
                <span>Quick Demo Repositories</span>
              </label>
              <div className="input-row">
                <select
                  id="mentor-demo-repo-select"
                  className="select-input mono"
                  value={selectedDemoRepo}
                  onChange={(e) => setSelectedDemoRepo(e.target.value)}
                >
                  {MENTOR_DEMO_REPOS.map((repo) => (
                    <option key={repo.url} value={repo.url}>
                      {repo.label} — {repo.url}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onGoToGenerator?.(selectedDemoRepo)}
                >
                  <span>Start Demo Quiz</span>
                  <ArrowRight size={15} />
                </button>
              </div>
            </div>
          </div>

          {/* Secondary link to My Quiz Links */}
          <div className="card-subtle row-between">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Link2 size={16} style={{ color: 'var(--primary-600)' }} />
              <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                My Quiz Links ({sharedQuizzes.length})
              </span>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setMentorView('links')}
            >
              <span>Manage My Quiz Links</span>
              <ArrowRight size={14} />
            </button>
          </div>
        </>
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

          {mentorView === 'links' && (
            <SharedQuizzesTab
              sharedQuizzes={sharedQuizzes}
              onGoToGenerator={() => onGoToGenerator?.('')}
              onReload={loadMentorData}
              onError={setError}
              onToast={showToast}
              title="My Quiz Links"
            />
          )}
        </>
      )}
    </section>
  );
}
