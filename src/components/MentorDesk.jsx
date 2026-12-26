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
        <>
          <div className="card portal-hero-mentor section-stack" style={{ gap: '18px' }}>
            <div className="row-between">
              <div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                  <span className="badge badge-mentor">
                    <GraduationCap size={13} />
                    <span>Mentor Desk</span>
                  </span>
                  <span className="badge badge-neutral mono">{currentUser?.email}</span>
                </div>
                <h2 className="card-title" style={{ fontSize: '1.65rem', marginBottom: '4px' }}>
                  Mentor Home
                </h2>
                <p className="card-subtitle" style={{ margin: 0 }}>
                  Create quizzes, monitor students live and review results.
                </p>
              </div>

              <button type="button" className="btn btn-secondary btn-sm" onClick={loadMentorData} disabled={isLoading}>
                <RefreshCw size={14} className={isLoading ? 'spin' : ''} />
                <span>Refresh</span>
              </button>
            </div>

            {/* Three Equal-Width Portal-Style Action Cards */}
            <div className="mentor-cards-grid" data-testid="mentor-home-grid">
              <div className="portal-card portal-card-user">
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      marginBottom: '8px',
                    }}
                  >
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '10px',
                        color: 'var(--primary-600)',
                        fontWeight: 700,
                        fontSize: '1.02rem',
                      }}
                    >
                      <span className="portal-icon-chip portal-icon-user">
                        <Plus size={17} />
                      </span>
                      <span>Generate Quiz</span>
                    </div>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    Create a new quiz from a GitHub repository and share it with a link.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => onGoToGenerator?.('')}
                  style={{ width: '100%', borderRadius: '9px' }}
                >
                  <span>Open Generator</span>
                  <ArrowRight size={14} className="portal-arrow" />
                </button>
              </div>

              <div className="portal-card portal-card-mentor">
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      flexWrap: 'wrap',
                      marginBottom: '8px',
                    }}
                  >
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '10px',
                        color: 'var(--success-text)',
                        fontWeight: 700,
                        fontSize: '1.02rem',
                      }}
                    >
                      <span className="portal-icon-chip portal-icon-mentor">
                        <Activity size={17} />
                      </span>
                      <span>Running Quizzes</span>
                    </div>
                    <div style={{ display: 'inline-flex', gap: '6px', flexWrap: 'wrap' }}>
                      <span className="badge badge-blue">{runningCount} Live</span>
                      {flaggedCount > 0 && (
                        <span className="badge badge-hard">
                          <ShieldAlert size={11} />
                          <span>{flaggedCount} need action</span>
                        </span>
                      )}
                    </div>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    Monitor students live, including anyone flagged for cheating.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-mentor-soft btn-sm"
                  onClick={() => setMentorView('running')}
                  style={{ width: '100%', borderRadius: '9px' }}
                >
                  <span>Monitor Live</span>
                  <ArrowRight size={14} className="portal-arrow" />
                </button>
              </div>

              <div className="portal-card portal-card-admin">
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      marginBottom: '8px',
                    }}
                  >
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '10px',
                        color: 'var(--admin-600)',
                        fontWeight: 700,
                        fontSize: '1.02rem',
                      }}
                    >
                      <span className="portal-icon-chip portal-icon-admin">
                        <History size={17} />
                      </span>
                      <span>Quiz History</span>
                    </div>
                    <span className="badge badge-neutral">{attempts.length}</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    Review all completed quizzes and every student&apos;s results.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-admin-soft btn-sm"
                  onClick={() => setMentorView('history')}
                  style={{ width: '100%', borderRadius: '9px' }}
                >
                  <span>View History</span>
                  <ArrowRight size={14} className="portal-arrow" />
                </button>
              </div>
            </div>

            {/* Quick Demo Repositories */}
            <div className="card-subtle" style={{ display: 'grid', gap: '8px' }}>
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
                  className="select-input mono mentor-demo-select"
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
                  style={{ flexShrink: 0 }}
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
