import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  Github,
  Link2,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  buildSharedQuizUrl,
  deleteQuizAttempt,
  deleteSharedQuiz,
  fetchAdminSharedQuizzes,
  fetchAllProfiles,
  fetchAllQuizAttempts,
  fetchRestrictedEmails,
  getSupabaseConfig,
  restrictEmail,
  saveSupabaseConfig,
  setUserActiveStatus,
  subscribeAdminUpdates,
  toggleSharedQuizActive,
  unrestrictEmail,
} from '../services/supabaseClient.js';
import { useApiStats } from '../utils/apiStats.js';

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

  lines.push('', '------------------------------------------------------------', 'QUESTIONS, OPTIONS & STUDENT ANSWERS', '------------------------------------------------------------');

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

function formatDateTime(iso) {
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

export function AdminPortal({
  currentUser,
  onGoToGenerator,
  onRefreshGitHubLimit,
}) {
  const apiStats = useApiStats();
  const [activeTab, setActiveTab] = useState('users'); // 'users' | 'attempts' | 'quizzes' | 'limits'
  const [profiles, setProfiles] = useState([]);
  const [restrictedEmails, setRestrictedEmails] = useState([]);
  const [sharedQuizzes, setSharedQuizzes] = useState([]);
  const [attempts, setAttempts] = useState([]);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [attemptFilter, setAttemptFilter] = useState('all'); // 'all' | 'cheating' | 'completed'

  // Restrict email form
  const [newRestrictEmail, setNewRestrictEmail] = useState('');
  const [newRestrictReason, setNewRestrictReason] = useState('');
  const [copiedQuizId, setCopiedQuizId] = useState('');
  const [viewingAttempt, setViewingAttempt] = useState(null);
  const [confirmPermanentDelete, setConfirmPermanentDelete] = useState(false);

  // Runtime Supabase admin emails tweak
  const cfg = getSupabaseConfig();
  const [adminEmailsInput, setAdminEmailsInput] = useState(cfg.adminEmailsRaw || '');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  };

  const loadAdminData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const [profs, restr, quizzes, atts] = await Promise.all([
        fetchAllProfiles(),
        fetchRestrictedEmails(),
        fetchAdminSharedQuizzes(),
        fetchAllQuizAttempts(),
      ]);
      setProfiles(profs);
      setRestrictedEmails(restr);
      setSharedQuizzes(quizzes);
      setAttempts(atts);
    } catch (err) {
      setError(err?.message || 'Failed to load Admin Portal data from Supabase.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAdminData();
    const unsubscribe = subscribeAdminUpdates({
      onAttemptChange: () => {
        fetchAllQuizAttempts().then(setAttempts).catch(() => {});
      },
      onProfileChange: () => {
        fetchAllProfiles().then(setProfiles).catch(() => {});
      },
    });
    return unsubscribe;
  }, [loadAdminData]);

  const restrictedMap = useMemo(() => {
    const map = new Map();
    for (const r of restrictedEmails) {
      map.set((r.email || '').toLowerCase(), r);
    }
    return map;
  }, [restrictedEmails]);

  const cheatingAttempts = useMemo(
    () => attempts.filter((a) => a.status === 'terminated_cheating'),
    [attempts]
  );

  const filteredProfiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter(
      (p) =>
        (p.email || '').toLowerCase().includes(q) ||
        (p.full_name || '').toLowerCase().includes(q)
    );
  }, [profiles, searchQuery]);

  const filteredAttempts = useMemo(() => {
    if (attemptFilter === 'cheating') return cheatingAttempts;
    if (attemptFilter === 'completed') return attempts.filter((a) => a.status === 'completed');
    return attempts;
  }, [attempts, cheatingAttempts, attemptFilter]);

  const handleToggleUserActive = async (profile) => {
    if (profile.id === currentUser?.id) {
      setError('You cannot deactivate your own active Admin account.');
      return;
    }
    try {
      await setUserActiveStatus(profile.id, !profile.is_active);
      showToast(
        !profile.is_active
          ? `Reactivated ${profile.email}`
          : `Deactivated ${profile.email}`
      );
      await loadAdminData();
    } catch (err) {
      setError(err?.message || 'Could not update user status.');
    }
  };

  const handleToggleRestrictProfile = async (profile) => {
    if (profile.id === currentUser?.id) {
      setError('You cannot restrict your own Admin email.');
      return;
    }
    const email = (profile.email || '').toLowerCase();
    const currentlyRestricted = profile.is_restricted || restrictedMap.has(email);
    try {
      if (currentlyRestricted) {
        await unrestrictEmail(email);
        showToast(`Removed restriction for ${email}`);
      } else {
        await restrictEmail({
          email,
          reason: 'Restricted from Admin Portal',
          adminEmail: currentUser?.email || 'admin',
        });
        showToast(`Restricted ${email}`);
      }
      await loadAdminData();
    } catch (err) {
      setError(err?.message || 'Failed to update email restriction.');
    }
  };

  const handleAddRestrictedEmail = async (e) => {
    e.preventDefault();
    if (!newRestrictEmail.trim()) return;
    try {
      await restrictEmail({
        email: newRestrictEmail.trim(),
        reason: newRestrictReason.trim() || 'Restricted by Admin',
        adminEmail: currentUser?.email || 'admin',
      });
      setNewRestrictEmail('');
      setNewRestrictReason('');
      showToast('Email added to restriction list.');
      await loadAdminData();
    } catch (err) {
      setError(err?.message || 'Failed to restrict email.');
    }
  };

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
      await loadAdminData();
    } catch (err) {
      setError(err?.message || 'Failed to update quiz status.');
    }
  };

  const handleDeleteQuiz = async (quizId) => {
    try {
      await deleteSharedQuiz(quizId);
      showToast('Shared quiz deleted.');
      await loadAdminData();
    } catch (err) {
      setError(err?.message || 'Failed to delete quiz.');
    }
  };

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
      showToast('Student attempt permanently removed.');
      await loadAdminData();
    } catch (err) {
      setError(err?.message || 'Failed to delete attempt.');
    }
  };

  const ghLimit = apiStats.github.limit || 60;
  const ghRemaining = apiStats.github.remaining;

  return (
    <section className="section-stack">
      {/* Top Admin Hero & Quick Action */}
      <div className="card">
        <div className="row-between" style={{ marginBottom: '18px' }}>
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <span className="badge badge-blue">
                <ShieldCheck size={13} />
                <span>Admin Portal</span>
              </span>
              <span className="badge badge-neutral mono">{currentUser?.email}</span>
            </div>
            <h2 className="card-title">Instructor Control Center</h2>
            <p className="card-subtitle">
              Manage registered users, restrict emails, publish shareable quiz URLs, and monitor live anti-cheat violations.
            </p>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={loadAdminData} disabled={isLoading}>
              <RefreshCw size={14} className={isLoading ? 'spin' : ''} />
              <span>Refresh</span>
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={onGoToGenerator}>
              <Plus size={15} />
              <span>Generate Repo Quiz &amp; URL</span>
            </button>
          </div>
        </div>

        {/* Summary Metrics Grid */}
        <div className="stats-grid">
          <div className="stat-tile">
            <div className="stat-label">Registered Users</div>
            <div className="stat-value">{profiles.length}</div>
          </div>
          <div className="stat-tile">
            <div className="stat-label">Deactivated / Restricted</div>
            <div className="stat-value" style={{ color: 'var(--warning-text)' }}>
              {profiles.filter((p) => !p.is_active || p.is_restricted).length}
            </div>
          </div>
          <div className="stat-tile">
            <div className="stat-label">Published Quiz URLs</div>
            <div className="stat-value">{sharedQuizzes.length}</div>
          </div>
          <div className="stat-tile">
            <div className="stat-label">Cheating Alerts</div>
            <div className="stat-value" style={{ color: cheatingAttempts.length > 0 ? 'var(--danger-text)' : 'var(--success-text)' }}>
              {cheatingAttempts.length}
            </div>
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

      {/* Navigation Tabs */}
      <div className="admin-tabs">
        <button
          type="button"
          className={`step-pill clickable ${activeTab === 'users' ? 'active' : ''}`}
          onClick={() => setActiveTab('users')}
        >
          <Users size={15} />
          <span>Registered Users ({profiles.length})</span>
        </button>
        <button
          type="button"
          className={`step-pill clickable ${activeTab === 'attempts' ? 'active' : ''}`}
          onClick={() => setActiveTab('attempts')}
        >
          <ShieldAlert size={15} />
          <span>
            Attempts &amp; Cheating Alerts ({cheatingAttempts.length})
          </span>
        </button>
        <button
          type="button"
          className={`step-pill clickable ${activeTab === 'quizzes' ? 'active' : ''}`}
          onClick={() => setActiveTab('quizzes')}
        >
          <Link2 size={15} />
          <span>Shared Quiz URLs ({sharedQuizzes.length})</span>
        </button>
        <button
          type="button"
          className={`step-pill clickable ${activeTab === 'limits' ? 'active' : ''}`}
          onClick={() => setActiveTab('limits')}
        >
          <Cpu size={15} />
          <span>API Limits</span>
        </button>
      </div>

      {/* Tab 1: Registered Users & Email Restrictions */}
      {activeTab === 'users' && (
        <div className="card section-stack">
          <form className="card-subtle section-stack" style={{ gap: '10px' }} onSubmit={handleAddRestrictedEmail}>
            <div style={{ fontWeight: 700, fontSize: '0.92rem', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <Ban size={16} style={{ color: 'var(--danger-accent)' }} />
              <span>Restrict Email Address (Block Sign-In / Access)</span>
            </div>
            <div className="input-row">
              <input
                type="email"
                className="text-input mono"
                value={newRestrictEmail}
                onChange={(e) => setNewRestrictEmail(e.target.value)}
                placeholder="student@gmail.com"
                aria-label="Email to restrict"
              />
              <input
                type="text"
                className="text-input"
                value={newRestrictReason}
                onChange={(e) => setNewRestrictReason(e.target.value)}
                placeholder="Reason (optional)"
                aria-label="Restriction reason"
              />
              <button type="submit" className="btn btn-danger-outline">
                <Ban size={15} />
                <span>Restrict Email</span>
              </button>
            </div>
          </form>

          <div className="row-between">
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>
              Registered Google Accounts
            </h3>
            <div className="input-wrap" style={{ maxWidth: '280px' }}>
              <input
                type="search"
                className="text-input"
                style={{ paddingLeft: '34px', paddingTop: '8px', paddingBottom: '8px' }}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name or email..."
              />
              <Search size={15} style={{ position: 'absolute', left: '11px', color: 'var(--text-muted)' }} />
            </div>
          </div>

          {isLoading ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted)' }}>
              <Loader2 size={16} className="spin" />
              <span>Loading registered users...</span>
            </div>
          ) : filteredProfiles.length === 0 ? (
            <p className="field-hint">No registered users found yet.</p>
          ) : (
            <div className="admin-list">
              {filteredProfiles.map((p) => {
                const emailLower = (p.email || '').toLowerCase();
                const isRestricted = p.is_restricted || restrictedMap.has(emailLower);
                const isSelf = p.id === currentUser?.id;

                return (
                  <div key={p.id} className="review-item">
                    <div className="row-between">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        {p.avatar_url ? (
                          <img
                            src={p.avatar_url}
                            alt={p.full_name || p.email}
                            style={{ width: '36px', height: '36px', borderRadius: '50%', objectFit: 'cover' }}
                          />
                        ) : (
                          <div className="option-key" style={{ borderRadius: '50%', width: '36px', height: '36px' }}>
                            {(p.full_name || p.email || '?')[0].toUpperCase()}
                          </div>
                        )}
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <span>{p.full_name || 'User'}</span>
                            <span className={`badge ${p.role === 'admin' ? 'badge-blue' : 'badge-neutral'}`}>
                              {p.role === 'admin' ? 'Admin' : 'Student'}
                            </span>
                            {!p.is_active && <span className="badge badge-medium">Deactivated</span>}
                            {isRestricted && <span className="badge badge-hard">Restricted</span>}
                            {p.is_active && !isRestricted && <span className="badge badge-easy">Active</span>}
                          </div>
                          <div className="mono" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                            {p.email} · Last seen {formatDateTime(p.last_seen_at)}
                          </div>
                        </div>
                      </div>

                      {!isSelf && (
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className={`btn btn-sm ${p.is_active ? 'btn-secondary' : 'btn-primary'}`}
                            onClick={() => handleToggleUserActive(p)}
                          >
                            {p.is_active ? <UserX size={14} /> : <UserCheck size={14} />}
                            <span>{p.is_active ? 'Deactivate' : 'Activate'}</span>
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${isRestricted ? 'btn-secondary' : 'btn-danger-outline'}`}
                            onClick={() => handleToggleRestrictProfile(p)}
                          >
                            <Ban size={14} />
                            <span>{isRestricted ? 'Unrestrict' : 'Restrict Email'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {restrictedEmails.length > 0 && (
            <div className="field-group">
              <h4 style={{ margin: '8px 0 4px', fontSize: '0.9rem' }}>
                Explicitly Restricted Emails ({restrictedEmails.length})
              </h4>
              <div className="chip-list">
                {restrictedEmails.map((r) => (
                  <span key={r.email} className="badge badge-hard" style={{ gap: '8px', padding: '5px 10px' }}>
                    <span className="mono">{r.email}</span>
                    {r.reason && <span>({r.reason})</span>}
                    <button
                      type="button"
                      style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0, fontWeight: 700 }}
                      onClick={() => unrestrictEmail(r.email).then(loadAdminData)}
                      title="Remove restriction"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Student Attempts & Cheating Violations */}
      {activeTab === 'attempts' && (
        <div className="card section-stack">
          <div className="row-between">
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>
              Live Student Attempts &amp; Anti-Cheat Log
            </h3>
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
                        <div style={{ fontWeight: 700, fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span>{a.user_name || a.user_email}</span>
                          <span className="mono" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                            ({a.user_email})
                          </span>
                        </div>
                        <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                          Quiz: <strong>{a.quiz_title || a.repo_full_name || 'Quiz'}</strong> · Started {formatDateTime(a.started_at)}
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
                          {isCheating
                            ? 'TERMINATED — CHEATING'
                            : isCompleted
                              ? 'Completed'
                              : 'In Progress'}
                        </span>
                      </div>
                    </div>

                    {isCheating && (
                      <div style={{ fontSize: '0.86rem', color: 'var(--danger-text)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <ShieldAlert size={15} />
                        <span>Violation: {a.violation_reason || 'Suspicious activity / tab switch detected'}</span>
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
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

          {/* Detailed Attempt Viewer Panel */}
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
                    {viewingAttempt.user_name || viewingAttempt.user_email} — {viewingAttempt.quiz_title || 'Quiz Review'}
                  </h4>
                  <div className="mono" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    {viewingAttempt.user_email} · Score: {viewingAttempt.score} / {viewingAttempt.total_questions} · Status: {viewingAttempt.status}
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
                  <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                    <span>
                      <strong>Warning:</strong> Closing via ✕ will permanently remove this student attempt &amp; answers from the database. Save <code>.txt</code> first if you want a backup.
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
      )}

      {/* Tab 3: Shared Quiz URLs */}
      {activeTab === 'quizzes' && (
        <div className="card section-stack">
          <div className="row-between">
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>
              Published Student Quiz URLs
            </h3>
            <button type="button" className="btn btn-primary btn-sm" onClick={onGoToGenerator}>
              <Plus size={14} />
              <span>New Repo Quiz URL</span>
            </button>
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
                        <div style={{ fontWeight: 700, fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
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
                        </div>
                        {Array.isArray(qz.assigned_emails) && qz.assigned_emails.length > 0 && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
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
      )}

      {/* Tab 4: API Request Limits & Config */}
      {activeTab === 'limits' && (
        <div className="card section-stack">
          <div className="row-between">
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <Activity size={17} />
              <span>API Request Limits &amp; Usage</span>
            </h3>
            {onRefreshGitHubLimit && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onRefreshGitHubLimit}>
                <RefreshCw size={14} />
                <span>Refresh GitHub Limit</span>
              </button>
            )}
          </div>

          <div className="choice-grid">
            <div className="card-subtle section-stack" style={{ gap: '10px' }}>
              <div className="row-between">
                <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <Github size={16} />
                  GitHub API Quota
                </strong>
                <span className="badge badge-blue mono">
                  {ghRemaining !== null ? `${ghRemaining} / ${ghLimit}` : `-- / ${ghLimit}`}
                </span>
              </div>
              <p className="field-hint">
                {apiStats.github.authenticated
                  ? 'Authenticated with GitHub Token (5,000 requests/hour).'
                  : 'Unauthenticated public quota (60 requests/hour). Add a GitHub token in API Key settings to raise to 5,000/hr.'}
              </p>
              <div className="mono" style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                Session requests: {apiStats.github.requestsThisSession}
              </div>
            </div>

            <div className="card-subtle section-stack" style={{ gap: '10px' }}>
              <div className="row-between">
                <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <Cpu size={16} />
                  Google Gemini API Usage
                </strong>
                <span className="badge badge-blue mono">
                  {apiStats.gemini.requestsThisSession} session req
                </span>
              </div>
              <p className="field-hint">
                Active model: <strong>{apiStats.gemini.lastModel || 'Auto Flash'}</strong> · Rate limit hits: {apiStats.gemini.rateLimitHits}
              </p>
              <div className="mono" style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                Tokens used (session): {apiStats.gemini.tokensUsedSession.toLocaleString()} · Lifetime app calls: {apiStats.gemini.requestsTotal}
              </div>
            </div>
          </div>

          {!cfg.fromEnv && (
            <div className="card-subtle section-stack" style={{ gap: '10px' }}>
              <label htmlFor="admin-emails-cfg" className="field-label">
                Admin Google Email Allowlist (local override)
              </label>
              <div className="input-row">
                <input
                  id="admin-emails-cfg"
                  type="text"
                  className="text-input mono"
                  value={adminEmailsInput}
                  onChange={(e) => setAdminEmailsInput(e.target.value)}
                  placeholder="sir@gmail.com, co-admin@gmail.com"
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    saveSupabaseConfig({
                      url: cfg.url,
                      anonKey: cfg.anonKey,
                      adminEmails: adminEmailsInput,
                    });
                    showToast('Admin email allowlist updated.');
                  }}
                >
                  Save Admins
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
