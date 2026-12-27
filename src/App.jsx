import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Loader2, Lock, LogOut, ShieldAlert } from 'lucide-react';
import { Header } from './components/Header.jsx';
import { Stepper, STEP_ORDER } from './components/Stepper.jsx';
import { SettingsStep } from './components/SettingsStep.jsx';
import { RepoStep } from './components/RepoStep.jsx';
import { ModeStep } from './components/ModeStep.jsx';
import { LanguageStep } from './components/LanguageStep.jsx';
import { GenerateStep } from './components/GenerateStep.jsx';
import { QuizStep } from './components/QuizStep.jsx';
import { QuizStatsSidebar } from './components/QuizStatsSidebar.jsx';
import { ResultsStep } from './components/ResultsStep.jsx';
import { AuthStep } from './components/AuthStep.jsx';
import { AdminPortal } from './components/AdminPortal.jsx';
import { MentorDesk } from './components/MentorDesk.jsx';
import { MentorRequestScreen } from './components/MentorRequestScreen.jsx';
import { ShareQuizPanel } from './components/ShareQuizPanel.jsx';
import { AssignedQuizzesBanner } from './components/AssignedQuizzesBanner.jsx';
import { useQuizProctoring } from './hooks/useQuizProctoring.js';

import {
  appendRepoQuestionHistory,
  getInitialTheme,
  getRepoQuestionHistory,
  getStoredGeminiKey,
  getStoredGeminiModel,
  getStoredGithubToken,
  getStoredLanguage,
  removeGeminiKey,
  removeGithubToken,
  saveGeminiKey,
  saveGeminiModel,
  saveGithubToken,
  saveLanguage,
  saveTheme,
} from './utils/storage.js';
import { getFriendlyErrorMessage, AppError, ERROR_CODES } from './utils/errors.js';
import { t } from './utils/i18n.js';
import { parseGitHubRepoUrl } from './services/githubUrl.js';
import {
  fetchGitHubRateLimit,
  fetchRepoMetadata,
  fetchRepoTree,
  fetchRepositoryFiles,
} from './services/githubApi.js';
import { filterRepositoryTree } from './services/fileFilter.js';
import { buildProjectMap } from './services/projectMapper.js';
import { generateRepoQuiz } from './services/quizPipeline.js';
import {
  completeQuizAttempt,
  fetchAdminSharedQuizzes,
  fetchAllMentorRequests,
  fetchAllQuizAttempts,
  fetchAndSyncUserProfile,
  fetchAppSettings,
  fetchAssignedQuizzesForUser,
  fetchAttemptById,
  fetchSharedQuizById,
  fetchUserQuizAttempt,
  formatServerAttemptError,
  getAttemptReview,
  getAttemptState,
  getMyMentorStatus,
  getSupabase,
  isSupabaseConfigured,
  reportCheatingViolation,
  requestMentorAccess,
  setReadOnlyMode,
  signOutUser,
  startQuizAttempt,
  submitQuizAnswer,
  subscribeAdminUpdates,
  subscribeAppSettings,
  subscribeAttemptUpdates,
  subscribeMyMentorRequests,
} from './services/supabaseClient.js';
import {
  deriveNotifications,
  getUnreadCount,
  loadNotificationPrefs,
  playAlertBeep,
  saveNotificationPrefs,
} from './utils/notifications.js';
import {
  clearActiveAttemptSession,
  getFriendlyQuizError,
  loadActiveAttemptSession,
  saveActiveAttemptSession,
} from './utils/quizAccess.js';

function requestDocumentFullscreen() {
  if (typeof document === 'undefined') return null;
  const el = document.documentElement;
  if (!el) return null;
  if (typeof el.requestFullscreen === 'function') {
    return el.requestFullscreen();
  }
  if (typeof el.webkitRequestFullscreen === 'function') {
    return el.webkitRequestFullscreen();
  }
  return null;
}

