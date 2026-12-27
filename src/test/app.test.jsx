import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../App.jsx';
import { QuizStep } from '../components/QuizStep.jsx';
import { QuizStatsSidebar } from '../components/QuizStatsSidebar.jsx';
import { ResultsStep } from '../components/ResultsStep.jsx';
import { ShareQuizPanel } from '../components/ShareQuizPanel.jsx';
import { ErrorBoundary } from '../components/ErrorBoundary.jsx';
import {
  AttemptsMonitorTab,
  LiveAlertsPanel,
  LiveQuizzesTab,
  QuizHistoryTab,
} from '../components/QuizManagementPanels.jsx';
import { buildAttemptReportText } from '../components/AdminPortal.jsx';
import { MentorRequestScreen } from '../components/MentorRequestScreen.jsx';
import { validateMentorRequestInput } from '../utils/mentorValidation.js';
import {
  getFriendlyQuizError,
  getRemainingAttemptMs,
  parseAndValidateEmails,
  parseQuizServerError,
  validateScheduleWindow,
} from '../utils/quizAccess.js';
import { STORAGE_KEYS } from '../utils/storage.js';
import { resetSessionApiStats, updateGitHubRateLimitFromHeaders } from '../utils/apiStats.js';

const mockSupabaseState = {
  configured: true,
  session: null,
  profile: null,
  allProfiles: [],
  restrictedEmails: [],
  sharedQuizzes: [],
  assignedQuizzes: [],
  attempts: [],
  mentorRequests: [],
  myMentorStatus: { role: 'user', latest_request: null },
  sharedQuizById: null,
  existingAttempt: null,
  readOnlyMode: false,
};

const requestMentorAccessMock = vi.fn(async ({ fullName, institution, reason }) => {
  const row = {
    id: 'mr_new_1',
    user_id: mockSupabaseState.session?.user?.id || 'u1',
    email: mockSupabaseState.session?.user?.email || 'user@test.com',
    full_name: fullName,
    institution,
    reason,
    status: 'pending',
    created_at: new Date().toISOString(),
  };
  mockSupabaseState.myMentorStatus = { role: 'user', latest_request: row };
  return row;
});

const getMyMentorStatusMock = vi.fn(async () => mockSupabaseState.myMentorStatus);

const adminDecideMentorRequestMock = vi.fn(async (requestId, approve, note) => {
  const found = mockSupabaseState.mentorRequests.find((r) => r.id === requestId);
  if (found) {
    found.status = approve ? 'approved' : 'rejected';
    found.admin_note = note || '';
    found.decided_by = 'sir@gmail.com';
    found.decided_at = new Date().toISOString();
  }
  return found || null;
});

const adminRevokeMentorMock = vi.fn(async (userId) => {
  const found = mockSupabaseState.allProfiles.find((p) => p.id === userId);
  if (found) found.role = 'user';
  return found || null;
});

const signInWithGoogleMock = vi.fn(async () => 'https://accounts.google.com/o/oauth2/auth');

const createSharedQuizMock = vi.fn(async (payload) => ({
  quiz: { id: 'qz_demo123', ...payload },
  shareUrl: 'https://example.com/?quiz=qz_demo123',
}));

const deleteQuizAttemptMock = vi.fn(async (attemptId) => {
  mockSupabaseState.attempts = mockSupabaseState.attempts.filter((a) => a.id !== attemptId);
});

const adminSubmitAttemptMock = vi.fn(async (attemptId, note) => {
  const found = mockSupabaseState.attempts.find((a) => a.id === attemptId);
  if (found) {
    found.status = 'completed';
    found.resolution = 'submitted_by_admin';
    found.admin_note = note || '';
  }
  return found || null;
});

const adminAllowRetakeMock = vi.fn(async (attemptId, note) => {
  const found = mockSupabaseState.attempts.find((a) => a.id === attemptId);
  if (found) {
    found.retake_allowed = true;
    found.admin_note = note || '';
  }
  return found || { id: attemptId, retake_allowed: true };
});

const getAttemptReviewMock = vi.fn(async (attemptId) => {
  const found = mockSupabaseState.attempts.find((a) => a.id === attemptId) || null;
  return found ? { attempt: found, questions: found.questions_snapshot || [] } : null;
});

const warnAndContinueAttemptMock = vi.fn(async (attemptId, { warningMessage, note } = {}) => {
  const found = mockSupabaseState.attempts.find((a) => a.id === attemptId);
  if (found) {
    found.status = 'in_progress';
    found.completed_at = null;
    found.violation_reason = note || warningMessage || 'Admin Warning';
  }
  return found || null;
});

const completeQuizAttemptMock = vi.fn(async () => ({
  attempt: { id: 'att_1', status: 'completed', score: 1, total_questions: 1, timed_out: false },
  questions: [],
}));

const submitQuizAnswerMock = vi.fn(async () => ({
  saved: true,
  answered_count: 1,
  total: 1,
}));

const reportCheatingViolationMock = vi.fn(async (payload) => ({
  id: 'att_viol_1',
  status: 'terminated_cheating',
  ...payload,
}));

const startQuizAttemptMock = vi.fn(async () => ({
  id: 'att_1',
  status: 'in_progress',
}));

const restrictEmailMock = vi.fn(async ({ email, reason }) => {
  mockSupabaseState.restrictedEmails.push({ email, reason });
});

const setUserActiveStatusMock = vi.fn(async (userId, isActive) => {
  const found = mockSupabaseState.allProfiles.find((p) => p.id === userId);
  if (found) found.is_active = isActive;
  return found;
});

const setUserRoleMock = vi.fn(async (userId, role) => {
  const found = mockSupabaseState.allProfiles.find((p) => p.id === userId);
  if (found) found.role = role;
  return found;
});

vi.mock('../services/supabaseClient.js', () => ({
  isSupabaseConfigured: () => mockSupabaseState.configured,
  getSupabaseConfig: () => ({
    url: mockSupabaseState.configured ? 'https://demo.supabase.co' : '',
    anonKey: mockSupabaseState.configured ? 'anon-key' : '',
    adminEmailsRaw: 'sir@gmail.com',
    adminEmails: ['sir@gmail.com'],
    fromEnv: false,
  }),
  saveSupabaseConfig: vi.fn(() => {
    mockSupabaseState.configured = true;
    return true;
  }),
  clearSupabaseConfig: vi.fn(),
  getSupabase: () =>
    mockSupabaseState.configured
      ? {
          auth: {
            getSession: async () => ({ data: { session: mockSupabaseState.session }, error: null }),
            onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
          },
        }
      : null,
  signInWithGoogle: (...args) => signInWithGoogleMock(...args),
  signOutUser: vi.fn(async () => {
    mockSupabaseState.session = null;
    mockSupabaseState.profile = null;
  }),
  fetchAndSyncUserProfile: vi.fn(async () => mockSupabaseState.profile),
  fetchAllProfiles: vi.fn(async () => mockSupabaseState.allProfiles),
  setUserActiveStatus: (...args) => setUserActiveStatusMock(...args),
  setUserRole: (...args) => setUserRoleMock(...args),
  fetchRestrictedEmails: vi.fn(async () => mockSupabaseState.restrictedEmails),
  restrictEmail: (...args) => restrictEmailMock(...args),
  unrestrictEmail: vi.fn(),
  buildSharedQuizUrl: (id) => `https://example.com/?quiz=${id}`,
  createSharedQuiz: (...args) => createSharedQuizMock(...args),
  fetchAssignedQuizzesForUser: vi.fn(async () => mockSupabaseState.assignedQuizzes),
  fetchSharedQuizById: vi.fn(async () => mockSupabaseState.sharedQuizById),
  fetchAdminSharedQuizzes: vi.fn(async () => mockSupabaseState.sharedQuizzes),
  toggleSharedQuizActive: vi.fn(),
  deleteSharedQuiz: vi.fn(),
  fetchUserQuizAttempt: vi.fn(async () => mockSupabaseState.existingAttempt),
  startQuizAttempt: (...args) => startQuizAttemptMock(...args),
  submitQuizAnswer: (...args) => submitQuizAnswerMock(...args),
  completeQuizAttempt: (...args) => completeQuizAttemptMock(...args),
  formatServerAttemptError: (err, lang = 'en') => {
    const msg = (err?.message || '').toLowerCase();
    const isHi = lang === 'hinglish';
    if (msg.includes('expired') || msg.includes('time limit')) {
      return isHi
        ? 'Quiz ka waqt khatam ho gaya hai. Aapka attempt ab submit kiya ja raha hai.'
        : 'Your quiz time limit has expired. Finalizing your attempt now.';
    }
    if (msg.includes('already answered')) {
      return isHi ? 'Ye sawal pehle hi submit ho chuka hai.' : 'This question has already been answered.';
    }
    return err?.message || 'Error';
  },
  reportCheatingViolation: (...args) => reportCheatingViolationMock(...args),
  deleteQuizAttempt: (...args) => deleteQuizAttemptMock(...args),
  fetchAttemptById: vi.fn(async (attemptId) => mockSupabaseState.attempts.find((a) => a.id === attemptId) || null),
  getAttemptState: vi.fn(async (attemptId) => {
    const attempt = mockSupabaseState.attempts.find((a) => a.id === attemptId) || null;
    return attempt ? { attempt, questions: [], quiz: null, deadline: null } : null;
  }),
  adminSubmitAttempt: (...args) => adminSubmitAttemptMock(...args),
  adminAllowRetake: (...args) => adminAllowRetakeMock(...args),
  getAttemptReview: (...args) => getAttemptReviewMock(...args),
  warnAndContinueAttempt: (...args) => warnAndContinueAttemptMock(...args),
  subscribeAttemptUpdates: vi.fn(() => () => {}),
  fetchAllQuizAttempts: vi.fn(async () => mockSupabaseState.attempts),
  subscribeAdminUpdates: vi.fn(() => () => {}),
  requestMentorAccess: (...args) => requestMentorAccessMock(...args),
  getMyMentorStatus: (...args) => getMyMentorStatusMock(...args),
  fetchAllMentorRequests: vi.fn(async () => mockSupabaseState.mentorRequests),
  adminDecideMentorRequest: (...args) => adminDecideMentorRequestMock(...args),
  adminRevokeMentor: (...args) => adminRevokeMentorMock(...args),
  subscribeMyMentorRequests: vi.fn(() => () => {}),
  fetchAppSettings: vi.fn(async () => ({ read_only_mode: mockSupabaseState.readOnlyMode })),
  setReadOnlyMode: vi.fn(async (enabled) => {
    mockSupabaseState.readOnlyMode = Boolean(enabled);
    return { id: 'global', read_only_mode: mockSupabaseState.readOnlyMode };
  }),
  subscribeAppSettings: vi.fn(() => () => {}),
}));

