import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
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
import {
  AttemptsMonitorTab,
  LiveAlertsPanel,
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
  dismissedIds = [],
  onDismissNotification,
}) {
  const [activeTab, setActiveTab] = useState('quizzes'); // 'quizzes' | 'live' | 'history' | 'attempts'
  const [sharedQuizzes, setSharedQuizzes] = useState([]);
  const [attempts, setAttempts] = useState([]);
  const [selectedDemoRepo, setSelectedDemoRepo] = useState(MENTOR_DEMO_REPOS[0].url);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  useEffect(() => {
    if (focusedAttemptId) {
      setActiveTab('history');
    }
  }, [focusedAttemptId]);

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
    return unsubscribe;
  }, [loadMentorData]);

  const cheatingCount = useMemo(
    () => attempts.filter((a) => a.status === 'terminated_cheating').length,
    [attempts]
  );

  const avgScorePct = useMemo(() => {
    const completed = attempts.filter((a) => a.total_questions > 0);
    if (completed.length === 0) return '—';
    const sum = completed.reduce((acc, a) => acc + (a.score / a.total_questions) * 100, 0);
    return `${Math.round(sum / completed.length)}%`;
  }, [attempts]);

  return (
    <section className="section-stack">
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
            <h2 className="card-title">Mentor Desk</h2>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={loadMentorData} disabled={isLoading}>
              <RefreshCw size={14} className={isLoading ? 'spin' : ''} />
              <span>Refresh</span>
            </button>
            <button type="button" className="btn btn-mentor btn-sm" onClick={() => onGoToGenerator?.('')}>
              <Plus size={15} />
              <span>Generate Repo Quiz &amp; URL</span>
            </button>
          </div>
        </div>

        {/* Saved Demo Repositories Selector */}
        <div
          className="card-subtle"
          style={{
            marginBottom: '16px',
            display: 'grid',
            gap: '8px',
            border: '1.5px solid var(--primary-300, var(--border-subtle))',
          }}
        >
          <label
            htmlFor="mentor-demo-repo-select"
            className="field-label"
            style={{ justifyContent: 'flex-start', gap: '6px' }}
          >
            <FolderGit2 size={15} style={{ color: 'var(--primary-600)' }} />
            <span>Demo Repositories</span>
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

        <div className="stats-grid">
          <div className="stat-tile">
            <div className="stat-label">My Quiz URLs</div>
            <div className="stat-value">{sharedQuizzes.length}</div>
          </div>
          <div className="stat-tile">
            <div className="stat-label">Student Attempts</div>
            <div className="stat-value">{attempts.length}</div>
          </div>
          <div className="stat-tile">
            <div className="stat-label">Cheating Alerts</div>
            <div
              className="stat-value"
              style={{ color: cheatingCount > 0 ? 'var(--danger-text)' : 'var(--success-text)' }}
            >
              {cheatingCount}
            </div>
          </div>
          <div className="stat-tile">
            <div className="stat-label">Avg. Score</div>
            <div className="stat-value">{avgScorePct}</div>
          </div>
        </div>
      </div>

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

      {activeTab !== 'attempts' && (
        <LiveAlertsPanel
          attempts={attempts}
          sharedQuizzes={sharedQuizzes}
          onReload={loadMentorData}
          onError={setError}
          onToast={showToast}
        />
      )}

      <div className="admin-tabs">
        <button
          type="button"
          className={`step-pill clickable ${activeTab === 'quizzes' ? 'active' : ''}`}
          onClick={() => setActiveTab('quizzes')}
        >
          <Link2 size={15} />
          <span>My Quiz URLs ({sharedQuizzes.length})</span>
        </button>
        <button
          type="button"
          className={`step-pill clickable ${activeTab === 'live' ? 'active' : ''}`}
          onClick={() => setActiveTab('live')}
        >
          <Activity size={15} />
          <span>Live Quizzes</span>
        </button>
        <button
          type="button"
          className={`step-pill clickable ${activeTab === 'history' ? 'active' : ''}`}
          onClick={() => setActiveTab('history')}
        >
          <History size={15} />
          <span>History ({attempts.length})</span>
        </button>
        <button
          type="button"
          className={`step-pill clickable ${activeTab === 'attempts' ? 'active' : ''}`}
          onClick={() => setActiveTab('attempts')}
        >
          <ShieldAlert size={15} />
          <span>Student Attempts &amp; Alerts ({attempts.length})</span>
          {cheatingCount > 0 && (
            <span className="badge badge-hard" style={{ padding: '1px 6px', fontSize: '0.7rem' }}>
              {cheatingCount}
            </span>
          )}
        </button>
      </div>

      {activeTab === 'quizzes' && (
        <SharedQuizzesTab
          sharedQuizzes={sharedQuizzes}
          onGoToGenerator={() => onGoToGenerator?.('')}
          onReload={loadMentorData}
          onError={setError}
          onToast={showToast}
          title="My Published Quiz URLs"
        />
      )}

      {activeTab === 'live' && (
        <LiveQuizzesTab
          sharedQuizzes={sharedQuizzes}
          attempts={attempts}
          onReload={loadMentorData}
          onError={setError}
          onToast={showToast}
          canWarnResume
          dismissedIds={dismissedIds}
          onDismissNotification={onDismissNotification}
        />
      )}

      {activeTab === 'history' && (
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

      {activeTab === 'attempts' && (
        <AttemptsMonitorTab
          attempts={attempts}
          sharedQuizzes={sharedQuizzes}
          onReload={loadMentorData}
          onError={setError}
          onToast={showToast}
          canWarnResume
          title="Student Attempts on My Quizzes"
        />
      )}
    </section>
  );
}