function hasActiveFullscreen() {
  if (typeof document === 'undefined') return false;
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

function getInitialQuizParam() {
  try {
    return new URLSearchParams(window.location.search).get('quiz') || '';
  } catch {
    return '';
  }
}

export function App() {
  // Persistent user settings loaded from localStorage on startup
  const [geminiKey, setGeminiKey] = useState(() => getStoredGeminiKey());
  const [githubToken, setGithubToken] = useState(() => getStoredGithubToken());
  const [selectedModel, setSelectedModel] = useState(() => getStoredGeminiModel());
  const [theme, setTheme] = useState(() => getInitialTheme());
  const [language, setLanguage] = useState(() => getStoredLanguage());

  // Auth & Portal State
  const [configVersion, setConfigVersion] = useState(0);
  const [authLoading, setAuthLoading] = useState(() => isSupabaseConfigured());
  const [session, setSession] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [authError, setAuthError] = useState('');
  const [activePortal, setActivePortal] = useState('user');
  const [mentorGeneratorMode, setMentorGeneratorMode] = useState(false);
  const [focusedAttemptId, setFocusedAttemptId] = useState('');
  const [focusedMentorView, setFocusedMentorView] = useState('');
  const [focusedAdminTab, setFocusedAdminTab] = useState('');
  const [mentorStatus, setMentorStatus] = useState(null);
  const [mentorStatusLoading, setMentorStatusLoading] = useState(false);
  const [mentorStatusError, setMentorStatusError] = useState('');
  const [notifQuizzes, setNotifQuizzes] = useState([]);
  const [notifAttempts, setNotifAttempts] = useState([]);
  const [notifMentorRequests, setNotifMentorRequests] = useState([]);
  const [notifPrefs, setNotifPrefs] = useState({ lastSeenAt: 0, muted: false, dismissedIds: [] });
  const [notifToast, setNotifToast] = useState('');
  const seenCheatingIdsRef = useRef(new Set());
  const notifInitializedRef = useRef(false);
  const hasInteractedRef = useRef(false);
  const [guestMode, setGuestMode] = useState(false);
  const [readOnlyMode, setReadOnlyModeState] = useState(false);
  const [isTogglingReadOnly, setIsTogglingReadOnly] = useState(false);

  // Shared Proctored Quiz URL state (?quiz=...)
  const [pendingQuizId, setPendingQuizId] = useState(() => getInitialQuizParam());
  const [sharedQuizLoading, setSharedQuizLoading] = useState(false);
  const [sharedQuizError, setSharedQuizError] = useState('');
  const [activeSharedQuiz, setActiveSharedQuiz] = useState(null);
  const [activeAttemptId, setActiveAttemptId] = useState(null);
  const [proctorStarted, setProctorStarted] = useState(false);
  const [fullscreenError, setFullscreenError] = useState('');
  const [needsFullscreenResume, setNeedsFullscreenResume] = useState(false);
  const [terminatedViolation, setTerminatedViolation] = useState('');
  const [adminWarning, setAdminWarning] = useState('');
  const [answerError, setAnswerError] = useState('');
  const [isSubmittingAnswer, setIsSubmittingAnswer] = useState(false);
  const [serverResult, setServerResult] = useState(null);
  const [quizStartedAt, setQuizStartedAt] = useState(null);
  const [assignedQuizzes, setAssignedQuizzes] = useState([]);
  const finishingRef = useRef(false);

  // Automatically skip Settings on return visits when a Gemini key is already saved
  const [currentStep, setCurrentStep] = useState(() =>
    getStoredGeminiKey() ? 'repo' : 'settings'
  );

  // Quiz configuration state
  const [repoUrl, setRepoUrl] = useState('');
  const [mode, setMode] = useState('quick');
  const [customTotal, setCustomTotal] = useState(5);
  const [customCounts, setCustomCounts] = useState({ Easy: 2, Medium: 2, Hard: 1 });

  // Pipeline state
  const [isRunning, setIsRunning] = useState(false);
  const [generationError, setGenerationError] = useState('');
  const [projectMap, setProjectMap] = useState(null);
  const [progress, setProgress] = useState({
    stage: 'idle',
    filesFetched: 0,
    filesTotal: 0,
    currentPath: '',
    chunksDone: 0,
    chunksTotal: 0,
  });

  // Active Quiz state
  const [questions, setQuestions] = useState([]);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState('');
  const [submittedAnswers, setSubmittedAnswers] = useState({});

  const abortRef = useRef(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const refreshGitHubRateLimit = useCallback(async () => {
    try {
      await fetchGitHubRateLimit({ token: githubToken });
    } catch {
      // Ignore silent background rate limit refresh errors
    }
  }, [githubToken]);

  useEffect(() => {
    refreshGitHubRateLimit();
  }, [refreshGitHubRateLimit]);

  // Sync Supabase auth session and user profile
  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) {
      setAuthLoading(false);
      setSession(null);
      setUserProfile(null);
      return;
    }

    let cancelled = false;
    setAuthLoading(true);
    setAuthError('');

    const syncSession = async (nextSession) => {
      if (cancelled) return;
      setSession(nextSession);
      if (!nextSession?.user) {
        setUserProfile(null);
        setAuthLoading(false);
        return;
      }

      try {
        const profile = await fetchAndSyncUserProfile(nextSession.user);
        if (cancelled) return;
        setUserProfile(profile);
        const uid = nextSession.user.id;
        if (typeof window !== 'undefined' && uid) {
          window.localStorage.removeItem(`rd_mentor_unlocked_${uid}`);
        }
        const intent =
          typeof window !== 'undefined'
            ? window.localStorage.getItem('rd_user_portal_intent') ||
              window.sessionStorage.getItem('rd_user_portal_intent') ||
              ''
            : '';
        if (intent && typeof window !== 'undefined') {
          window.localStorage.removeItem('rd_user_portal_intent');
          window.sessionStorage.removeItem('rd_user_portal_intent');
        }
        const mentorGateKey = uid ? `rd_mentor_gate_${uid}` : '';
        const hasMentorGate =
          typeof window !== 'undefined' &&
          Boolean(mentorGateKey) &&
          window.sessionStorage.getItem(mentorGateKey) === '1';

        if (intent === 'mentor' && !pendingQuizId) {
          if (typeof window !== 'undefined' && mentorGateKey) {
            window.sessionStorage.setItem(mentorGateKey, '1');
          }
          setMentorGeneratorMode(false);
          setFocusedMentorView('');
          setFocusedAttemptId('');
          setActivePortal('mentor');
          setMentorStatusLoading(true);
          setMentorStatusError('');
          try {
            const st = await getMyMentorStatus();
            if (!cancelled) {
              if (!st || typeof st !== 'object') {
                setMentorStatus(null);
                setMentorStatusError('Could not verify mentor access. Please try again. / Mentor access verify nahi ho saka. Dubara try karein.');
              } else {
                setMentorStatus(st);
                if ((st.role === 'teacher' || st.latest_request?.status === 'approved') && !profile?.isTeacher) {
                  setUserProfile((prev) => (prev ? { ...prev, role: 'teacher', isTeacher: true } : prev));
                }
              }
            }
          } catch (err) {
            if (!cancelled) {
              setMentorStatus(null);
              setMentorStatusError(
                err?.message ||
                  'Could not verify mentor access. Please try again. / Mentor access verify nahi ho saka. Dubara try karein.'
              );
            }
          } finally {
            if (!cancelled) setMentorStatusLoading(false);
          }
        } else if ((intent === 'assigned' || intent === 'self') && !pendingQuizId) {
          if (typeof window !== 'undefined' && mentorGateKey) {
            window.sessionStorage.removeItem(mentorGateKey);
          }
          setActivePortal('user');
        } else if (profile?.isAdmin && !pendingQuizId) {
          setMentorGeneratorMode(false);
          setActivePortal('admin');
        } else if ((profile?.isTeacher || hasMentorGate) && !pendingQuizId) {
          setMentorGeneratorMode(false);
          setFocusedMentorView('');
          setFocusedAttemptId('');
          setActivePortal('mentor');
          setMentorStatusLoading(true);
          setMentorStatusError('');
          try {
            const st = await getMyMentorStatus();
            if (!cancelled) {
              if (!st || typeof st !== 'object') {
                setMentorStatus(null);
                setMentorStatusError('Could not verify mentor access. Please try again. / Mentor access verify nahi ho saka. Dubara try karein.');
              } else {
                setMentorStatus(st);
                if ((st.role === 'teacher' || st.latest_request?.status === 'approved') && !profile?.isTeacher) {
                  setUserProfile((prev) => (prev ? { ...prev, role: 'teacher', isTeacher: true } : prev));
                }
              }
            }
          } catch (err) {
            if (!cancelled) {
              setMentorStatus(null);
              setMentorStatusError(
                err?.message ||
                  'Could not verify mentor access. Please try again. / Mentor access verify nahi ho saka. Dubara try karein.'
              );
            }
          } finally {
            if (!cancelled) setMentorStatusLoading(false);
          }
        } else {
          setActivePortal('user');
        }
      } catch (err) {
        if (!cancelled) {
          setAuthError(err?.message || 'Failed to load user profile.');
        }
      } finally {
        if (!cancelled) {
          setAuthLoading(false);
        }
      }
    };

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (error && !cancelled) {
          setAuthError(error.message);
        }
        return syncSession(data?.session || null);
      })
      .catch((err) => {
        if (!cancelled) {
          setAuthError(err?.message || 'Auth initialization failed.');
          setAuthLoading(false);
        }
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      syncSession(nextSession || null);
    });

    return () => {
      cancelled = true;
      subscription?.unsubscribe();
    };
  }, [configVersion, pendingQuizId]);

  // Fetch & subscribe to global Read-Only Mode setting
  useEffect(() => {
    let cancelled = false;
    fetchAppSettings()
      .then((settings) => {
        if (!cancelled) {
          setReadOnlyModeState(Boolean(settings?.read_only_mode));
        }
      })
      .catch(() => {});

    const unsubscribe = subscribeAppSettings((settings) => {
      if (!cancelled && settings) {
        setReadOnlyModeState(Boolean(settings.read_only_mode));
      }
    });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [configVersion]);

  const openSharedQuiz = useCallback(
    async (quiz) => {
      if (!quiz || !session?.user) return;
      const studentEmail = (session.user.email || '').trim().toLowerCase();
      const allowedList = Array.isArray(quiz.assigned_emails)
        ? quiz.assigned_emails.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)
        : [];
      if (allowedList.length > 0 && !userProfile?.isAdmin && !allowedList.includes(studentEmail)) {
        setSharedQuizError(
          `This quiz link is assigned to specific student email(s). Your account (${session.user.email}) is not authorized.`
        );
        return;
      }

      const existingAttempt = await fetchUserQuizAttempt(quiz.id, session.user.id);
      const quizQuestions = Array.isArray(quiz.questions) ? quiz.questions : [];
      finishingRef.current = false;

      setActiveSharedQuiz(quiz);
      setQuestions(quizQuestions);
      setLanguage(quiz.language || 'en');
      setRepoUrl(quiz.repo_url || quiz.repo_full_name || '');
      setCurrentQuestionIndex(0);
      setSelectedOption('');
      setActivePortal('user');

      if (existingAttempt?.status === 'terminated_cheating' && !existingAttempt?.retake_allowed) {
        setActiveAttemptId(existingAttempt.id);
        setSubmittedAnswers(existingAttempt.answers || {});
        setTerminatedViolation(
          existingAttempt.violation_reason || 'Previous anti-cheat violation recorded'
        );
        setAdminWarning('');
        setAnswerError('');
        setServerResult(null);
        setNeedsFullscreenResume(false);
        setProctorStarted(true);
        setCurrentStep('quiz');
      } else if (existingAttempt?.status === 'terminated_cheating' && existingAttempt?.retake_allowed) {
        setActiveAttemptId(null);
        setSubmittedAnswers({});
        setTerminatedViolation('');
        setAdminWarning('');
        setAnswerError('');
        setServerResult(null);
        setNeedsFullscreenResume(false);
        setProctorStarted(!quiz.strict_proctoring);
        if (!quiz.strict_proctoring) {
          try {
            const started = await startQuizAttempt({ quizId: quiz.id, user: session.user });
            setActiveAttemptId(started?.id || null);
            setQuizStartedAt(started?.started_at ? new Date(started.started_at).getTime() : Date.now());
          } catch {
            // Continue cleanly
          }
        }
        setCurrentStep('quiz');
      } else if (existingAttempt?.status === 'completed') {
        setActiveAttemptId(existingAttempt.id);
        let reviewAttempt = existingAttempt;
        let reviewQuestions = Array.isArray(existingAttempt.questions_snapshot)
          ? existingAttempt.questions_snapshot
          : [];
        if (!reviewQuestions.some((item) => Boolean(item?.correctAnswer))) {
          try {
            const review = await getAttemptReview(existingAttempt.id);
            if (review?.attempt) reviewAttempt = review.attempt;
            if (Array.isArray(review?.questions) && review.questions.length > 0) {
              reviewQuestions = review.questions;
            }
          } catch {
            // Fallback to existing snapshot
          }
        }
        setSubmittedAnswers(reviewAttempt.answers || {});
        if (reviewQuestions.length > 0) {
          setQuestions(reviewQuestions);
        }
        setServerResult({
          score: reviewAttempt.score,
          totalQuestions: reviewAttempt.total_questions,
          retakeAllowed: Boolean(reviewAttempt.retake_allowed),
          retakeCount: reviewAttempt.retake_count || 0,
          violationReason: reviewAttempt.violation_reason || '',
          submittedByAdmin: reviewAttempt.resolution === 'submitted_by_admin',
          adminNote: reviewAttempt.admin_note || '',
        });
        setTerminatedViolation('');
        setAdminWarning('');
        setAnswerError('');
        setNeedsFullscreenResume(false);
        setProctorStarted(true);
        setCurrentStep('results');
      } else {
        setSubmittedAnswers(existingAttempt?.answers || {});
        setTerminatedViolation('');
        setAdminWarning(existingAttempt?.violation_reason || '');
        setAnswerError('');
        setServerResult(null);
        let resolvedAttemptId = existingAttempt?.id || null;
        if (!quiz.strict_proctoring && !resolvedAttemptId) {
          try {
            const started = await startQuizAttempt({
              quizId: quiz.id,
              user: session.user,
            });
            resolvedAttemptId = started?.id || null;
          } catch {
            // Continue cleanly
          }
        }
        setActiveAttemptId(resolvedAttemptId);
        const resumedStart = existingAttempt?.started_at ? new Date(existingAttempt.started_at).getTime() : null;
        const shouldStartNow = !quiz.strict_proctoring || Boolean(existingAttempt?.id);
        setProctorStarted(shouldStartNow);
        setNeedsFullscreenResume(Boolean(quiz.strict_proctoring && existingAttempt?.id && !hasActiveFullscreen()));
        if (shouldStartNow) {
          setQuizStartedAt(resumedStart || Date.now());
        }
        setCurrentStep('quiz');
      }
    },
    [session, userProfile]
  );

  // Load quizzes specifically assigned to this user's email
  const refreshAssignedQuizzes = useCallback(async () => {
    if (!session?.user || !userProfile || userProfile.blocked) {
      setAssignedQuizzes([]);
      return;
    }
    try {
      const list = await fetchAssignedQuizzesForUser(session.user.email, session.user.id);
      setAssignedQuizzes(list);
    } catch {
      // Ignore silent fetch errors
    }
  }, [session, userProfile]);

  useEffect(() => {
    refreshAssignedQuizzes();
  }, [refreshAssignedQuizzes]);

  // Load shared quiz if ?quiz=... URL parameter is present
  useEffect(() => {
    if (!pendingQuizId || !session?.user || !userProfile || userProfile.blocked) {
      return;
    }

    let cancelled = false;
    setSharedQuizLoading(true);
    setSharedQuizError('');
    setActivePortal('user');

    (async () => {
      try {
        const quiz = await fetchSharedQuizById(pendingQuizId);
        if (cancelled) return;
        if (!quiz || !quiz.is_active) {
          setSharedQuizError('This quiz URL is invalid, expired, or has been closed by the Instructor.');
          return;
        }
        await openSharedQuiz(quiz);
      } catch (err) {
        if (!cancelled) {
          setSharedQuizError(getFriendlyQuizError(err, language));
        }
      } finally {
        if (!cancelled) {
          setSharedQuizLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pendingQuizId, session, userProfile, openSharedQuiz]);

  const computeScore = useCallback(
    (ansMap) => questions.filter((q) => ansMap[q.id] === q.correctAnswer).length,
    [questions]
  );

  // 1-Strike Anti-Cheat Proctoring Handler
  const handleProctorViolation = useCallback(
    async (reason) => {
      setTerminatedViolation(reason);
      setAdminWarning('');
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen().catch(() => {});
        }
      } catch {
        // Ignore fullscreen exit errors
      }
      try {
        const saved = await reportCheatingViolation({
          attemptId: activeAttemptId,
          quizId: activeSharedQuiz?.id,
          user: session?.user,
          reason,
        });
        if (!activeAttemptId && saved?.id) {
          setActiveAttemptId(saved.id);
        }
        refreshAssignedQuizzes();
      } catch {
        // Violation stays enforced in local state even if network glitches
      }
    },
    [
      activeAttemptId,
      activeSharedQuiz,
      computeScore,
      questions,
      refreshAssignedQuizzes,
      session?.user,
      submittedAnswers,
      userProfile,
    ]
  );

  const isProctoredQuiz = Boolean(activeSharedQuiz?.strict_proctoring);
  const proctoringEnabled =
    activePortal === 'user' &&
    currentStep === 'quiz' &&
    isProctoredQuiz &&
    proctorStarted &&
    !needsFullscreenResume &&
    !terminatedViolation &&
    questions.length > 0 &&
    !(readOnlyMode && !userProfile?.isAdmin);

  useQuizProctoring({
    enabled: proctoringEnabled,
    requireFullscreenExitCheck: true,
    blockExternalClicks: true,
    onViolation: handleProctorViolation,
  });

  // Listen for Admin "Warn & Continue Quiz" OR "Submit for student" while student is on terminated screen
  useEffect(() => {
    if (
      activePortal !== 'user' ||
      currentStep !== 'quiz' ||
      !terminatedViolation ||
      !activeAttemptId
    ) {
      return undefined;
    }

    const applyAttemptUpdate = async (updated) => {
      if (!updated) return;
      if (updated.status === 'completed' && updated.resolution === 'submitted_by_admin') {
        try {
          const state = await getAttemptState(activeAttemptId);
          if (Array.isArray(state?.questions) && state.questions.length > 0) {
            setQuestions(state.questions);
          }
          const finalAttempt = state?.attempt || updated;
          setSubmittedAnswers(finalAttempt.answers || {});
          setServerResult({
            score: finalAttempt.score,
            totalQuestions: finalAttempt.total_questions,
            submittedByAdmin: true,
            adminNote: finalAttempt.admin_note || '',
          });
        } catch {
          setServerResult({
            score: updated.score,
            totalQuestions: updated.total_questions,
            submittedByAdmin: true,
            adminNote: updated.admin_note || '',
          });
        }
        setTerminatedViolation('');
        if (session?.user?.id) clearActiveAttemptSession(session.user.id);
        setCurrentStep('results');
        return;
      }
      if (updated.status !== 'in_progress') return;
      const limitMins = Number(updated.time_limit_minutes || activeSharedQuiz?.time_limit_minutes || 0);
      const startedMs = updated.started_at ? new Date(updated.started_at).getTime() : quizStartedAt;
      if (limitMins > 0 && startedMs && Date.now() >= startedMs + limitMins * 60_000) {
        return;
      }
      finishingRef.current = false;
      setTerminatedViolation('');
      setAdminWarning(
        updated.admin_note ||
          updated.violation_reason ||
          'Final Warning from Admin: Resume quiz without violations.'
      );
      if (startedMs) {
        setQuizStartedAt(startedMs);
      }
      if (updated.answers && typeof updated.answers === 'object') {
        setSubmittedAnswers(updated.answers);
      }
      setNeedsFullscreenResume(Boolean(activeSharedQuiz?.strict_proctoring && !hasActiveFullscreen()));
      setProctorStarted(true);
    };

    const unsubscribe = subscribeAttemptUpdates(activeAttemptId, (u) => {
      applyAttemptUpdate(u);
    });
    const pollId = setInterval(() => {
      fetchAttemptById(activeAttemptId).then(applyAttemptUpdate).catch(() => {});
    }, 10_000);

    return () => {
      unsubscribe();
      clearInterval(pollId);
    };
  }, [activePortal, currentStep, terminatedViolation, activeAttemptId, activeSharedQuiz, quizStartedAt, session?.user?.id]);

  // Restore active shared-quiz session pointer on refresh/reopen (no answers stored in localStorage)
  useEffect(() => {
    if (pendingQuizId || !session?.user?.id || !userProfile || userProfile.blocked || activeSharedQuiz) {
      return;
    }
    const saved = loadActiveAttemptSession(session.user.id);
    if (!saved?.attemptId) return;
    let cancelled = false;
    (async () => {
      try {
        const state = await getAttemptState(saved.attemptId);
        if (cancelled || !state?.attempt) return;
        const att = state.attempt;
        if (state.quiz) setActiveSharedQuiz(state.quiz);
        if (Array.isArray(state.questions) && state.questions.length > 0) {
          setQuestions(state.questions);
        }
        setActiveAttemptId(att.id);
        setSubmittedAnswers(att.answers || {});
        setCurrentQuestionIndex(Math.max(0, Number(saved.currentIndex) || 0));
        if (att.started_at) setQuizStartedAt(new Date(att.started_at).getTime());
        if (att.status === 'completed') {
          setServerResult({
            score: att.score,
            totalQuestions: att.total_questions,
            retakeAllowed: Boolean(att.retake_allowed),
            retakeCount: att.retake_count || 0,
            violationReason: att.violation_reason || '',
            submittedByAdmin: att.resolution === 'submitted_by_admin',
            adminNote: att.admin_note || '',
          });
          clearActiveAttemptSession(session.user.id);
          setCurrentStep('results');
        } else if (att.status === 'terminated_cheating') {
          setTerminatedViolation(att.violation_reason || 'Previous violation recorded');
          setProctorStarted(true);
          setCurrentStep('quiz');
        } else {
          setAdminWarning(att.admin_note || '');
          setNeedsFullscreenResume(Boolean(state.quiz?.strict_proctoring && !hasActiveFullscreen()));
          setProctorStarted(true);
          setCurrentStep('quiz');
        }
      } catch {
        clearActiveAttemptSession(session.user.id);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pendingQuizId, session?.user?.id, userProfile, activeSharedQuiz]);

  const handleStartProctoredQuiz = async () => {
    setFullscreenError('');
    const fsPromise = requestDocumentFullscreen();
    if (!fsPromise) {
      setFullscreenError(t(language, 'shared.fullscreenRequired'));
      return;
    }
    try {
      await fsPromise;
    } catch {
      setFullscreenError(t(language, 'shared.fullscreenRequired'));
      return;
    }

    let resolvedStartedMs = Date.now();
    try {
      if (!activeAttemptId && activeSharedQuiz && session?.user) {
        const attempt = await startQuizAttempt({
          quizId: activeSharedQuiz.id,
          user: session.user,
        });
        if (attempt?.id) {
          setActiveAttemptId(attempt.id);
          saveActiveAttemptSession(session.user.id, {
            attemptId: attempt.id,
            quizId: activeSharedQuiz.id,
            currentIndex: 0,
          });
        }
        if (attempt?.started_at) {
          resolvedStartedMs = new Date(attempt.started_at).getTime();
        }
      }
    } catch (err) {
      setSharedQuizError(getFriendlyQuizError(err, language));
      return;
    }

    finishingRef.current = false;
    setAdminWarning('');
    setNeedsFullscreenResume(false);
    setQuizStartedAt(resolvedStartedMs);
    setProctorStarted(true);
  };

  const handleEnterFullscreenResume = async () => {
    setFullscreenError('');
    const fsPromise = requestDocumentFullscreen();
    if (!fsPromise) {
      setFullscreenError(t(language, 'shared.fullscreenRequired'));
      return;
    }
    try {
      await fsPromise;
      setNeedsFullscreenResume(false);
    } catch {
      setFullscreenError(t(language, 'shared.fullscreenRequired'));
    }
  };

  const handleToggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    saveTheme(next);
  };

  const handleSelectLanguage = (nextLang) => {
    setLanguage(nextLang);
    saveLanguage(nextLang);
  };

  const handleSaveGeminiKey = (key) => {
    saveGeminiKey(key);
    setGeminiKey(key);
  };

  const handleRemoveGeminiKey = () => {
    removeGeminiKey();
    setGeminiKey('');
  };

  const handleSaveGithubToken = (token) => {
    saveGithubToken(token);
    setGithubToken(token);
  };

  const handleRemoveGithubToken = () => {
    removeGithubToken();
    setGithubToken('');
  };

  const handleSelectModel = (modelId) => {
    saveGeminiModel(modelId);
    setSelectedModel(modelId);
  };

  const handleSignOut = async () => {
    const uid = session?.user?.id || null;
    if (typeof window !== 'undefined' && uid) {
      window.sessionStorage.removeItem(`rd_mentor_gate_${uid}`);
      window.localStorage.removeItem(`rd_mentor_unlocked_${uid}`);
    }
    await signOutUser(uid);
    setSession(null);
    setUserProfile(null);
    setMentorStatus(null);
    setMentorStatusError('');
    setMentorStatusLoading(false);
    setGuestMode(false);
    setActivePortal('user');
  };

  const handleToggleReadOnlyMode = async (nextEnabled) => {
    setIsTogglingReadOnly(true);
    try {
      const updated = await setReadOnlyMode(nextEnabled, session?.user?.email || '');
      const nextState = Boolean(updated?.read_only_mode ?? nextEnabled);
      setReadOnlyModeState(nextState);
      if (nextState) {
        setActivePortal('admin');
      }
    } finally {
      setIsTogglingReadOnly(false);
    }
  };

  const clearSharedQuizUrlParam = () => {
    setPendingQuizId('');
    setActiveSharedQuiz(null);
    setActiveAttemptId(null);
    setTerminatedViolation('');
    setAdminWarning('');
    setAnswerError('');
    setServerResult(null);
    setProctorStarted(false);
    setSharedQuizError('');
    try {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('quiz');
      window.history.replaceState({}, '', cleanUrl.toString());
    } catch {
      // Ignore history errors
    }
  };

  const getDesiredCounts = () => {
    if (mode === 'quick') {
      return { Easy: 1, Medium: 1, Hard: 1 };
    }
    return {
      Easy: Number(customCounts.Easy) || 0,
      Medium: Number(customCounts.Medium) || 0,
      Hard: Number(customCounts.Hard) || 0,
    };
  };

  const startGeneration = async () => {
    if (!geminiKey) {
      setCurrentStep('settings');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setActiveSharedQuiz(null);
    setActiveAttemptId(null);
    setTerminatedViolation('');
    setAdminWarning('');
    setAnswerError('');
    setServerResult(null);
    setProctorStarted(false);
    setCurrentStep('generate');
    setIsRunning(true);
    setGenerationError('');
    setProjectMap(null);
    setQuestions([]);
    setCurrentQuestionIndex(0);
    setSelectedOption('');
    setSubmittedAnswers({});
    setProgress({
      stage: 'tree',
      filesFetched: 0,
      filesTotal: 0,
      currentPath: '',
      chunksDone: 0,
      chunksTotal: 0,
    });

    try {
      const parsedRepo = parseGitHubRepoUrl(repoUrl);
      const meta = await fetchRepoMetadata({
        owner: parsedRepo.owner,
        repo: parsedRepo.repo,
        token: githubToken,
        signal: controller.signal,
      });

      const resolvedBranch = parsedRepo.branch || meta.default_branch || 'main';
      const rawTree = await fetchRepoTree({
        owner: parsedRepo.owner,
        repo: parsedRepo.repo,
        branch: resolvedBranch,
        token: githubToken,
        signal: controller.signal,
      });

      setProgress((prev) => ({ ...prev, stage: 'filtering' }));
      const desiredCounts = getDesiredCounts();
      const totalWanted = desiredCounts.Easy + desiredCounts.Medium + desiredCounts.Hard;
      const adaptiveMaxFiles = Math.min(45, Math.max(18, totalWanted * 3));
      const filtered = filterRepositoryTree(rawTree, adaptiveMaxFiles);
      if (filtered.selectedFiles.length === 0) {
        throw new AppError(ERROR_CODES.EMPTY_REPO, 'No readable code/config/doc files found.');
      }

      setProgress((prev) => ({
        ...prev,
        stage: 'fetching',
        filesFetched: 0,
        filesTotal: filtered.selectedFiles.length,
      }));

      const downloaded = await fetchRepositoryFiles({
        owner: parsedRepo.owner,
        repo: parsedRepo.repo,
        branch: resolvedBranch,
        files: filtered.selectedFiles,
        isPrivate: Boolean(meta.private),
        token: githubToken,
        onProgress: ({ fetched, total, currentPath }) => {
          setProgress((prev) => ({
            ...prev,
            stage: 'fetching',
            filesFetched: fetched,
            filesTotal: total,
            currentPath,
          }));
        },
        signal: controller.signal,
      });

      if (downloaded.files.length === 0) {
        throw new AppError(ERROR_CODES.EMPTY_REPO, 'Could not download readable files from repository.');
      }

      setProgress((prev) => ({ ...prev, stage: 'mapping' }));
      const builtMap = buildProjectMap({
        repoInfo: {
          ...parsedRepo,
          branch: resolvedBranch,
          description: meta.description || '',
          private: Boolean(meta.private),
        },
        files: downloaded.files,
        excludedStats: filtered.excludedStats,
      });
      setProjectMap(builtMap);

      const previousQuestions = getRepoQuestionHistory(builtMap.repoInfo.fullName);

      const quizResult = await generateRepoQuiz({
        apiKey: geminiKey,
        preferredModel: selectedModel,
        projectMap: builtMap,
        counts: getDesiredCounts(),
        language,
        previousQuestions,
        onStageChange: (update) => {
          setProgress((prev) => ({
            ...prev,
            stage: update.stage,
            chunksDone: update.chunksDone ?? prev.chunksDone,
            chunksTotal: update.chunksTotal ?? prev.chunksTotal,
          }));
        },
        signal: controller.signal,
      });

      appendRepoQuestionHistory(builtMap.repoInfo.fullName, quizResult.questions);
      setQuestions(quizResult.questions);
      setQuizStartedAt(Date.now());
      setIsRunning(false);
      setCurrentStep('quiz');
    } catch (err) {
      setIsRunning(false);
      if (err?.code === ERROR_CODES.ABORTED || err?.name === 'AbortError') {
        setGenerationError(t(language, 'generate.cancelledMsg'));
      } else {
        setGenerationError(getFriendlyErrorMessage(err, language));
      }
    }
  };

  const handleCancelGeneration = () => {
    abortRef.current?.abort();
  };

  const finishCurrentQuiz = useCallback(
    async ({ timedOut = false } = {}) => {
      if (finishingRef.current) return;
      finishingRef.current = true;
      if (activeAttemptId) {
        try {
          const result = await completeQuizAttempt({ attemptId: activeAttemptId });
          if (Array.isArray(result?.questions) && result.questions.length > 0) {
            setQuestions(result.questions);
          }
          if (result?.attempt && typeof result.attempt.score === 'number') {
            setServerResult({
              score: result.attempt.score,
              totalQuestions: result.attempt.total_questions ?? questions.length,
              submittedByAdmin: result.attempt.resolution === 'submitted_by_admin',
              adminNote: result.attempt.admin_note || '',
            });
          }
          if (session?.user?.id) clearActiveAttemptSession(session.user.id);
          refreshAssignedQuizzes();
        } catch {
          // Ignore network glitches on result completion
        }
      }
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen().catch(() => {});
        }
      } catch {
        // Ignore fullscreen exit
      }
      setCurrentStep('results');
    },
    [activeAttemptId, questions.length, refreshAssignedQuizzes]
  );

  const handleSubmitAnswer = async () => {
    const q = questions[currentQuestionIndex];
    if (!q || !selectedOption) return;
    setAnswerError('');

    // Self Practice / locally generated quizzes stay 100% client-side
    if (!activeSharedQuiz || !activeAttemptId) {
      setSubmittedAnswers((prev) => ({
        ...prev,
        [q.id]: selectedOption,
      }));
      return;
    }

    setIsSubmittingAnswer(true);
    try {
      await submitQuizAnswer({
        attemptId: activeAttemptId,
        questionId: q.id,
        choice: selectedOption,
      });
      setSubmittedAnswers((prev) => ({
        ...prev,
        [q.id]: selectedOption,
      }));
    } catch (err) {
      const friendly = formatServerAttemptError(err, language);
      setAnswerError(friendly);
      if (/expired|time limit|finalized/i.test(err?.message || '')) {
        await finishCurrentQuiz({ timedOut: true });
      }
    } finally {
      setIsSubmittingAnswer(false);
    }
  };

  const handleNextQuestion = async () => {
    if (currentQuestionIndex < questions.length - 1) {
      const nextIdx = currentQuestionIndex + 1;
      const nextQ = questions[nextIdx];
      setCurrentQuestionIndex(nextIdx);
      setSelectedOption(submittedAnswers[nextQ?.id] || '');
    } else {
      await finishCurrentQuiz({ timedOut: false });
    }
  };

  const handleGenerateDifferentQuestionsForShare = useCallback(async () => {
    if (!geminiKey || !projectMap) {
      throw new Error('Generate a repository quiz first so RepoDigger can craft different questions from it.');
    }
    const repoKey = projectMap.repoInfo.fullName;
    const history = getRepoQuestionHistory(repoKey);
    const combinedPrevious = [
      ...history,
      ...questions.map((q) => ({ question: q.question, sourceFile: q.sourceFile })),
    ];
    const counts = mode === 'quick'
      ? { Easy: 1, Medium: 1, Hard: 1 }
      : {
          Easy: Number(customCounts.Easy) || 0,
          Medium: Number(customCounts.Medium) || 0,
          Hard: Number(customCounts.Hard) || 0,
        };
    const result = await generateRepoQuiz({
      apiKey: geminiKey,
      preferredModel: selectedModel,
      projectMap,
      counts,
      language,
      previousQuestions: combinedPrevious,
    });
    appendRepoQuestionHistory(repoKey, result.questions);
    return result.questions;
  }, [geminiKey, projectMap, questions, mode, customCounts, selectedModel, language]);

  const handleRetakeQuiz = async () => {
    if (activeSharedQuiz) {
      if (!serverResult?.retakeAllowed) return;
      finishingRef.current = false;
      setSubmittedAnswers({});
      setSelectedOption('');
      setCurrentQuestionIndex(0);
      setServerResult(null);
      setTerminatedViolation('');
      setAdminWarning('');
      setAnswerError('');
      setFullscreenError('');
      setNeedsFullscreenResume(false);
      setActiveAttemptId(null);
      if (activeSharedQuiz.strict_proctoring) {
        setProctorStarted(false);
        setCurrentStep('quiz');
        return;
      }
      try {
        const started = await startQuizAttempt({
          quizId: activeSharedQuiz.id,
          user: session?.user,
        });
        setActiveAttemptId(started?.id || null);
        setQuizStartedAt(started?.started_at ? new Date(started.started_at).getTime() : Date.now());
      } catch (err) {
        setSharedQuizError(getFriendlyQuizError(err, language));
        return;
      }
      setProctorStarted(true);
      setCurrentStep('quiz');
      return;
    }
    if (isProctoredQuiz) return;
    setSubmittedAnswers({});
    setSelectedOption('');
    setCurrentQuestionIndex(0);
    setQuizStartedAt(Date.now());
    setCurrentStep('quiz');
  };

  const handleGenerateNewQuiz = () => {
    clearSharedQuizUrlParam();
    setQuestions([]);
    setSubmittedAnswers({});
    setSelectedOption('');
    setCurrentQuestionIndex(0);
    setCurrentStep(geminiKey ? 'repo' : 'settings');
  };

  const maxReachableIndex = (() => {
    if (questions.length > 0 && Object.keys(submittedAnswers).length === questions.length) {
      return STEP_ORDER.indexOf('results');
    }
    if (questions.length > 0) return STEP_ORDER.indexOf('quiz');
    if (geminiKey && repoUrl.trim()) return STEP_ORDER.indexOf('language');
    if (geminiKey) return STEP_ORDER.indexOf('repo');
    return STEP_ORDER.indexOf('settings');
  })();

  const isAuthenticated = Boolean(session?.user && userProfile && !userProfile.blocked);
  const isGuestUser = guestMode && !session?.user;
  const canEnterApp = isAuthenticated || isGuestUser;
  const isAdmin = Boolean(userProfile?.isAdmin);
  const isTeacher = Boolean(userProfile?.isTeacher);
  const canMentor = isAdmin || isTeacher;
  const showQuizSidebar =
    canEnterApp &&
    !readOnlyMode &&
    activePortal === 'user' &&
    currentStep === 'quiz' &&
    !sharedQuizError;

  const effectivePortal =
    readOnlyMode && isAdmin
      ? 'admin'
      : isTeacher && !isAdmin && !pendingQuizId
        ? 'mentor'
        : activePortal;
  const lockNav = isRunning || proctoringEnabled;

  const handleBackToMentorHome = useCallback(() => {
    setMentorGeneratorMode(false);
    setFocusedMentorView('');
    setFocusedAttemptId('');
    setQuestions([]);
    setSubmittedAnswers({});
    setSelectedOption('');
    setCurrentQuestionIndex(0);
    setGenerationError('');
    setProjectMap(null);
    setCurrentStep(geminiKey ? 'repo' : 'settings');
  }, [geminiKey]);

  useEffect(() => {
    const markInteracted = () => {
      hasInteractedRef.current = true;
    };
    window.addEventListener('pointerdown', markInteracted, { once: true });
    window.addEventListener('keydown', markInteracted, { once: true });
    return () => {
      window.removeEventListener('pointerdown', markInteracted);
      window.removeEventListener('keydown', markInteracted);
    };
  }, []);

  useEffect(() => {
    if (!session?.user?.id) return;
    setNotifPrefs(loadNotificationPrefs(session.user.id));
    seenCheatingIdsRef.current = new Set();
    notifInitializedRef.current = false;
  }, [session?.user?.id]);

  const refreshMyMentorStatus = useCallback(async () => {
    if (!session?.user?.id || canMentor) return;
    setMentorStatusError('');
    try {
      const st = await getMyMentorStatus();
      if (!st || typeof st !== 'object') {
        setMentorStatusError(
          'Could not verify mentor access. Please try again. / Mentor access verify nahi ho saka. Dubara try karein.'
        );
        return;
      }
      setMentorStatus(st);
      if (st.role === 'teacher' || st.latest_request?.status === 'approved') {
        setUserProfile((prev) => (prev ? { ...prev, role: 'teacher', isTeacher: true } : prev));
      }
    } catch (err) {
      setMentorStatusError(
        err?.message ||
          'Could not verify mentor access. Please try again. / Mentor access verify nahi ho saka. Dubara try karein.'
      );
    }
  }, [session?.user?.id, canMentor]);

  const enterMentorGate = useCallback(async () => {
    if (!session?.user?.id) return;
    setActivePortal('mentor');
    setMentorStatusLoading(true);
    setMentorStatusError('');
    try {
      const st = await getMyMentorStatus();
      if (!st || typeof st !== 'object') {
        setMentorStatus(null);
        setMentorStatusError(
          'Could not verify mentor access. Please try again. / Mentor access verify nahi ho saka. Dubara try karein.'
        );
        return;
      }
      setMentorStatus(st);
      if (st.role === 'teacher' || st.latest_request?.status === 'approved') {
        setUserProfile((prev) => (prev ? { ...prev, role: 'teacher', isTeacher: true } : prev));
      }
    } catch (err) {
      setMentorStatus(null);
      setMentorStatusError(
        err?.message ||
          'Could not verify mentor access. Please try again. / Mentor access verify nahi ho saka. Dubara try karein.'
      );
    } finally {
      setMentorStatusLoading(false);
    }
  }, [session?.user?.id]);

  useEffect(() => {
    if (!isAuthenticated || effectivePortal !== 'mentor' || canMentor || !session?.user?.id) {
      return undefined;
    }
    refreshMyMentorStatus();
    const unsub = subscribeMyMentorRequests(session.user.id, () => {
      refreshMyMentorStatus();
    });
    const poll = setInterval(refreshMyMentorStatus, 15000);
    return () => {
      unsub();
      clearInterval(poll);
    };
  }, [isAuthenticated, effectivePortal, canMentor, session?.user?.id, refreshMyMentorStatus]);

  const refreshNotifications = useCallback(async () => {
    if (!isAuthenticated || !canMentor || !session?.user?.id) return;
    try {
      const [quizzes, mReqs] = await Promise.all([
        fetchAdminSharedQuizzes(isAdmin ? {} : { createdBy: session.user.id }),
        isAdmin ? fetchAllMentorRequests().catch(() => []) : Promise.resolve([]),
      ]);
      const quizIds = isAdmin ? null : quizzes.map((q) => q.id);
      const atts = await fetchAllQuizAttempts(isAdmin ? {} : { quizIds });
      setNotifQuizzes(quizzes);
      setNotifAttempts(atts);
      if (isAdmin) setNotifMentorRequests(mReqs);

      const currentCheating = atts.filter((a) => a.status === 'terminated_cheating');
      const currentPendingReqs = isAdmin ? mReqs.filter((r) => r.status === 'pending') : [];
      if (!notifInitializedRef.current) {
        currentCheating.forEach((a) => seenCheatingIdsRef.current.add(a.id));
        currentPendingReqs.forEach((r) => seenCheatingIdsRef.current.add(`mr:${r.id}`));
        notifInitializedRef.current = true;
      } else {
        for (const a of currentCheating) {
          if (!seenCheatingIdsRef.current.has(a.id)) {
            seenCheatingIdsRef.current.add(a.id);
            const msg = `Cheating detected: ${a.user_name || a.user_email} (${a.violation_reason || 'Violation'})`;
            setNotifToast(msg);
            setTimeout(() => setNotifToast(''), 5000);
            if (!notifPrefs.muted && hasInteractedRef.current) {
              playAlertBeep();
            }
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
              try {
                new Notification('RepoDigger Cheating Alert', { body: msg });
              } catch {
                // Ignore Notification errors
              }
            }
          }
        }
        for (const r of currentPendingReqs) {
          const mrKey = `mr:${r.id}`;
          if (!seenCheatingIdsRef.current.has(mrKey)) {
            seenCheatingIdsRef.current.add(mrKey);
            const msg = `New mentor request: ${r.full_name} (${r.email})`;
            setNotifToast(msg);
            setTimeout(() => setNotifToast(''), 5000);
            if (!notifPrefs.muted && hasInteractedRef.current) {
              playAlertBeep();
            }
          }
        }
      }
    } catch {
      // Ignore silent notification polling errors
    }
  }, [isAuthenticated, canMentor, isAdmin, session?.user?.id, notifPrefs.muted]);

  useEffect(() => {
    if (!isAuthenticated || !canMentor) return undefined;
    refreshNotifications();
    const unsub = subscribeAdminUpdates({
      onAttemptChange: () => {
        refreshNotifications();
      },
      onMentorRequestChange: () => {
        if (isAdmin) refreshNotifications();
      },
    });
    const poll = setInterval(refreshNotifications, 15000);
    return () => {
      unsub();
      clearInterval(poll);
    };
  }, [isAuthenticated, canMentor, isAdmin, refreshNotifications]);

  const notifications = useMemo(
    () =>
      deriveNotifications(
        notifAttempts,
        notifQuizzes,
        notifPrefs.dismissedIds,
        notifMentorRequests,
        isAdmin
      ),
    [notifAttempts, notifQuizzes, notifPrefs.dismissedIds, notifMentorRequests, isAdmin]
  );

  const unreadCount = useMemo(
    () => getUnreadCount(notifications, notifPrefs.lastSeenAt),
    [notifications, notifPrefs.lastSeenAt]
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.title = canMentor && unreadCount > 0 ? `(${unreadCount}) RepoDigger` : 'RepoDigger';
  }, [canMentor, unreadCount]);

  const handleToggleNotifMute = () => {
    if (!session?.user?.id) return;
    const next = { ...notifPrefs, muted: !notifPrefs.muted };
    setNotifPrefs(next);
    saveNotificationPrefs(session.user.id, next);
  };

  const handleMarkAllNotifRead = () => {
    if (!session?.user?.id) return;
    const next = { ...notifPrefs, lastSeenAt: Date.now() };
    setNotifPrefs(next);
    saveNotificationPrefs(session.user.id, next);
  };

  const handleDismissNotification = (attemptId) => {
    if (!session?.user?.id || !attemptId) return;
    if (notifPrefs.dismissedIds.includes(attemptId)) return;
    const next = { ...notifPrefs, dismissedIds: [...notifPrefs.dismissedIds, attemptId] };
    setNotifPrefs(next);
    saveNotificationPrefs(session.user.id, next);
  };

  const handleSelectNotification = (notif) => {
    if (!notif) return;
    if (notif.type === 'mentor_request' && isAdmin) {
      setFocusedAdminTab('mentor_requests');
      setMentorGeneratorMode(false);
      setActivePortal('admin');
      return;
    }
    if (!notif.attemptId) return;
    setFocusedAdminTab('');
    setFocusedAttemptId(notif.attemptId);
    setFocusedMentorView(notif.type === 'cheating' ? 'running' : 'history');
    setMentorGeneratorMode(false);
    setActivePortal(isAdmin ? 'admin' : 'mentor');
  };

  return (
    <div className="app-shell">
      <Header
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onOpenSettings={() => {
          if (!lockNav && !readOnlyMode) {
            if (isTeacher && !isAdmin) {
              setActivePortal('mentor');
              setMentorGeneratorMode(true);
              setCurrentStep('settings');
            } else {
              setActivePortal('user');
              setCurrentStep('settings');
            }
          }
        }}
        onLogoClick={() => {
          if (!lockNav) {
            if (readOnlyMode && isAdmin) {
              setActivePortal('admin');
              return;
            }
            if (isTeacher && !isAdmin) {
              handleBackToMentorHome();
              setActivePortal('mentor');
              return;
            }
            setMentorGeneratorMode(false);
            setActivePortal(isAdmin ? 'admin' : 'user');
            setCurrentStep(geminiKey ? 'repo' : 'settings');
          }
        }}
        user={isAuthenticated ? session.user : null}
        isGuest={isGuestUser}
        isAdmin={isAdmin}
        isTeacher={isTeacher}
        readOnlyMode={readOnlyMode}
        activePortal={effectivePortal}
        onSwitchPortal={(portal) => {
          if (lockNav || readOnlyMode) return;
          if (portal === 'admin' && isAdmin) {
            setMentorGeneratorMode(false);
            setActivePortal('admin');
          } else if (portal === 'mentor' && canMentor) {
            handleBackToMentorHome();
            setActivePortal('mentor');
          } else if (isAdmin) {
            setMentorGeneratorMode(false);
            setActivePortal('user');
          }
        }}
        notifications={notifications}
        unreadCount={unreadCount}
        notifMuted={notifPrefs.muted}
        onToggleNotifMute={handleToggleNotifMute}
        onMarkAllNotifRead={handleMarkAllNotifRead}
        onSelectNotification={handleSelectNotification}
        onDismissNotification={handleDismissNotification}
        onSignOut={session?.user ? handleSignOut : null}
        onExitGuest={
          isGuestUser
            ? () => {
                setGuestMode(false);
                setActivePortal('user');
              }
            : null
        }
        lockNavigation={lockNav}
      />

      <main className="app-main">
        <div className={`container ${showQuizSidebar ? 'container-wide' : ''}`}>
          {notifToast && (
            <div className="alert alert-danger" role="alert" style={{ marginBottom: '12px' }}>
              <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>{notifToast}</span>
            </div>
          )}
          {authLoading ? (
            <section className="card" style={{ maxWidth: '520px', margin: '24px auto', textAlign: 'center' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', color: 'var(--text-secondary)' }}>
                <Loader2 size={20} className="spin" />
                <span>Verifying Google session...</span>
              </div>
            </section>
          ) : !canEnterApp ? (
            <AuthStep
              authError={authError}
              blockedProfile={userProfile?.blocked ? userProfile : null}
              isSharedQuizPending={Boolean(pendingQuizId)}
              readOnlyMode={readOnlyMode}
              onSignOut={handleSignOut}
              onConfigSaved={() => setConfigVersion((v) => v + 1)}
              onStartSelfPractice={() => {
                if (readOnlyMode) return;
                setGuestMode(true);
                setActivePortal('user');
                setCurrentStep(geminiKey ? 'repo' : 'settings');
              }}
            />
          ) : readOnlyMode && !isAdmin ? (
            <section className="card" style={{ maxWidth: '580px', margin: '18px auto' }}>
              <div className="section-stack" style={{ textAlign: 'center', alignItems: 'center' }}>
                <div
                  style={{
                    width: '54px',
                    height: '54px',
                    borderRadius: '14px',
                    background: 'var(--danger-bg)',
                    color: 'var(--danger-accent)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    border: '1px solid var(--danger-border)',
                  }}
                >
                  <Lock size={26} />
                </div>

                <div>
                  <h2 className="card-title" style={{ marginBottom: '6px' }}>
                    Read-Only Mode Active
                  </h2>
                  <p className="card-subtitle">
                    Website is currently in <strong>Read-Only Mode</strong> enabled by Super Admin. User Portal and Mentor Desk are paused; only Super Admin is active.
                  </p>
                </div>

                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    if (session?.user) {
                      handleSignOut();
                    } else {
                      setGuestMode(false);
                    }
                  }}
                >
                  <LogOut size={16} />
                  <span>{session?.user ? 'Sign Out' : 'Back to Home'}</span>
                </button>
              </div>
            </section>
          ) : effectivePortal === 'admin' && isAdmin ? (
            <AdminPortal
              currentUser={session.user}
              readOnlyMode={readOnlyMode}
              onToggleReadOnlyMode={handleToggleReadOnlyMode}
              isTogglingReadOnly={isTogglingReadOnly}
              onRefreshGitHubLimit={refreshGitHubRateLimit}
              onOpenMentorDesk={() => {
                handleBackToMentorHome();
                setActivePortal('mentor');
              }}
              focusedAttemptId={focusedAttemptId}
              focusedTab={focusedAdminTab}
              dismissedIds={notifPrefs.dismissedIds}
              onDismissNotification={handleDismissNotification}
              onGoToGenerator={() => {
                if (readOnlyMode) return;
                clearSharedQuizUrlParam();
                setActivePortal('user');
                setCurrentStep(geminiKey ? 'repo' : 'settings');
              }}
            />
          ) : effectivePortal === 'mentor' && !canMentor ? (
            mentorStatusLoading ? (
              <section className="card" style={{ maxWidth: '520px', margin: '24px auto', textAlign: 'center' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', color: 'var(--text-secondary)' }}>
                  <Loader2 size={20} className="spin" />
                  <span>Verifying mentor access...</span>
                </div>
              </section>
            ) : mentorStatusError ? (
              <section className="card section-stack" style={{ maxWidth: '560px', margin: '24px auto' }}>
                <div className="alert alert-danger" role="alert">
                  <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
                  <span>{mentorStatusError}</span>
                </div>
                <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      if (typeof window !== 'undefined' && session?.user?.id) {
                        window.sessionStorage.removeItem(`rd_mentor_gate_${session.user.id}`);
                      }
                      setMentorStatusError('');
                      setActivePortal('user');
                    }}
                  >
                    Back
                  </button>
                  <button type="button" className="btn btn-primary btn-sm" onClick={enterMentorGate}>
                    Retry
                  </button>
                </div>
              </section>
            ) : (
              <MentorRequestScreen
                language={language}
                user={session?.user}
                mentorStatus={mentorStatus}
                onSubmitRequest={async (cleaned) => {
                  const created = await requestMentorAccess(cleaned);
                  setMentorStatus({ role: 'user', latest_request: created });
                }}
                onRefreshStatus={refreshMyMentorStatus}
                onOpenMentorHome={() => {
                  setUserProfile((prev) => (prev ? { ...prev, role: 'teacher', isTeacher: true } : prev));
                }}
                onSignOut={handleSignOut}
              />
            )
          ) : effectivePortal === 'mentor' && canMentor ? (
            mentorGeneratorMode && !isAdmin ? (
              <section className="section-stack">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleBackToMentorHome}
                  >
                    <ArrowLeft size={14} />
                    <span>{t(language, 'mentorDesk.backToDesk')}</span>
                  </button>
                </div>

                <Stepper
                  currentStep={currentStep === 'quiz' || currentStep === 'results' ? 'results' : currentStep}
                  maxReachableIndex={maxReachableIndex}
                  onSelectStep={(step) => {
                    if (!lockNav && step !== 'quiz' && step !== 'results') setCurrentStep(step);
                  }}
                  language="en"
                />

                {currentStep === 'settings' && (
                  <SettingsStep
                    language="en"
                    geminiKey={geminiKey}
                    githubToken={githubToken}
                    selectedModel={selectedModel}
                    onSaveGeminiKey={handleSaveGeminiKey}
                    onRemoveGeminiKey={handleRemoveGeminiKey}
                    onSaveGithubToken={handleSaveGithubToken}
                    onRemoveGithubToken={handleRemoveGithubToken}
                    onSelectModel={handleSelectModel}
                    onContinue={() => setCurrentStep('repo')}
                  />
                )}

                {currentStep === 'repo' && (
                  <RepoStep
                    language="en"
                    repoUrl={repoUrl}
                    onChangeRepoUrl={setRepoUrl}
                    githubToken={githubToken}
                    onGoSettings={() => setCurrentStep('settings')}
                    onBack={() => setCurrentStep('settings')}
                    onContinue={() => setCurrentStep('mode')}
                  />
                )}

                {currentStep === 'mode' && (
                  <ModeStep
                    language="en"
                    mode={mode}
                    customTotal={customTotal}
                    customCounts={customCounts}
                    onSelectMode={setMode}
                    onChangeCustomTotal={setCustomTotal}
                    onChangeCustomCounts={setCustomCounts}
                    onBack={() => setCurrentStep('repo')}
                    onContinue={() => setCurrentStep('language')}
                  />
                )}

                {currentStep === 'language' && (
                  <LanguageStep
                    language={language}
                    onSelectLanguage={handleSelectLanguage}
                    onBack={() => setCurrentStep('mode')}
                    onGenerate={startGeneration}
                  />
                )}

                {currentStep === 'generate' && (
                  <GenerateStep
                    language={language}
                    progress={progress}
                    error={generationError}
                    isRunning={isRunning}
                    onCancel={handleCancelGeneration}
                    onRetry={startGeneration}
                    onGoSettings={() => setCurrentStep('settings')}
                    onGoRepo={() => setCurrentStep('repo')}
                  />
                )}

                {(currentStep === 'quiz' || currentStep === 'results') && (
                  <ResultsStep
                    language={language}
                    repoFullName={projectMap?.repoInfo?.fullName || repoUrl}
                    repoUrl={projectMap?.repoInfo?.canonicalUrl || repoUrl}
                    questions={questions}
                    submittedAnswers={submittedAnswers}
                    onRetakeQuiz={() => {}}
                    onGenerateNewQuiz={handleBackToMentorHome}
                    isMentorMode
                    onBackToMentorHome={handleBackToMentorHome}
                    onQuizShared={() => refreshNotifications()}
                    isAdmin={canMentor}
                    user={session?.user || null}
                    onGenerateDifferentQuestions={
                      projectMap ? handleGenerateDifferentQuestionsForShare : null
                    }
                  />
                )}
              </section>
            ) : (
              <MentorDesk
                currentUser={session.user}
                focusedAttemptId={focusedAttemptId}
                focusedView={focusedMentorView}
                dismissedIds={notifPrefs.dismissedIds}
                onDismissNotification={handleDismissNotification}
                onGoToGenerator={(prefillRepoUrl = '') => {
                  clearSharedQuizUrlParam();
                  if (typeof prefillRepoUrl === 'string' && prefillRepoUrl.trim()) {
                    setRepoUrl(prefillRepoUrl.trim());
                    setCurrentStep(geminiKey ? 'mode' : 'settings');
                  } else {
                    setCurrentStep(geminiKey ? 'repo' : 'settings');
                  }
                  if (isAdmin) {
                    setActivePortal('user');
                  } else {
                    setMentorGeneratorMode(true);
                  }
                }}
              />
            )
          ) : sharedQuizLoading ? (
            <section className="card" style={{ maxWidth: '520px', margin: '24px auto', textAlign: 'center' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', color: 'var(--text-secondary)' }}>
                <Loader2 size={20} className="spin" />
                <span>Loading assigned quiz...</span>
              </div>
            </section>
          ) : sharedQuizError ? (
            <section className="card" style={{ maxWidth: '580px', margin: '24px auto' }}>
              <div className="section-stack">
                <div className="alert alert-danger" role="alert">
                  <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
                  <span>{sharedQuizError}</span>
                </div>
                {session?.user?.email && (
                  <p className="field-hint" style={{ margin: 0 }}>
                    {t(language, 'shared.signedInAsLabel')}: <strong className="mono">{session.user.email}</strong>
                  </p>
                )}
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-primary" onClick={handleGenerateNewQuiz}>
                    Go to User Portal
                  </button>
                  {session?.user && (
                    <button type="button" className="btn btn-secondary" onClick={handleSignOut}>
                      {t(language, 'shared.switchAccountBtn')}
                    </button>
                  )}
                </div>
              </div>
            </section>
          ) : (
            <>
              {!activeSharedQuiz && (!isTeacher || isAdmin) && (currentStep === 'settings' || currentStep === 'repo') && (
                <AssignedQuizzesBanner
                  quizzes={assignedQuizzes}
                  onStartAssignedQuiz={openSharedQuiz}
                />
              )}

              {!activeSharedQuiz && (
                <Stepper
                  currentStep={currentStep}
                  maxReachableIndex={maxReachableIndex}
                  onSelectStep={(step) => {
                    if (!lockNav) setCurrentStep(step);
                  }}
                  language="en"
                />
              )}

              {currentStep === 'settings' && (
                <SettingsStep
                  language="en"
                  geminiKey={geminiKey}
                  githubToken={githubToken}
                  selectedModel={selectedModel}
                  onSaveGeminiKey={handleSaveGeminiKey}
                  onRemoveGeminiKey={handleRemoveGeminiKey}
                  onSaveGithubToken={handleSaveGithubToken}
                  onRemoveGithubToken={handleRemoveGithubToken}
                  onSelectModel={handleSelectModel}
                  onContinue={() => setCurrentStep('repo')}
                />
              )}

              {currentStep === 'repo' && (
                <RepoStep
                  language="en"
                  repoUrl={repoUrl}
                  onChangeRepoUrl={setRepoUrl}
                  githubToken={githubToken}
                  onGoSettings={() => setCurrentStep('settings')}
                  onBack={() => setCurrentStep('settings')}
                  onContinue={() => setCurrentStep('mode')}
                />
              )}

              {currentStep === 'mode' && (
                <ModeStep
                  language="en"
                  mode={mode}
                  customTotal={customTotal}
                  customCounts={customCounts}
                  onSelectMode={setMode}
                  onChangeCustomTotal={setCustomTotal}
                  onChangeCustomCounts={setCustomCounts}
                  onBack={() => setCurrentStep('repo')}
                  onContinue={() => setCurrentStep('language')}
                />
              )}

              {currentStep === 'language' && (
                <LanguageStep
                  language={language}
                  onSelectLanguage={handleSelectLanguage}
                  onBack={() => setCurrentStep('mode')}
                  onGenerate={startGeneration}
                />
              )}

              {currentStep === 'generate' && (
                <GenerateStep
                  language={language}
                  progress={progress}
                  error={generationError}
                  isRunning={isRunning}
                  onCancel={handleCancelGeneration}
                  onRetry={startGeneration}
                  onGoSettings={() => setCurrentStep('settings')}
                  onGoRepo={() => setCurrentStep('repo')}
                />
              )}

              {currentStep === 'quiz' && (
                <div className="quiz-layout-grid">
                  <QuizStep
                    language={language}
                    questions={questions}
                    currentIndex={currentQuestionIndex}
                    selectedOption={selectedOption}
                    submittedAnswers={submittedAnswers}
                    onSelectOption={setSelectedOption}
                    onSubmitAnswer={handleSubmitAnswer}
                    onNext={handleNextQuestion}
                    onFinishQuiz={() => finishCurrentQuiz({ timedOut: false })}
                    onExitQuiz={handleGenerateNewQuiz}
                    isProctored={isProctoredQuiz}
                    isSharedQuiz={Boolean(activeSharedQuiz)}
                    proctorStarted={proctorStarted}
                    onStartProctoredQuiz={handleStartProctoredQuiz}
                    fullscreenError={fullscreenError}
                    needsFullscreenResume={needsFullscreenResume}
                    onEnterFullscreenResume={handleEnterFullscreenResume}
                    terminatedViolation={terminatedViolation}
                    adminWarning={adminWarning}
                    answerError={answerError}
                    isSubmittingAnswer={isSubmittingAnswer}
                    quizTitle={activeSharedQuiz?.title || ''}
                    repoFullName={
                      activeSharedQuiz?.repo_full_name || projectMap?.repoInfo?.fullName || repoUrl
                    }
                    repoUrl={
                      activeSharedQuiz?.repo_url || projectMap?.repoInfo?.canonicalUrl || repoUrl
                    }
                    createdByEmail={activeSharedQuiz?.created_by_email || ''}
                    timeLimitMinutes={activeSharedQuiz?.time_limit_minutes || null}
                    isAdmin={canMentor}
                    user={session?.user || null}
                    onGenerateDifferentQuestions={
                      projectMap ? handleGenerateDifferentQuestionsForShare : null
                    }
                  />

                  <QuizStatsSidebar
                    questions={questions}
                    submittedAnswers={submittedAnswers}
                    isProctored={isProctoredQuiz}
                    isSharedQuiz={Boolean(activeSharedQuiz)}
                    isTerminated={Boolean(terminatedViolation)}
                    violationsCount={terminatedViolation ? 1 : 0}
                    quizStartedAt={quizStartedAt}
                    timeLimitMinutes={activeSharedQuiz?.time_limit_minutes || null}
                    onTimeExpired={
                      activeSharedQuiz?.time_limit_minutes && proctorStarted && !terminatedViolation
                        ? () => finishCurrentQuiz({ timedOut: true })
                        : null
                    }
                    onRefreshGitHubLimit={refreshGitHubRateLimit}
                  />
                </div>
              )}

              {currentStep === 'results' && (
                <ResultsStep
                  language={language}
                  repoFullName={
                    activeSharedQuiz?.repo_full_name || projectMap?.repoInfo?.fullName || repoUrl
                  }
                  repoUrl={
                    activeSharedQuiz?.repo_url || projectMap?.repoInfo?.canonicalUrl || repoUrl
                  }
                  questions={questions}
                  submittedAnswers={submittedAnswers}
                  serverScore={serverResult?.score ?? null}
                  serverTotal={serverResult?.totalQuestions ?? null}
                  submittedByAdmin={Boolean(serverResult?.submittedByAdmin)}
                  adminNote={serverResult?.adminNote || ''}
                  onRetakeQuiz={handleRetakeQuiz}
                  onGenerateNewQuiz={handleGenerateNewQuiz}
                  isProctored={isProctoredQuiz}
                  isSharedQuiz={Boolean(activeSharedQuiz)}
                  retakeAllowed={Boolean(serverResult?.retakeAllowed)}
                  quizTitle={activeSharedQuiz?.title || ''}
                  studentName={session?.user?.user_metadata?.full_name || ''}
                  studentEmail={session?.user?.email || ''}
                  violationReason={serverResult?.violationReason || ''}
                  retakeCount={serverResult?.retakeCount || 0}
                  isAdmin={canMentor}
                  user={session?.user || null}
                  onGenerateDifferentQuestions={
                    projectMap ? handleGenerateDifferentQuestionsForShare : null
                  }
                />
              )}
            </>
          )}
        </div>
      </main>

      <footer className="app-footer">
        <div className="container">
          Developed by{' '}
          <a
            href="https://rehankhansahu.github.io/muhammad-rehan-portfolio/"
            target="_blank"
            rel="noopener noreferrer"
            className="footer-link"
          >
            Muhammad Rehan
          </a>
        </div>
      </footer>
    </div>
  );
}

export default App;