describe('Auth, User Portal, Admin Portal, and Proctoring', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.className = '';
    window.history.replaceState({}, '', '/');
    resetSessionApiStats();

    mockSupabaseState.configured = true;
    mockSupabaseState.session = {
      user: { id: 'u1', email: 'student@gmail.com', user_metadata: { full_name: 'Ali Student' } },
    };
    mockSupabaseState.profile = {
      id: 'u1',
      email: 'student@gmail.com',
      full_name: 'Ali Student',
      role: 'user',
      is_active: true,
      is_restricted: false,
      isAdmin: false,
      blocked: false,
    };
    mockSupabaseState.allProfiles = [];
    mockSupabaseState.restrictedEmails = [];
    mockSupabaseState.sharedQuizzes = [];
    mockSupabaseState.assignedQuizzes = [];
    mockSupabaseState.attempts = [];
    mockSupabaseState.mentorRequests = [];
    mockSupabaseState.myMentorStatus = { role: 'user', latest_request: null };
    mockSupabaseState.sharedQuizById = null;
    mockSupabaseState.existingAttempt = null;
    mockSupabaseState.readOnlyMode = false;
    document.documentElement.requestFullscreen = vi.fn().mockResolvedValue(undefined);
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows Google Sign-In portal with large role buttons and hides Gemini Status when signed out', async () => {
    mockSupabaseState.session = null;
    mockSupabaseState.profile = null;
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Sign in with Google/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Enter as Student/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Open Mentor Desk/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Open Super Admin/i })).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Gemini Status/i })).not.toBeInTheDocument();

    // Clicking User Portal reveals the 2 student options: Assigned Test vs Self Practice Test (No Sign-In)
    fireEvent.click(screen.getByRole('button', { name: /Enter as Student/i }));
    expect(
      screen.getByRole('button', { name: /Sign in & Take Assigned Test/i })
    ).toBeInTheDocument();
    const selfBtn = screen.getByRole('button', { name: /Start Self Test/i });
    expect(selfBtn).toBeInTheDocument();

    // Clicking Start Self Test enters User Portal directly without Google Sign-In
    fireEvent.click(selfBtn);
    await waitFor(() => {
      expect(screen.getByLabelText(/Google Gemini API Key/i)).toBeInTheDocument();
    });
  });

  it('shows Gemini Status tab in header when signed in with daily limit and remaining quota', async () => {
    mockSupabaseState.session = {
      user: { id: 'u1', email: 'student@gmail.com', user_metadata: { full_name: 'Student' } },
    };
    mockSupabaseState.profile = {
      id: 'u1',
      email: 'student@gmail.com',
      full_name: 'Student',
      role: 'user',
      is_active: true,
      is_restricted: false,
      isAdmin: false,
      blocked: false,
    };
    render(<App />);

    const statusBtn = await screen.findByRole('button', { name: /Gemini Status/i });
    expect(statusBtn).toHaveTextContent('250/250 left');
    fireEvent.click(statusBtn);
    expect(screen.getByText(/Daily Limit \(est\.\):/i)).toBeInTheDocument();
    expect(screen.getByText(/Remaining Left:/i)).toBeInTheDocument();
  });

  it('blocks deactivated or restricted user accounts immediately', async () => {
    mockSupabaseState.profile = {
      id: 'u2',
      email: 'banned@gmail.com',
      full_name: 'Banned User',
      role: 'user',
      is_active: false,
      is_restricted: true,
      isAdmin: false,
      blocked: true,
      restrictionReason: 'Cheated on previous quiz',
    };

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Email Restricted by Admin/i)).toBeInTheDocument();
      expect(screen.getByText(/Cheated on previous quiz/i)).toBeInTheDocument();
    });
  });

  it('prompts for Gemini key on first User Portal visit and saves optional GitHub token + private repos', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      headers: new Headers({
        'X-RateLimit-Limit': '5000',
        'X-RateLimit-Remaining': '4998',
      }),
      json: async () => [
        {
          id: 101,
          name: 'secret-app',
          full_name: 'rehan/secret-app',
          html_url: 'https://github.com/rehan/secret-app',
          description: 'Private service',
          language: 'TypeScript',
          default_branch: 'main',
          updated_at: '2026-11-27T00:00:00Z',
          private: true,
        },
      ],
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText('API Key Settings')).toBeInTheDocument();
    });

    const input = screen.getByLabelText(/Google Gemini API Key/i);
    expect(input).toHaveAttribute('type', 'password');
    fireEvent.click(screen.getAllByRole('button', { name: /Show/i })[0]);
    expect(input).toHaveAttribute('type', 'text');

    fireEvent.change(input, { target: { value: 'AIzaMySecretKey' } });
    fireEvent.change(screen.getByLabelText(/GitHub Personal Access Token/i), {
      target: { value: 'ghp_testPrivateToken' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save & Continue/i }));

    expect(window.localStorage.getItem(STORAGE_KEYS.GEMINI_KEY)).toBe('AIzaMySecretKey');
    expect(window.localStorage.getItem(STORAGE_KEYS.GITHUB_TOKEN)).toBe('ghp_testPrivateToken');
    expect(screen.getByText('Select GitHub Repository')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('1 found')).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalled();
    const select = screen.getByLabelText(/Your Private Repositories/i);
    fireEvent.change(select, { target: { value: 'https://github.com/rehan/secret-app' } });
    fireEvent.click(screen.getByRole('button', { name: /Next: Choose Quiz Mode/i }));
    expect(screen.getByText('Choose Quiz Mode')).toBeInTheDocument();
  });

  it('validates Custom Quiz counts, theme toggle, and Roman Urdu language selection in User Portal', async () => {
    window.localStorage.setItem(STORAGE_KEYS.GEMINI_KEY, 'AIzaExistingKey');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Select GitHub Repository')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Toggle theme/i }));
    expect(window.localStorage.getItem(STORAGE_KEYS.THEME)).toBe('dark');

    fireEvent.change(document.getElementById('repo-url-input'), {
      target: { value: 'https://github.com/sindresorhus/ky' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Next: Choose Quiz Mode/i }));

    fireEvent.click(screen.getByRole('button', { name: /Custom Quiz/i }));
    const nextBtn = screen.getByRole('button', { name: /Next: Select Language/i });
    fireEvent.change(document.getElementById('custom-easy-input'), { target: { value: '1' } });
    expect(screen.getByText('4 / 5 assigned')).toBeInTheDocument();
    expect(nextBtn).toBeDisabled();

    fireEvent.change(document.getElementById('custom-hard-input'), { target: { value: '2' } });
    expect(nextBtn).toBeEnabled();
    fireEvent.click(nextBtn);

    fireEvent.click(screen.getByRole('button', { name: /Roman Urdu/i }));
    expect(window.localStorage.getItem(STORAGE_KEYS.LANGUAGE)).toBe('hinglish');
  });

  it('renders Admin Portal with registered users, restrict email, cheating alerts, and quiz URL management', async () => {
    mockSupabaseState.session = {
      user: { id: 'admin1', email: 'sir@gmail.com', user_metadata: { full_name: 'Sir Rehan' } },
    };
    mockSupabaseState.profile = {
      id: 'admin1',
      email: 'sir@gmail.com',
      full_name: 'Sir Rehan',
      role: 'admin',
      is_active: true,
      is_restricted: false,
      isAdmin: true,
      blocked: false,
    };
    mockSupabaseState.allProfiles = [
      mockSupabaseState.profile,
      {
        id: 'stu1',
        email: 'ali@gmail.com',
        full_name: 'Ali Raza',
        role: 'user',
        is_active: true,
        is_signed_in: false,
        is_restricted: false,
        last_seen_at: '2026-11-30T09:00:00Z',
      },
      {
        id: 'tea1',
        email: 'ayesha@gmail.com',
        full_name: 'Prof. Ayesha',
        role: 'teacher',
        is_active: true,
        is_signed_in: true,
        is_restricted: false,
        last_seen_at: '2026-11-30T09:05:00Z',
      },
    ];
    mockSupabaseState.attempts = [
      {
        id: 'att1',
        user_name: 'Ali Raza',
        user_email: 'ali@gmail.com',
        quiz_title: 'React Repo Quiz',
        score: 1,
        total_questions: 3,
        status: 'terminated_cheating',
        violation_reason: 'Switched browser tab or minimized window',
        started_at: '2026-11-30T09:15:00Z',
      },
    ];

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Super Admin' })).toBeInTheDocument();
      expect(screen.getAllByText('Ali Raza').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('Prof. Ayesha')).toBeInTheDocument();
      expect(screen.getByText(/Student Email:/i)).toBeInTheDocument();
      expect(screen.getByText(/Mentor Email:/i)).toBeInTheDocument();
      expect(screen.getByText('Signed Out')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Deactivate/i })).not.toBeInTheDocument();
    });

    // Filter to Mentors / Teachers only (check Registered Users list, not Live Alerts banner)
    fireEvent.click(screen.getByRole('button', { name: /Mentors \/ Teachers \(1\)/i }));
    expect(screen.getByText('Prof. Ayesha')).toBeInTheDocument();
    expect(screen.queryByText(/Student Email:/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^All \(3\)/i }));

    // Restrict an email
    fireEvent.change(screen.getByLabelText(/Email to restrict/i), {
      target: { value: 'cheater@gmail.com' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: /^Restrict Email$/i })[0]);
    await waitFor(() => {
      expect(restrictEmailMock).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'cheater@gmail.com' })
      );
    });

    // Check cheating alerts tab
    fireEvent.click(screen.getByRole('button', { name: /Attempts & Cheating Alerts/i }));
    expect(screen.getByText(/TERMINATED — CHEATING/i)).toBeInTheDocument();
    expect(screen.getByText(/Switched browser tab or minimized window/i)).toBeInTheDocument();
  });

  it('terminates proctored shared quiz on 1st tab switch and reports cheating violation to Admin', async () => {
    window.history.replaceState({}, '', '/?quiz=qz_exam1');
    mockSupabaseState.sharedQuizById = {
      id: 'qz_exam1',
      title: 'Midterm Repo Exam',
      repo_full_name: 'demo/exam-repo',
      repo_url: 'https://github.com/demo/exam-repo',
      language: 'en',
      strict_proctoring: true,
      is_active: true,
      questions: [
        {
          id: 'q1',
          difficulty: 'Easy',
          question: 'Which entry point boots the server?',
          options: { A: 'index.js', B: 'app.css', C: 'README.md', D: 'vite.config.js' },
          correctAnswer: 'A',
          explanation: 'index.js starts the server.',
          sourceFile: 'src/index.js',
        },
      ],
    };

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Start Proctored Quiz/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Start Proctored Quiz/i }));

    await waitFor(
      () => {
        expect(screen.getByText(/Which entry point boots the server\?/i)).toBeInTheDocument();
      },
      { timeout: 3000 }
    );

    // Ensure proctoring listener effect has flushed
    await act(async () => {
      await Promise.resolve();
    });

    // Simulate student switching to another tab
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await waitFor(
      () => {
        expect(screen.getByText(/Quiz Ended Immediately/i)).toBeInTheDocument();
        expect(reportCheatingViolationMock).toHaveBeenCalledWith(
          expect.objectContaining({
            quizId: 'qz_exam1',
            reason: 'Switched browser tab or minimized window',
          })
        );
      },
      { timeout: 4000 }
    );

    // Restore document.hidden
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  });

  it('shows assigned quiz in Student User Portal with teacher email and opens timed start gate', async () => {
    window.localStorage.setItem(STORAGE_KEYS.GEMINI_KEY, 'AIzaExistingKey');
    mockSupabaseState.assignedQuizzes = [
      {
        id: 'qz_assign1',
        title: 'Backend Security Quiz',
        repo_full_name: 'demo/security',
        repo_url: 'https://github.com/demo/security',
        language: 'en',
        strict_proctoring: true,
        assigned_emails: ['student@gmail.com'],
        time_limit_minutes: 15,
        created_by_email: 'sahurehan2032@gmail.com',
        is_active: true,
        questions: [
          {
            id: 'q1',
            difficulty: 'Easy',
            question: 'Which header carries the JWT?',
            options: { A: 'Authorization', B: 'Host', C: 'Origin', D: 'Accept' },
            correctAnswer: 'A',
            explanation: 'Authorization Bearer header carries JWT.',
            sourceFile: 'src/auth.js',
          },
        ],
        userAttempt: null,
      },
    ];

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Backend Security Quiz')).toBeInTheDocument();
      expect(screen.getByText('sahurehan2032@gmail.com')).toBeInTheDocument();
      expect(screen.getByText('15 min')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Start Quiz/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Start Proctored Quiz/i })).toBeInTheDocument();
      expect(screen.getByText('15 Minutes Limit')).toBeInTheDocument();
    });
  });

  it('allows Admin to view saved questions/options, export .txt with Muhammad Rehan attribution, and permanently delete attempt', async () => {
    const savedQuestions = [
      {
        id: 'q1',
        difficulty: 'Medium',
        question: 'How does middleware validate tokens?',
        options: { A: 'jwt.verify', B: 'md5', C: 'btoa', D: 'none' },
        correctAnswer: 'A',
        explanation: 'Uses jwt.verify.',
        sourceFile: 'src/middleware.js',
      },
    ];

    mockSupabaseState.session = {
      user: { id: 'admin1', email: 'sir@gmail.com', user_metadata: { full_name: 'Sir Rehan' } },
    };
    mockSupabaseState.profile = {
      id: 'admin1',
      email: 'sir@gmail.com',
      full_name: 'Sir Rehan',
      role: 'admin',
      is_active: true,
      is_restricted: false,
      isAdmin: true,
      blocked: false,
    };
    mockSupabaseState.attempts = [
      {
        id: 'att_saved_1',
        user_name: 'Sara Khan',
        user_email: 'sara@gmail.com',
        quiz_title: 'API Quiz',
        repo_full_name: 'demo/api',
        score: 1,
        total_questions: 1,
        status: 'completed',
        answers: { q1: 'A' },
        questions_snapshot: savedQuestions,
        started_at: '2026-11-30T10:00:00Z',
        completed_at: '2026-11-30T10:03:00Z',
      },
    ];

    const txt = buildAttemptReportText(mockSupabaseState.attempts[0], savedQuestions);
    expect(txt).toContain('How does middleware validate tokens?');
    expect(txt).toContain('A. jwt.verify');
    expect(txt).toContain(
      'Developed by Muhammad Rehan - https://rehankhansahu.github.io/muhammad-rehan-portfolio/'
    );

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Super Admin' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Attempts & Cheating Alerts/i }));
    const viewBtn = await screen.findByRole('button', { name: /View Questions & Answers/i });
    fireEvent.click(viewBtn);

    expect(screen.getByText(/How does middleware validate tokens\?/i)).toBeInTheDocument();
    expect(screen.getByText(/jwt\.verify/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /✕ Remove Permanently/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm Permanent Delete/i }));

    await waitFor(() => {
      expect(deleteQuizAttemptMock).toHaveBeenCalledWith('att_saved_1');
    });
  });

  it('renders separate Mentor Desk for teachers without Admin Portal access', async () => {
    mockSupabaseState.session = {
      user: { id: 'teacher1', email: 'mentor@gmail.com', user_metadata: { full_name: 'Prof. Ayesha' } },
    };
    mockSupabaseState.profile = {
      id: 'teacher1',
      email: 'mentor@gmail.com',
      full_name: 'Prof. Ayesha',
      role: 'teacher',
      is_active: true,
      is_restricted: false,
      isAdmin: false,
      isTeacher: true,
      canMentor: true,
      blocked: false,
    };
    mockSupabaseState.sharedQuizzes = [
      {
        id: 'qz_mentor_1',
        title: 'API Architecture Quiz',
        repo_full_name: 'acme/api',
        questions: [],
        strict_proctoring: true,
        is_active: true,
        created_by: 'teacher1',
        created_by_email: 'mentor@gmail.com',
        created_at: '2026-11-30T11:00:00Z',
      },
    ];

    window.localStorage.setItem(STORAGE_KEYS.GEMINI_KEY, 'AIzaDemoKey');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Mentor Home' })).toBeInTheDocument();
    });

    // Non-admin Mentor sees NO User Portal, NO Mentor Desk switcher, NO Super Admin
    expect(screen.queryByRole('button', { name: /User Portal/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mentor Desk/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Super Admin/i })).not.toBeInTheDocument();

    // Running Quizzes shows published quiz with Copy Link & Close controls
    fireEvent.click(screen.getByRole('button', { name: /Monitor Live/i }));
    expect(await screen.findByText('API Architecture Quiz')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Copy Link/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Close/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Back to Mentor Home/i }));

    // Repo URL step in Generate wizard still lists the 3 demo repositories dropdown
    fireEvent.click(screen.getByRole('button', { name: /Open Generator/i }));

    await waitFor(() => {
      expect(screen.getByText(/Select GitHub Repository/i)).toBeInTheDocument();
    });
    expect(screen.getByLabelText(/Demo Repositories/i)).toBeInTheDocument();
  });

  it('requires Super Admin approval when non-mentor opens Mentor Desk, supports request/pending/approved/rejected states', async () => {
    window.localStorage.setItem('rd_user_portal_intent', 'mentor');
    mockSupabaseState.session = {
      user: { id: 'any_mentor_1', email: 'newmentor@gmail.com', user_metadata: { full_name: 'New Mentor' } },
    };
    mockSupabaseState.profile = {
      id: 'any_mentor_1',
      email: 'newmentor@gmail.com',
      full_name: 'New Mentor',
      role: 'user',
      is_active: true,
      is_restricted: false,
      isAdmin: false,
      isTeacher: false,
      blocked: false,
    };
    mockSupabaseState.myMentorStatus = { role: 'user', latest_request: null };

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Mentor Access Required/i })).toBeInTheDocument();
    });
    expect(screen.queryByRole('heading', { name: 'Mentor Home' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Notifications/i })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Prof. New Mentor' } });
    fireEvent.change(screen.getByLabelText(/Institution/i), { target: { value: 'CS Dept' } });
    fireEvent.change(screen.getByLabelText(/Reason for Request/i), {
      target: { value: 'Teaching software engineering quizzes for students.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Request Mentor Access/i }));

    await waitFor(() => {
      expect(requestMentorAccessMock).toHaveBeenCalledWith({
        fullName: 'Prof. New Mentor',
        institution: 'CS Dept',
        reason: 'Teaching software engineering quizzes for students.',
      });
      expect(screen.getByText(/Your request was sent to the Super Admin/i)).toBeInTheDocument();
    });

    // Simulate Super Admin approval -> Check status moves user to Mentor Home
    mockSupabaseState.myMentorStatus = {
      role: 'teacher',
      latest_request: { id: 'mr_new_1', status: 'approved', created_at: new Date().toISOString() },
    };
    fireEvent.click(screen.getByRole('button', { name: /Check status/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Mentor Home' })).toBeInTheDocument();
    });
  });

  it('enforces Read-Only Mode from Super Admin and locks all other portals', async () => {
    mockSupabaseState.session = {
      user: { id: 'admin1', email: 'sir@gmail.com', user_metadata: { full_name: 'Sir Rehan' } },
    };
    mockSupabaseState.profile = {
      id: 'admin1',
      email: 'sir@gmail.com',
      full_name: 'Sir Rehan',
      role: 'admin',
      is_active: true,
      is_restricted: false,
      isAdmin: true,
      blocked: false,
    };

    const { unmount } = render(<App />);

    const enableBtn = await screen.findByRole('button', { name: /Enable Read-Only Mode/i });
    fireEvent.click(enableBtn);

    await waitFor(() => {
      expect(screen.getByText('READ-ONLY MODE ON')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Disable Read-Only Mode/i })).toBeInTheDocument();
    });
    // When Read-Only Mode is ON, only Super Admin tab remains in Header
    expect(screen.queryByRole('button', { name: /User Portal/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mentor Desk/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Super Admin$/i })).toBeInTheDocument();
    unmount();

    // Non-admin user is locked to Read-Only Mode screen
    mockSupabaseState.session = {
      user: { id: 'u1', email: 'student@gmail.com', user_metadata: { full_name: 'Ali Student' } },
    };
    mockSupabaseState.profile = {
      id: 'u1',
      email: 'student@gmail.com',
      full_name: 'Ali Student',
      role: 'user',
      is_active: true,
      is_restricted: false,
      isAdmin: false,
      blocked: false,
    };

    const { unmount: unmountStudent } = render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Read-Only Mode Active/i })).toBeInTheDocument();
    });
    unmountStudent();

    // Signed-out Welcome screen locks User Portal and Mentor Desk while keeping Super Admin sign-in available
    mockSupabaseState.session = null;
    mockSupabaseState.profile = null;
    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Read-Only Mode Active:/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Open Super Admin/i })).toBeEnabled();
      const lockedButtons = screen.getAllByRole('button', { name: /Read-Only Locked/i });
      expect(lockedButtons.length).toBe(2);
      lockedButtons.forEach((btn) => expect(btn).toBeDisabled());
    });
  });

  it('auto-submits proctored quiz, stops timer, and alerts Admin when student clicks any outside button', async () => {
    window.localStorage.setItem(STORAGE_KEYS.GEMINI_KEY, 'AIzaExistingKey');
    window.history.replaceState({}, '', '/?quiz=qz_btn_lock');
    mockSupabaseState.sharedQuizById = {
      id: 'qz_btn_lock',
      title: 'Click Guard Quiz',
      repo_full_name: 'demo/click-guard',
      repo_url: 'https://github.com/demo/click-guard',
      language: 'en',
      strict_proctoring: true,
      time_limit_minutes: 5,
      is_active: true,
      questions: [
        {
          id: 'q1',
          difficulty: 'Easy',
          question: 'Which port is used in demo?',
          options: { A: '3000', B: '4000', C: '5000', D: '8080' },
          correctAnswer: 'A',
          explanation: 'Port 3000.',
          sourceFile: 'src/index.js',
        },
      ],
    };

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Start Proctored Quiz/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Start Proctored Quiz/i }));

    await waitFor(() => {
      expect(screen.getByText(/Which port is used in demo\?/i)).toBeInTheDocument();
    });

    await act(async () => {
      await Promise.resolve();
    });

    // Click an external button (Header theme toggle) during active proctored quiz
    fireEvent.click(screen.getByRole('button', { name: /Switch theme|Toggle theme|Dark|Light/i }));

    await waitFor(() => {
      expect(screen.getByText(/Quiz Ended Immediately/i)).toBeInTheDocument();
      expect(screen.getByText(/00:00 · Ended/i)).toBeInTheDocument();
      expect(reportCheatingViolationMock).toHaveBeenCalledWith(
        expect.objectContaining({
          quizId: 'qz_btn_lock',
          reason: expect.stringMatching(/Clicked restricted button/i),
        })
      );
    });
  });

  it('shows Admin Warn & Continue Quiz ONLY while background time remains, and hides it when time expires', async () => {
    mockSupabaseState.session = {
      user: { id: 'admin1', email: 'sir@gmail.com', user_metadata: { full_name: 'Sir Admin' } },
    };
    mockSupabaseState.profile = {
      id: 'admin1',
      email: 'sir@gmail.com',
      full_name: 'Sir Admin',
      role: 'admin',
      is_active: true,
      is_restricted: false,
      isAdmin: true,
      blocked: false,
    };

    const now = Date.now();
    mockSupabaseState.attempts = [
      {
        id: 'att_active_time',
        user_name: 'Active Time Student',
        user_email: 'active@gmail.com',
        quiz_title: '5 Min Quiz',
        repo_full_name: 'demo/a',
        score: 0,
        total_questions: 3,
        status: 'terminated_cheating',
        violation_reason: 'Clicked restricted button (Dark)',
        time_limit_minutes: 5,
        started_at: new Date(now - 2 * 60_000).toISOString(), // 2m elapsed -> 3m left
      },
      {
        id: 'att_expired_time',
        user_name: 'Expired Time Student',
        user_email: 'expired@gmail.com',
        quiz_title: '5 Min Quiz',
        repo_full_name: 'demo/a',
        score: 0,
        total_questions: 3,
        status: 'terminated_cheating',
        violation_reason: 'Switched browser tab',
        time_limit_minutes: 5,
        started_at: new Date(now - 8 * 60_000).toISOString(), // 8m elapsed -> expired!
      },
    ];

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Super Admin' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Attempts & Cheating Alerts/i }));

    await waitFor(() => {
      expect(screen.getByText(/Background Time Left:/i)).toBeInTheDocument();
      expect(screen.getByText(/Background Time Expired/i)).toBeInTheDocument();
    });

    // Only ONE "Warn & Continue Quiz" button should exist (for the student with time remaining)
    const warnBtns = screen.getAllByRole('button', { name: /Warn & Continue Quiz/i });
    expect(warnBtns).toHaveLength(1);

    fireEvent.click(warnBtns[0]);
    await waitFor(() => {
      expect(warnAndContinueAttemptMock).toHaveBeenCalledWith(
        'att_active_time',
        expect.objectContaining({
          warningMessage: expect.stringMatching(/Final Warning from Super Admin/i),
        })
      );
    });
  });

  it('checks shared quiz answers via server submitQuizAnswer and shows server score on Results', async () => {
    window.localStorage.setItem(STORAGE_KEYS.GEMINI_KEY, 'AIzaExistingKey');
    window.history.replaceState({}, '', '/?quiz=qz_secure_1');
    mockSupabaseState.sharedQuizById = {
      id: 'qz_secure_1',
      title: 'Server Verified Quiz',
      repo_full_name: 'demo/secure',
      repo_url: 'https://github.com/demo/secure',
      language: 'en',
      strict_proctoring: false,
      time_limit_minutes: 10,
      is_active: true,
      // Sanitized: NO correctAnswer, NO explanation!
      questions: [
        {
          id: 'q1',
          difficulty: 'Easy',
          question: 'Which function validates tokens?',
          options: { A: 'verifyJwt', B: 'parseUrl', C: 'hashPass', D: 'logEvent' },
          sourceFile: 'src/auth.js',
        },
      ],
    };

    completeQuizAttemptMock.mockResolvedValueOnce({
      attempt: { id: 'att_1', status: 'completed', score: 1, total_questions: 1, timed_out: false },
      questions: [
        {
          id: 'q1',
          difficulty: 'Easy',
          question: 'Which function validates tokens?',
          options: { A: 'verifyJwt', B: 'parseUrl', C: 'hashPass', D: 'logEvent' },
          correctAnswer: 'A',
          explanation: 'Server verified explanation.',
          sourceFile: 'src/auth.js',
        },
      ],
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/Which function validates tokens\?/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /verifyJwt/i }));
    fireEvent.click(screen.getByRole('button', { name: /Submit Answer/i }));

    await waitFor(() => {
      expect(submitQuizAnswerMock).toHaveBeenCalledWith({
        attemptId: 'att_1',
        questionId: 'q1',
        choice: 'A',
      });
      expect(screen.getByText(/Answer Saved/i)).toBeInTheDocument();
      expect(screen.queryByText(/Server verified explanation\./i)).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Submit Quiz/i }));
    fireEvent.click(screen.getByRole('button', { name: /Yes, Submit Quiz/i }));

    await waitFor(() => {
      expect(completeQuizAttemptMock).toHaveBeenCalledWith({ attemptId: 'att_1' });
      expect(screen.getByText('100% Accuracy')).toBeInTheDocument();
      expect(screen.getByText(/Server verified explanation\./i)).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Retake Quiz/i })).not.toBeInTheDocument();
  });

  it('allows Admin ShareQuizPanel to generate different questions, assign specific email, and set specific time', async () => {
    const initialQuestions = [
      {
        id: 'q1',
        difficulty: 'Easy',
        question: 'Old Q?',
        options: { A: '1', B: '2', C: '3', D: '4' },
        correctAnswer: 'A',
        explanation: '1',
        sourceFile: 'src/a.js',
      },
    ];
    const freshQuestions = [
      {
        id: 'q_new_1',
        difficulty: 'Medium',
        question: 'Fresh Different Q?',
        options: { A: 'X', B: 'Y', C: 'Z', D: 'W' },
        correctAnswer: 'B',
        explanation: 'Y',
        sourceFile: 'src/b.js',
      },
    ];
    const regenMock = vi.fn(async () => freshQuestions);

    render(
      <ShareQuizPanel
        repoFullName="rehan/demo"
        repoUrl="https://github.com/rehan/demo"
        language="en"
        questions={initialQuestions}
        user={{ id: 'admin1', email: 'sahurehan2032@gmail.com' }}
        onGenerateDifferentQuestions={regenMock}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Generate New \/ Different Questions/i }));
    fireEvent.click(screen.getByRole('button', { name: /Specific students only/i }));
    fireEvent.change(screen.getByLabelText(/Assign to Specific Student Email/i), {
      target: { value: 'student99@gmail.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Specific Time/i }));
    fireEvent.change(screen.getByLabelText(/Time limit in minutes/i), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Student URL/i }));

    await waitFor(() => {
      expect(regenMock).toHaveBeenCalledTimes(1);
      expect(createSharedQuizMock).toHaveBeenCalledWith(
        expect.objectContaining({
          questions: freshQuestions,
          assignedEmails: ['student99@gmail.com'],
          timeLimitMinutes: 20,
        })
      );
      expect(screen.getByLabelText(/Shareable student quiz URL/i)).toHaveValue(
        'https://example.com/?quiz=qz_demo123'
      );
    });
  });
});

