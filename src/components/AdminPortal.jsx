import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Cpu,
  Github,
  GraduationCap,
  History,
  Link2,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  User,
  Users,
} from 'lucide-react';
import {
  fetchAdminSharedQuizzes,
  fetchAllProfiles,
  fetchAllQuizAttempts,
  fetchRestrictedEmails,
  getSupabaseConfig,
  restrictEmail,
  saveSupabaseConfig,
  subscribeAdminUpdates,
  unrestrictEmail,
} from '../services/supabaseClient.js';
import { useApiStats } from '../utils/apiStats.js';
import {
  AttemptsMonitorTab,
  LiveAlertsPanel,
  LiveQuizzesTab,
  QuizHistoryTab,
  SharedQuizzesTab,
  buildAttemptReportText,
  formatDateTime,
} from './QuizManagementPanels.jsx';

export { buildAttemptReportText };

export function AdminPortal({
  currentUser,
  onGoToGenerator,
  onOpenMentorDesk,
  onRefreshGitHubLimit,
  readOnlyMode = false,
  onToggleReadOnlyMode,
  isTogglingReadOnly = false,
  focusedAttemptId = '',
  dismissedIds = [],
  onDismissNotification,
}) {
  const apiStats = useApiStats();
  const [activeTab, setActiveTab] = useState('users'); // 'users' | 'attempts' | 'live' | 'history' | 'quizzes' | 'limits'

  useEffect(() => {
    if (focusedAttemptId) {
      setActiveTab('history');
    }
  }, [focusedAttemptId]);
  const [profiles, setProfiles] = useState([]);
  const [restrictedEmails, setRestrictedEmails] = useState([]);
  const [sharedQuizzes, setSharedQuizzes] = useState([]);
  const [attempts, setAttempts] = useState([]);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all'); // 'all' | 'user' | 'teacher' | 'admin'

  // Restrict email form
  const [newRestrictEmail, setNewRestrictEmail] = useState('');
  const [newRestrictReason, setNewRestrictReason] = useState('');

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
      setError(err?.message || 'Failed to load Super Admin data from Supabase.');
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

  const mentorCreatorIds = useMemo(
    () => new Set(sharedQuizzes.map((q) => q.created_by).filter(Boolean)),
    [sharedQuizzes]
  );

  const isMentorProfile = useCallback(
    (p) => p.role !== 'admin' && (p.role === 'teacher' || mentorCreatorIds.has(p.id)),
    [mentorCreatorIds]
  );

  const studentCount = useMemo(
    () => profiles.filter((p) => p.role !== 'admin' && !isMentorProfile(p)).length,
    [profiles, isMentorProfile]
  );

  const teacherCount = useMemo(
    () => profiles.filter((p) => isMentorProfile(p)).length,
    [profiles, isMentorProfile]
  );

  const adminCount = useMemo(
    () => profiles.filter((p) => p.role === 'admin').length,
    [profiles]
  );

  const filteredProfiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return profiles.filter((p) => {
      const normalizedRole =
        p.role === 'admin' ? 'admin' : isMentorProfile(p) ? 'teacher' : 'user';
      if (roleFilter !== 'all' && normalizedRole !== roleFilter) return false;
      if (!q) return true;
      return (
        (p.email || '').toLowerCase().includes(q) ||
        (p.full_name || '').toLowerCase().includes(q)
      );
    });
  }, [profiles, searchQuery, roleFilter, isMentorProfile]);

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
          reason: 'Restricted from Super Admin',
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

  const ghLimit = apiStats.github.limit || 60;
  const ghRemaining = apiStats.github.remaining;

  return (
    <section className="section-stack">
      {/* Top Admin Hero & Quick Action */}
      <div className="card portal-hero-admin">
        <div className="row-between" style={{ marginBottom: '16px' }}>
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <span className="badge badge-admin">
                <ShieldCheck size={13} />
                <span>Super Admin</span>
              </span>
              <span className="badge badge-neutral mono">{currentUser?.email}</span>
            </div>
            <h2 className="card-title">Super Admin</h2>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={loadAdminData} disabled={isLoading}>
              <RefreshCw size={14} className={isLoading ? 'spin' : ''} />
              <span>Refresh</span>
            </button>
            {onOpenMentorDesk && !readOnlyMode && (
              <button type="button" className="btn btn-primary btn-sm" onClick={onOpenMentorDesk}>
                <GraduationCap size={15} />
                <span>Open Mentor Desk</span>
              </button>
            )}
          </div>
        </div>

        {/* Global Read-Only Mode Control */}
        {onToggleReadOnlyMode && (
          <div
            className="card-subtle"
            style={{
              marginBottom: '16px',
              border: readOnlyMode
                ? '1.5px solid var(--danger-border)'
                : '1px solid var(--border-default)',
              background: readOnlyMode ? 'var(--danger-bg)' : undefined,
            }}
          >
            <div className="row-between">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <span className={`badge ${readOnlyMode ? 'badge-hard' : 'badge-easy'}`}>
                  {readOnlyMode ? <Lock size={12} /> : <Unlock size={12} />}
                  <span>{readOnlyMode ? 'READ-ONLY MODE ON' : 'Website Active'}</span>
                </span>
                <span style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                  {readOnlyMode
                    ? 'Entire website is in Read-Only Mode. Only Super Admin works right now.'
                    : 'All portals (User Portal, Mentor Desk, Super Admin) are active.'}
                </span>
              </div>
              <button
                type="button"
                className={`btn btn-sm ${readOnlyMode ? 'btn-primary' : 'btn-danger-outline'}`}
                onClick={() => onToggleReadOnlyMode(!readOnlyMode)}
                disabled={isTogglingReadOnly}
              >
                {isTogglingReadOnly ? (
                  <Loader2 size={14} className="spin" />
                ) : readOnlyMode ? (
                  <Unlock size={14} />
                ) : (
                  <Lock size={14} />
                )}
                <span>{readOnlyMode ? 'Disable Read-Only Mode' : 'Enable Read-Only Mode'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Summary Metrics Grid */}
        <div className="stats-grid">
          <div className="stat-tile">
            <div className="stat-label">Total Accounts</div>
            <div className="stat-value">{profiles.length}</div>
          </div>
          <div className="stat-tile">
            <div className="stat-label">Users / Students</div>
            <div className="stat-value">{studentCount}</div>
          </div>
          <div className="stat-tile">
            <div className="stat-label">Mentors / Teachers</div>
            <div className="stat-value" style={{ color: 'var(--success-text)' }}>
              {teacherCount}
            </div>
          </div>
          <div className="stat-tile">
            <div className="stat-label">Cheating Alerts</div>
            <div
              className="stat-value"
              style={{ color: cheatingAttempts.length > 0 ? 'var(--danger-text)' : 'var(--success-text)' }}
            >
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

      {activeTab !== 'attempts' && (
        <LiveAlertsPanel
          attempts={attempts}
          sharedQuizzes={sharedQuizzes}
          onReload={loadAdminData}
          onError={setError}
          onToast={showToast}
        />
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
          <span>Attempts &amp; Cheating Alerts ({cheatingAttempts.length})</span>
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
          className={`step-pill clickable ${activeTab === 'quizzes' ? 'active' : ''}`}
          onClick={() => setActiveTab('quizzes')}
        >
          <Link2 size={15} />
          <span>All Quiz URLs ({sharedQuizzes.length})</span>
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

      {/* Tab 1: Registered Users, Teacher Roles & Email Restrictions */}
      {activeTab === 'live' && (
        <LiveQuizzesTab
          sharedQuizzes={sharedQuizzes}
          attempts={attempts}
          onReload={loadAdminData}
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
          onReload={loadAdminData}
          onError={setError}
          onToast={showToast}
          canWarnResume
          initialAttemptId={focusedAttemptId}
          dismissedIds={dismissedIds}
          onDismissNotification={onDismissNotification}
        />
      )}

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

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${roleFilter === 'all' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setRoleFilter('all')}
            >
              All ({profiles.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${roleFilter === 'user' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setRoleFilter('user')}
            >
              <User size={13} />
              <span>Users / Students ({studentCount})</span>
            </button>
            <button
              type="button"
              className={`btn btn-sm ${roleFilter === 'teacher' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setRoleFilter('teacher')}
            >
              <GraduationCap size={13} />
              <span>Mentors / Teachers ({teacherCount})</span>
            </button>
            <button
              type="button"
              className={`btn btn-sm ${roleFilter === 'admin' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setRoleFilter('admin')}
            >
              <ShieldCheck size={13} />
              <span>Admins ({adminCount})</span>
            </button>
          </div>

          {isLoading ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted)' }}>
              <Loader2 size={16} className="spin" />
              <span>Loading registered users...</span>
            </div>
          ) : filteredProfiles.length === 0 ? (
            <p className="field-hint">No registered accounts match this filter.</p>
          ) : (
            <div className="admin-list">
              {filteredProfiles.map((p) => {
                const emailLower = (p.email || '').toLowerCase();
                const isRestricted = p.is_restricted || restrictedMap.has(emailLower);
                const isSelf = p.id === currentUser?.id;
                const isMentor = isMentorProfile(p);
                const roleLabel =
                  p.role === 'admin'
                    ? 'Admin'
                    : isMentor
                      ? 'Mentor / Teacher'
                      : 'User / Student';
                const emailPrefix =
                  p.role === 'admin'
                    ? 'Admin Email'
                    : isMentor
                      ? 'Mentor Email'
                      : 'Student Email';
                const roleBadgeClass =
                  p.role === 'admin'
                    ? 'badge-admin'
                    : isMentor
                      ? 'badge-mentor'
                      : 'badge-blue';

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
                            <span className={`badge ${roleBadgeClass}`}>
                              {p.role === 'admin' ? (
                                <ShieldCheck size={12} />
                              ) : isMentor ? (
                                <GraduationCap size={12} />
                              ) : (
                                <User size={12} />
                              )}
                              <span>{roleLabel}</span>
                            </span>
                            {isRestricted && <span className="badge badge-hard">Restricted</span>}
                            {!isRestricted && p.is_signed_in === false && (
                              <span className="badge badge-medium">Signed Out</span>
                            )}
                            {!isRestricted && p.is_signed_in !== false && (
                              <span className="badge badge-easy">Active</span>
                            )}
                          </div>
                          <div className="mono" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                            <strong>{emailPrefix}:</strong> {p.email} · Last seen {formatDateTime(p.last_seen_at)}
                          </div>
                        </div>
                      </div>

                      {!isSelf && (
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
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

      {/* Tab 2: Platform Attempts & Cheating Alerts */}
      {activeTab === 'attempts' && (
        <AttemptsMonitorTab
          attempts={attempts}
          sharedQuizzes={sharedQuizzes}
          onReload={loadAdminData}
          onError={setError}
          onToast={showToast}
          canWarnResume
          title="All Platform Student Attempts & Anti-Cheat Log"
        />
      )}

      {/* Tab 3: All Shared Quiz URLs */}
      {activeTab === 'quizzes' && (
        <SharedQuizzesTab
          sharedQuizzes={sharedQuizzes}
          onGoToGenerator={readOnlyMode ? null : onGoToGenerator}
          onReload={loadAdminData}
          onError={setError}
          onToast={showToast}
          title="All Published Student Quiz URLs"
          showCreator
        />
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