describe('QuizStep, QuizStatsSidebar, and ResultsStep', () => {
  const sampleQuestions = [
    {
      id: 'q1',
      difficulty: 'Easy',
      question: 'What port does server.js listen on?',
      options: { A: '3000', B: '8080', C: '4000', D: '5173' },
      correctAnswer: 'A',
      explanation: 'server.js sets PORT || 3000.',
      sourceFile: 'src/server.js (startServer)',
    },
  ];

  it('shows live quiz stats and GitHub/Gemini API request limits in the sidebar', () => {
    updateGitHubRateLimitFromHeaders(
      new Headers({
        'X-RateLimit-Limit': '60',
        'X-RateLimit-Remaining': '57',
      }),
      { authenticated: false }
    );

    render(
      <QuizStatsSidebar
        questions={sampleQuestions}
        submittedAnswers={{ q1: 'A' }}
        isProctored={true}
      />
    );

    expect(screen.getByText('Live Quiz Stats')).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByText('57 / 60')).toBeInTheDocument();
    expect(screen.getByText('Strict 1-Strike')).toBeInTheDocument();
  });

  it('shows immediate feedback, explanation, and source file on submit', () => {
    const { rerender } = render(
      <QuizStep
        language="en"
        questions={sampleQuestions}
        currentIndex={0}
        selectedOption=""
        submittedAnswers={{}}
        onSelectOption={() => {}}
        onSubmitAnswer={() => {}}
        onNext={() => {}}
        onExitQuiz={() => {}}
      />
    );

    const submitBtn = screen.getByRole('button', { name: /Submit Answer/i });
    expect(submitBtn).toBeDisabled();

    rerender(
      <QuizStep
        language="en"
        questions={sampleQuestions}
        currentIndex={0}
        selectedOption="A"
        submittedAnswers={{ q1: 'A' }}
        onSelectOption={() => {}}
        onSubmitAnswer={() => {}}
        onNext={() => {}}
        onExitQuiz={() => {}}
      />
    );

    expect(screen.getByText('Correct!')).toBeInTheDocument();
    expect(screen.getByText(/server\.js sets PORT \|\| 3000/)).toBeInTheDocument();
    expect(screen.getByText(/src\/server\.js \(startServer\)/)).toBeInTheDocument();
  });

  it('renders score, difficulty breakdown, review, Retake Quiz, Generate New Quiz, and Download Result buttons', () => {
    render(
      <ResultsStep
        language="en"
        repoFullName="demo/repo"
        repoUrl="https://github.com/demo/repo"
        questions={sampleQuestions}
        submittedAnswers={{ q1: 'A' }}
        onRetakeQuiz={() => {}}
        onGenerateNewQuiz={() => {}}
      />
    );

    expect(screen.getAllByText('1 / 1')).toHaveLength(2);
    expect(screen.getByText('100% Accuracy')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retake Quiz/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Generate New Quiz/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download Result/i })).toBeInTheDocument();
  });
});

describe('Access Control, Schedule Window, Live Alerts & Helpers', () => {
  it('parses, validates, lowercases, and deduplicates student emails', () => {
    const res = parseAndValidateEmails('Alice@Example.com, bad-email\nbob@test.io; alice@example.com');
    expect(res.emails).toEqual(['alice@example.com', 'bob@test.io']);
    expect(res.invalid).toEqual(['bad-email']);
    expect(res.duplicates).toEqual(['alice@example.com']);
    expect(res.overLimit).toBe(false);
  });

  it('validates schedule windows, server error codes, and background remaining time', () => {
    const now = Date.parse('2026-12-26T10:00:00Z');
    const bad = validateScheduleWindow({
      scheduleMode: 'window',
      startsAtLocal: '2026-12-26T12:00',
      endsAtLocal: '2026-12-26T11:00',
      timeMode: 'timed',
      timeLimitMinutes: 30,
      nowMs: now,
    });
    expect(bad.valid).toBe(false);

    const parsed = parseQuizServerError(new Error('QUIZ_NOT_STARTED:2026-12-27T09:00:00Z'));
    expect(parsed.code).toBe('QUIZ_NOT_STARTED');
    expect(getFriendlyQuizError(new Error('QUIZ_NOT_ASSIGNED:nope'), 'hinglish')).toContain(
      'Yeh quiz aapke email ke liye nahi hai'
    );

    const rem = getRemainingAttemptMs(
      { started_at: new Date(now - 20 * 60_000).toISOString(), time_limit_minutes: 40 },
      now
    );
    expect(rem).toBe(20 * 60_000);
  });

  it('blocks ShareQuizPanel publish when specific mode has no email or end is before start', async () => {
    const sampleQ = [
      { id: 'q1', difficulty: 'Easy', question: 'Q?', options: { A: '1', B: '2', C: '3', D: '4' }, correctAnswer: 'A' },
    ];
    render(
      <ShareQuizPanel
        repoFullName="demo/repo"
        repoUrl="https://github.com/demo/repo"
        language="en"
        questions={sampleQ}
        user={{ id: 'm1', email: 'mentor@gmail.com' }}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Specific students only/i }));
    fireEvent.click(screen.getByRole('button', { name: /Create Student URL/i }));
    expect(await screen.findByText(/at least one valid student email/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Everyone with the link/i }));
    fireEvent.click(screen.getByRole('button', { name: /Scheduled window/i }));
    fireEvent.change(screen.getByLabelText(/Start Date & Time/i), { target: { value: '2027-01-12T14:00' } });
    fireEvent.change(screen.getByLabelText(/End Date & Time/i), { target: { value: '2027-01-12T12:00' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Student URL/i }));
    expect(await screen.findByText(/End date-time must be after Start/i)).toBeInTheDocument();
  });

  it('renders LiveAlertsPanel and shows Warn & Continue only while time remains, always showing Submit for student', () => {
    const now = Date.now();
    const attempts = [
      {
        id: 'att_live_1',
        user_name: 'Ali',
        user_email: 'ali@test.com',
        quiz_title: 'Security Quiz',
        repo_full_name: 'demo/sec',
        score: 0,
        total_questions: 2,
        status: 'terminated_cheating',
        violation_reason: 'Tab switch',
        time_limit_minutes: 10,
        started_at: new Date(now - 3 * 60_000).toISOString(),
        violated_at: new Date(now - 60_000).toISOString(),
      },
      {
        id: 'att_live_2',
        user_name: 'Sara',
        user_email: 'sara@test.com',
        quiz_title: 'Security Quiz',
        repo_full_name: 'demo/sec',
        score: 1,
        total_questions: 2,
        status: 'terminated_cheating',
        violation_reason: 'Outside click',
        time_limit_minutes: 5,
        started_at: new Date(now - 10 * 60_000).toISOString(),
        violated_at: new Date(now - 6 * 60_000).toISOString(),
      },
    ];

    render(
      <>
        <LiveAlertsPanel attempts={attempts} sharedQuizzes={[]} />
        <AttemptsMonitorTab attempts={attempts} sharedQuizzes={[]} canWarnResume />
      </>
    );

    expect(screen.getByRole('alert', { name: /Live Cheating Alerts/i })).toBeInTheDocument();
    // 1 in LiveAlertsPanel + 1 in AttemptsMonitorTab (only for att_live_1; hidden for expired att_live_2)
    expect(screen.getAllByRole('button', { name: /Warn & Continue/i })).toHaveLength(2);
    // Always shown for both terminated attempts in both panels (2 + 2 = 4)
    expect(screen.getAllByRole('button', { name: /Submit for student/i })).toHaveLength(4);
  });

  it('hides Retake Quiz for students on shared quizzes unless retake_allowed is true', () => {
    const sampleQs = [
      {
        id: 'q1',
        difficulty: 'Easy',
        question: 'Q1?',
        options: { A: 'Yes', B: 'No', C: 'Maybe', D: 'None' },
        correctAnswer: 'A',
        explanation: 'Because A.',
        sourceFile: 'index.js',
      },
    ];
    const { rerender } = render(
      <ResultsStep
        language="en"
        repoFullName="demo/repo"
        repoUrl="https://github.com/demo/repo"
        questions={sampleQs}
        submittedAnswers={{ q1: 'A' }}
        serverScore={1}
        serverTotal={1}
        isSharedQuiz
        retakeAllowed={false}
        onRetakeQuiz={vi.fn()}
        onGenerateNewQuiz={vi.fn()}
      />
    );
    expect(screen.queryByRole('button', { name: /Retake Quiz/i })).not.toBeInTheDocument();

    rerender(
      <ResultsStep
        language="en"
        repoFullName="demo/repo"
        repoUrl="https://github.com/demo/repo"
        questions={sampleQs}
        submittedAnswers={{ q1: 'A' }}
        serverScore={1}
        serverTotal={1}
        isSharedQuiz
        retakeAllowed
        onRetakeQuiz={vi.fn()}
        onGenerateNewQuiz={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: /Retake Quiz/i })).toBeInTheDocument();
  });

  it('AttemptsMonitorTab shows Allow Retake and calls adminAllowRetake on confirm', async () => {
    const attempts = [
      {
        id: 'att_done_1',
        user_name: 'Ali',
        user_email: 'ali@test.com',
        quiz_title: 'Security Quiz',
        repo_full_name: 'demo/sec',
        score: 1,
        total_questions: 2,
        status: 'completed',
        started_at: new Date().toISOString(),
        retake_allowed: false,
        retake_count: 0,
      },
    ];
    render(<AttemptsMonitorTab attempts={attempts} sharedQuizzes={[]} canWarnResume />);

    fireEvent.click(screen.getByRole('button', { name: /Allow Retake/i }));
    const noteInput = screen.getByLabelText(/Retake note for ali@test\.com/i);
    fireEvent.change(noteInput, { target: { value: 'Try again carefully' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Retake/i }));

    await waitFor(() => {
      expect(adminAllowRetakeMock).toHaveBeenCalledWith('att_done_1', 'Try again carefully');
    });
  });

  it('Start Proctored Quiz calls requestFullscreen before startQuizAttempt and blocks start if denied', async () => {
    window.localStorage.setItem(STORAGE_KEYS.GEMINI_KEY, 'AIzaExistingKey');
    window.history.replaceState({}, '', '/?quiz=qz_fs_1');
    mockSupabaseState.session = {
      user: { id: 'u1', email: 'student@gmail.com', user_metadata: { full_name: 'Ali Student' } },
    };
    mockSupabaseState.profile = {
      id: 'u1',
      email: 'student@gmail.com',
      full_name: 'Ali Student',
      role: 'user',
      is_active: true,
      is_restricted: false,
      isAdmin: false,
      blocked: false,
    };
    mockSupabaseState.sharedQuizById = {
      id: 'qz_fs_1',
      title: 'Fullscreen Proctored Quiz',
      repo_full_name: 'demo/fs',
      repo_url: 'https://github.com/demo/fs',
      language: 'en',
      strict_proctoring: true,
      time_limit_minutes: 10,
      is_active: true,
      questions: [
        {
          id: 'q1',
          difficulty: 'Easy',
          question: 'Fullscreen check?',
          options: { A: '1', B: '2', C: '3', D: '4' },
          sourceFile: 'app.js',
        },
      ],
    };

    const callOrder = [];
    const fsFailMock = vi.fn(async () => {
      callOrder.push('requestFullscreen');
      throw new Error('Permission denied');
    });
    document.documentElement.requestFullscreen = fsFailMock;
    startQuizAttemptMock.mockImplementationOnce(async () => {
      callOrder.push('startQuizAttempt');
      return { id: 'att_fs_1', status: 'in_progress' };
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Start Proctored Quiz/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Start Proctored Quiz/i }));

    await waitFor(() => {
      expect(fsFailMock).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Fullscreen mode is required/i)).toBeInTheDocument();
    });
    expect(startQuizAttemptMock).not.toHaveBeenCalled();

    // Now allow fullscreen and click Retry Fullscreen & Start
    const fsOkMock = vi.fn(async () => {
      callOrder.push('requestFullscreenOk');
    });
    document.documentElement.requestFullscreen = fsOkMock;
    fireEvent.click(screen.getByRole('button', { name: /Retry Fullscreen/i }));

    await waitFor(() => {
      expect(screen.getByText(/Fullscreen check\?/i)).toBeInTheDocument();
    });
    expect(callOrder.indexOf('requestFullscreenOk')).toBeLessThan(callOrder.indexOf('startQuizAttempt'));
  });

  it('hides User Portal button in header for non-admin Mentor while keeping it for Super Admin', async () => {
    window.history.replaceState({}, '', '/');
    mockSupabaseState.sharedQuizById = null;
    mockSupabaseState.existingAttempt = null;
    mockSupabaseState.session = {
      user: { id: 't1', email: 'mentor@gmail.com', user_metadata: { full_name: 'Mentor Ali' } },
    };
    mockSupabaseState.profile = {
      id: 't1',
      email: 'mentor@gmail.com',
      full_name: 'Mentor Ali',
      role: 'teacher',
      is_active: true,
      is_restricted: false,
      isAdmin: false,
      isTeacher: true,
      blocked: false,
    };

    mockSupabaseState.assignedQuizzes = [
      { id: 'qz_assigned_1', title: 'Assigned Student Quiz', questions: [] },
    ];
    const { unmount } = render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Mentor Home' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /User Portal/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mentor Desk/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Assigned to You/i)).not.toBeInTheDocument();

    // Three Mentor Home cards
    expect(screen.getByText('Generate Quiz')).toBeInTheDocument();
    expect(screen.getByText('Running Quizzes')).toBeInTheDocument();
    expect(screen.getByText('Quiz History')).toBeInTheDocument();

    // Clicking Open Generator opens wizard without student banner
    fireEvent.click(screen.getByRole('button', { name: /Open Generator/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Back to Mentor Home/i })).toBeInTheDocument();
    });
    expect(screen.queryByText(/Assigned to You/i)).not.toBeInTheDocument();
    unmount();

    mockSupabaseState.session = {
      user: { id: 'a1', email: 'sir@gmail.com', user_metadata: { full_name: 'Sir Admin' } },
    };
    mockSupabaseState.profile = {
      id: 'a1',
      email: 'sir@gmail.com',
      full_name: 'Sir Admin',
      role: 'admin',
      is_active: true,
      is_restricted: false,
      isAdmin: true,
      isTeacher: false,
      blocked: false,
    };
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /User Portal/i })).toBeInTheDocument();
    });
  });

  it('NotificationBell shows unread count for terminated attempt and clears on Mark all as read', async () => {
    window.history.replaceState({}, '', '/');
    window.localStorage.clear();
    mockSupabaseState.sharedQuizzes = [];
    mockSupabaseState.attempts = [];
    mockSupabaseState.sharedQuizById = null;
    mockSupabaseState.existingAttempt = null;
    mockSupabaseState.session = {
      user: { id: 't1', email: 'mentor@gmail.com', user_metadata: { full_name: 'Mentor Ali' } },
    };
    mockSupabaseState.profile = {
      id: 't1',
      email: 'mentor@gmail.com',
      full_name: 'Mentor Ali',
      role: 'teacher',
      is_active: true,
      is_restricted: false,
      isAdmin: false,
      isTeacher: true,
      blocked: false,
    };
    mockSupabaseState.sharedQuizzes = [
      { id: 'qz_m1', title: 'React Quiz', repo_full_name: 'demo/react', is_active: true, questions: [] },
    ];
    mockSupabaseState.attempts = [
      {
        id: 'att_bell_1',
        quiz_id: 'qz_m1',
        quiz_title: 'React Quiz',
        user_name: 'Bilal',
        user_email: 'bilal@test.com',
        status: 'terminated_cheating',
        violation_reason: 'Tab switch',
        violated_at: new Date().toISOString(),
        started_at: new Date().toISOString(),
        score: 0,
        total_questions: 3,
      },
    ];

    render(<App />);
    const bellBtn = await screen.findByRole('button', { name: /Notifications \(1 unread\)/i });
    expect(bellBtn).toBeInTheDocument();

    fireEvent.click(bellBtn);
    expect(await screen.findByText(/Cheating detected: Tab switch/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Mark all as read/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Notifications$/i })).toBeInTheDocument();
    });
  });

  it('LiveQuizzesTab lists not-started assigned emails and enforces Warn & Continue time check', () => {
    const now = Date.now();
    const quizzes = [
      {
        id: 'qz_live_1',
        title: 'Live Node Quiz',
        repo_full_name: 'demo/node',
        is_active: true,
        access_mode: 'specific',
        assigned_emails: ['started@test.com', 'pending@test.com'],
        schedule_mode: 'none',
        time_limit_minutes: 10,
        questions: [{ id: 'q1', difficulty: 'Easy', question: 'Q1?' }],
      },
    ];
    const attempts = [
      {
        id: 'att_l1',
        quiz_id: 'qz_live_1',
        user_name: 'Started Student',
        user_email: 'started@test.com',
        status: 'terminated_cheating',
        violation_reason: 'Window blur',
        started_at: new Date(now - 2 * 60_000).toISOString(),
        violated_at: new Date(now - 30_000).toISOString(),
        time_limit_minutes: 10,
        answers: {},
        score: 0,
        total_questions: 1,
      },
    ];

    render(<LiveQuizzesTab sharedQuizzes={quizzes} attempts={attempts} canWarnResume onDismissNotification={vi.fn()} />);
    expect(screen.getByRole('region', { name: /Flagged for Cheating/i })).toBeInTheDocument();
    expect(screen.getByText(/Not Started: 1/i)).toBeInTheDocument();

    // Pinned section has all 4 buttons
    expect(screen.getAllByRole('button', { name: /Warn & Continue/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByRole('button', { name: /Submit for Student/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByRole('button', { name: /Allow Retake/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: /Dismiss Alert/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /View Live Table/i }));
    expect(screen.getByText('pending@test.com')).toBeInTheDocument();
    expect(screen.getByText('Not Started')).toBeInTheDocument();
  });

  it('QuizHistoryTab filters by search and cheating-only and disables Warn & Continue when expired', () => {
    const now = Date.now();
    const quizzes = [{ id: 'qz_h1', title: 'Python Quiz', time_limit_minutes: 5, questions: [] }];
    const attempts = [
      {
        id: 'att_h1',
        quiz_id: 'qz_h1',
        quiz_title: 'Python Quiz',
        user_name: 'Zain',
        user_email: 'zain@test.com',
        status: 'completed',
        score: 4,
        total_questions: 5,
        started_at: new Date(now - 20 * 60_000).toISOString(),
      },
      {
        id: 'att_h2',
        quiz_id: 'qz_h1',
        quiz_title: 'Python Quiz',
        user_name: 'Hamza',
        user_email: 'hamza@test.com',
        status: 'terminated_cheating',
        violation_reason: 'Exited fullscreen',
        score: 1,
        total_questions: 5,
        time_limit_minutes: 5,
        started_at: new Date(now - 10 * 60_000).toISOString(),
      },
    ];

    render(<QuizHistoryTab sharedQuizzes={quizzes} attempts={attempts} canWarnResume />);
    expect(screen.getAllByText('Completed').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Terminated (Cheating)').length).toBeGreaterThanOrEqual(1);

    fireEvent.change(screen.getByLabelText(/Search history/i), { target: { value: 'hamza' } });
    expect(screen.queryByText('zain@test.com')).not.toBeInTheDocument();
    expect(screen.getByText('hamza@test.com')).toBeInTheDocument();

    fireEvent.click(screen.getByText('hamza@test.com'));
    const warnBtn = screen.getByRole('button', { name: /Warn & Continue/i });
    expect(warnBtn).toBeDisabled();
    expect(screen.getByRole('button', { name: /Submit for Student/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Allow Retake/i })).toBeEnabled();
  });

  it('ErrorBoundary renders bilingual fallback with Reload button when a child throws', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    function BrokenChild() {
      throw new Error('Boom');
    }
    render(
      <ErrorBoundary>
        <BrokenChild />
      </ErrorBoundary>
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/Something went wrong \/ Kuch masla aa gaya/i);
    expect(screen.getByRole('button', { name: /Reload/i })).toBeInTheDocument();
    spy.mockRestore();
  });

  it('mentor lands on Mentor Home from real initial state, toggles Generate Quiz and Back to Mentor Home, and stays on Mentor Home after refresh', async () => {
    window.history.replaceState({}, '', '/');
    window.localStorage.clear();
    window.localStorage.setItem(STORAGE_KEYS.GEMINI_KEY, 'AIzaExistingKey');
    window.localStorage.setItem(STORAGE_KEYS.REPO_URL, 'https://github.com/demo/repo');
    mockSupabaseState.sharedQuizById = null;
    mockSupabaseState.existingAttempt = null;
    mockSupabaseState.session = {
      user: { id: 'mentor_real_1', email: 'realmentor@gmail.com', user_metadata: { full_name: 'Real Mentor' } },
    };
    mockSupabaseState.profile = {
      id: 'mentor_real_1',
      email: 'realmentor@gmail.com',
      full_name: 'Real Mentor',
      role: 'teacher',
      is_active: true,
      is_restricted: false,
      isAdmin: false,
      isTeacher: true,
      blocked: false,
    };

    const { unmount } = render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Mentor Home' })).toBeInTheDocument();
    });
    expect(screen.getByText('Generate Quiz')).toBeInTheDocument();
    expect(screen.getByText('Running Quizzes')).toBeInTheDocument();
    expect(screen.getByText('Quiz History')).toBeInTheDocument();
    expect(screen.queryByText(/Select GitHub Repository/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Quick Demo Repositories/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/My Quiz Links/i)).not.toBeInTheDocument();
    const grid = screen.getByTestId('mentor-home-grid');
    expect(grid.querySelectorAll('.portal-card')).toHaveLength(3);
    expect(screen.getByRole('button', { name: /Open Generator/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Monitor Live/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View History/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Open Generator/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Back to Mentor Home/i })).toBeInTheDocument();
      expect(screen.getByText(/Select GitHub Repository/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Back to Mentor Home/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Mentor Home' })).toBeInTheDocument();
    });
    unmount();

    // Simulate page refresh for an approved mentor (DB role='teacher')
    mockSupabaseState.session = {
      user: { id: 'mentor_refresh_1', email: 'refreshmentor@gmail.com', user_metadata: { full_name: 'Refresh Mentor' } },
    };
    mockSupabaseState.profile = {
      id: 'mentor_refresh_1',
      email: 'refreshmentor@gmail.com',
      full_name: 'Refresh Mentor',
      role: 'teacher',
      is_active: true,
      is_restricted: false,
      isAdmin: false,
      isTeacher: true,
      blocked: false,
    };

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Mentor Home' })).toBeInTheDocument();
    });
    expect(screen.getByText('Generate Quiz')).toBeInTheDocument();
    expect(screen.queryByText(/Select GitHub Repository/i)).not.toBeInTheDocument();
  });

  it('validates mentor request inputs, shows rejected admin note with Request Again, and handles Admin Mentor Requests tab + Bell', async () => {
    expect(validateMentorRequestInput({ fullName: 'A', reason: 'short' }).valid).toBe(false);
    expect(
      validateMentorRequestInput({
        fullName: 'Prof. Sara',
        institution: 'FAST',
        reason: 'Need access to run weekly quizzes for students.',
      }).valid
    ).toBe(true);

    // Rejected state shows admin note and Request Again
    const { unmount } = render(
      <MentorRequestScreen
        user={{ email: 'sara@test.com' }}
        mentorStatus={{
          role: 'user',
          latest_request: {
            id: 'mr_rej_1',
            status: 'rejected',
            admin_note: 'Use official university email.',
            reason: 'Original reason text here',
          },
        }}
        onSubmitRequest={vi.fn()}
      />
    );
    expect(screen.getByText(/Use official university email\./i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Request Again/i }));
    expect(screen.getByRole('button', { name: /Request Mentor Access/i })).toBeInTheDocument();
    unmount();

    // Admin sees New mentor request in bell and Approve/Reject in Mentor Requests tab
    window.history.replaceState({}, '', '/');
    window.localStorage.clear();
    mockSupabaseState.sharedQuizzes = [];
    mockSupabaseState.attempts = [];
    mockSupabaseState.sharedQuizById = null;
    mockSupabaseState.existingAttempt = null;
    mockSupabaseState.session = {
      user: { id: 'admin_m1', email: 'sir@gmail.com', user_metadata: { full_name: 'Sir Admin' } },
    };
    mockSupabaseState.profile = {
      id: 'admin_m1',
      email: 'sir@gmail.com',
      full_name: 'Sir Admin',
      role: 'admin',
      is_active: true,
      is_restricted: false,
      isAdmin: true,
      isTeacher: false,
      blocked: false,
    };
    mockSupabaseState.mentorRequests = [
      {
        id: 'mr_pend_1',
        user_id: 'u_req_1',
        email: 'applicant@uni.edu',
        full_name: 'Tariq Mahmood',
        institution: 'NUST',
        reason: 'Conducting CS-101 lab assessments.',
        status: 'pending',
        created_at: new Date().toISOString(),
      },
    ];

    render(<App />);
    const bellBtn = await screen.findByRole('button', { name: /Notifications \(1 unread\)/i });
    fireEvent.click(bellBtn);
    expect(await screen.findByText(/New mentor request: Tariq Mahmood/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Review Request/i }));

    expect(await screen.findByText(/Pending Mentor Requests \(1\)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Approve$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Confirm$/i }));

    await waitFor(() => {
      expect(adminDecideMentorRequestMock).toHaveBeenCalledWith('mr_pend_1', true, '');
    });
  });

  it('enforces fail-closed Mentor approval gate across signed-out, stale flag, error, user, and teacher states', async () => {
    // (v) Not signed in: clicking Open Mentor Desk triggers Google Sign-In first
    window.history.replaceState({}, '', '/');
    window.localStorage.clear();
    window.sessionStorage.clear();
    mockSupabaseState.session = null;
    mockSupabaseState.profile = null;

    const { unmount: unmountSignedOut } = render(<App />);
    const mentorBtn = await screen.findByRole('button', { name: /Open Mentor Desk/i });
    fireEvent.click(mentorBtn);
    await waitFor(() => {
      expect(signInWithGoogleMock).toHaveBeenCalled();
    });
    expect(window.localStorage.getItem('rd_user_portal_intent')).toBe('mentor');
    unmountSignedOut();

    // (i) + (iii) Signed-in role 'user' with stale rd_mentor_unlocked_<uid> and mentor intent -> Mentor Access Required + Mentor Desk chip (NOT User Portal / Settings)
    window.localStorage.setItem('rd_mentor_unlocked_gate_u1', '1');
    window.localStorage.setItem('rd_user_portal_intent', 'mentor');
    mockSupabaseState.session = {
      user: { id: 'gate_u1', email: 'gateuser@gmail.com', user_metadata: { full_name: 'Gate User' } },
    };
    mockSupabaseState.profile = {
      id: 'gate_u1',
      email: 'gateuser@gmail.com',
      full_name: 'Gate User',
      role: 'user',
      is_active: true,
      is_restricted: false,
      isAdmin: false,
      isTeacher: false,
      blocked: false,
    };
    mockSupabaseState.myMentorStatus = { role: 'user', latest_request: null };

    const { unmount: unmountUser } = render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Mentor Access Required/i })).toBeInTheDocument();
    });
    expect(screen.getAllByText('Mentor Desk').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText('User Portal')).not.toBeInTheDocument();
    expect(screen.queryByText(/API Key Settings/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Mentor Home' })).not.toBeInTheDocument();
    expect(window.localStorage.getItem('rd_mentor_unlocked_gate_u1')).toBeNull();
    unmountUser();

    // (ii) getMyMentorStatus rejects -> error card with Retry & Back, NOT wizard and NOT Mentor Home
    window.localStorage.setItem('rd_user_portal_intent', 'mentor');
    getMyMentorStatusMock.mockRejectedValueOnce(new Error('Network error'));
    const { unmount: unmountErr } = render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Back$/i })).toBeInTheDocument();
    });
    expect(screen.queryByText(/API Key Settings/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Mentor Home' })).not.toBeInTheDocument();
    unmountErr();

    // (iv) Teacher role -> Mentor Home
    window.sessionStorage.clear();
    mockSupabaseState.profile = {
      id: 'gate_t1',
      email: 'gateteacher@gmail.com',
      full_name: 'Gate Teacher',
      role: 'teacher',
      is_active: true,
      is_restricted: false,
      isAdmin: false,
      isTeacher: true,
      blocked: false,
    };
    mockSupabaseState.session = {
      user: { id: 'gate_t1', email: 'gateteacher@gmail.com', user_metadata: { full_name: 'Gate Teacher' } },
    };
    mockSupabaseState.myMentorStatus = { role: 'teacher', latest_request: { status: 'approved' } };

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Mentor Home' })).toBeInTheDocument();
    });
  });
});
