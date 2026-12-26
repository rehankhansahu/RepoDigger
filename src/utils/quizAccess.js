// Pure helpers for quiz access control, schedule windows, server error-code parsing,
// background remaining-time calculation, and minimal active-attempt session persistence.

export const MAX_ASSIGNED_EMAILS = 200;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;
const SESSION_KEY_PREFIX = 'rd_active_attempt_v1_';

export const QUIZ_ERROR_CODES = [
  'QUIZ_NOT_ASSIGNED',
  'QUIZ_NOT_STARTED',
  'QUIZ_ENDED',
  'QUIZ_CLOSED',
  'QUIZ_ALREADY_DONE',
  'QUIZ_TIME_EXPIRED',
  'ACCOUNT_RESTRICTED',
  'READ_ONLY',
  'NOT_ALLOWED',
];

/**
 * Parses comma/newline/whitespace-separated student emails: trims, lowercases, validates,
 * deduplicates, and enforces a max cap of 200 emails.
 */
export function parseAndValidateEmails(rawInput, existingEmails = []) {
  const existing = (Array.isArray(existingEmails) ? existingEmails : [])
    .map((e) => String(e || '').trim().toLowerCase())
    .filter(Boolean);
  const seen = new Set(existing);
  const validNew = [];
  const invalid = [];
  const duplicates = [];

  const tokens = String(rawInput || '')
    .split(/[\s,;]+/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  for (const token of tokens) {
    if (!EMAIL_RE.test(token)) {
      invalid.push(token);
      continue;
    }
    if (seen.has(token)) {
      duplicates.push(token);
      continue;
    }
    seen.add(token);
    validNew.push(token);
  }

  const combined = [...existing, ...validNew];
  const overLimit = combined.length > MAX_ASSIGNED_EMAILS;
  const emails = overLimit ? combined.slice(0, MAX_ASSIGNED_EMAILS) : combined;

  return {
    emails,
    added: validNew,
    invalid,
    duplicates,
    overLimit,
  };
}

/**
 * Validates schedule settings (none vs window) and duration (1-300 minutes).
 * Converts local datetime-local values to UTC ISO strings.
 */
export function validateScheduleWindow({
  scheduleMode = 'none',
  startsAtLocal = '',
  endsAtLocal = '',
  timeMode = 'full',
  timeLimitMinutes = '',
  nowMs = Date.now(),
}) {
  const isWindow = scheduleMode === 'window';
  const durationNum =
    timeMode === 'timed' || isWindow ? Math.round(Number(timeLimitMinutes)) : null;

  if (isWindow || timeMode === 'timed') {
    if (!Number.isFinite(durationNum) || durationNum < 1 || durationNum > 300) {
      return {
        valid: false,
        error: 'Duration must be between 1 and 300 minutes.',
        startsAtIso: null,
        endsAtIso: null,
        durationMinutes: null,
      };
    }
  }

  if (!isWindow) {
    return {
      valid: true,
      error: '',
      startsAtIso: null,
      endsAtIso: null,
      durationMinutes: timeMode === 'timed' ? durationNum : null,
    };
  }

  if (!startsAtLocal || !endsAtLocal) {
    return {
      valid: false,
      error: 'Start and End date-time are required for a scheduled window.',
      startsAtIso: null,
      endsAtIso: null,
      durationMinutes: durationNum,
    };
  }

  const startDate = new Date(startsAtLocal);
  const endDate = new Date(endsAtLocal);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return {
      valid: false,
      error: 'Please enter valid Start and End date-time values.',
      startsAtIso: null,
      endsAtIso: null,
      durationMinutes: durationNum,
    };
  }

  if (endDate.getTime() <= startDate.getTime()) {
    return {
      valid: false,
      error: 'End date-time must be after Start date-time.',
      startsAtIso: null,
      endsAtIso: null,
      durationMinutes: durationNum,
    };
  }

  if (endDate.getTime() <= nowMs) {
    return {
      valid: false,
      error: 'End date-time must be in the future.',
      startsAtIso: null,
      endsAtIso: null,
      durationMinutes: durationNum,
    };
  }

  return {
    valid: true,
    error: '',
    startsAtIso: startDate.toISOString(),
    endsAtIso: endDate.toISOString(),
    durationMinutes: durationNum,
  };
}

/**
 * Parses prefixed server error codes such as `QUIZ_NOT_STARTED:2026-12-26T10:00:00Z`.
 */
export function parseQuizServerError(error) {
  const raw = String(error?.message || error || '').trim();
  for (const code of QUIZ_ERROR_CODES) {
    if (raw.startsWith(code)) {
      const rest = raw.slice(code.length);
      const payload = rest.startsWith(':') ? rest.slice(1).trim() : '';
      return { code, payload, raw };
    }
  }
  return { code: 'UNKNOWN', payload: '', raw };
}

export function formatLocalDateTime(isoOrLocal) {
  if (!isoOrLocal) return '';
  const d = new Date(isoOrLocal);
  if (Number.isNaN(d.getTime())) return String(isoOrLocal);
  return d.toLocaleString([], {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function getFriendlyQuizError(error, language = 'en') {
  const { code, payload, raw } = parseQuizServerError(error);
  const isHi = language === 'hinglish';

  switch (code) {
    case 'QUIZ_NOT_ASSIGNED':
      return isHi
        ? 'Yeh quiz aapke email ke liye nahi hai. Sahi student account se sign in karein.'
        : 'This quiz is not assigned to your email address. Please sign in with the assigned account.';
    case 'QUIZ_NOT_STARTED': {
      const opensAt = formatLocalDateTime(payload);
      return isHi
        ? `Quiz abhi shuru nahi hua.${opensAt ? ` Ye ${opensAt} par khule ga.` : ''}`
        : `This quiz has not started yet.${opensAt ? ` It opens on ${opensAt}.` : ''}`;
    }
    case 'QUIZ_ENDED':
      return isHi
        ? 'Quiz ka waqt khatam ho chuka hai.'
        : 'This quiz window has ended.';
    case 'QUIZ_CLOSED':
      return isHi
        ? 'Yeh quiz link instructor ki taraf se band kar diya gaya hai.'
        : 'This quiz link has been closed by the instructor.';
    case 'QUIZ_ALREADY_DONE':
      return isHi
        ? `Yeh quiz ho chuka hai (${payload || 'completed'}). Dobara attempt nahi diya ja sakta.`
        : `This quiz has already been completed (${payload || 'completed'}).`;
    case 'QUIZ_TIME_EXPIRED':
      return isHi
        ? 'Quiz ka waqt khatam ho gaya hai.'
        : 'Your quiz time limit has expired.';
    case 'ACCOUNT_RESTRICTED':
      return isHi
        ? 'Aapka account restricted ya inactive hai.'
        : 'Your account is restricted or inactive.';
    case 'READ_ONLY':
      return isHi
        ? 'Site is waqt Read-Only Mode me hai.'
        : 'The site is currently in Read-Only Mode.';
    case 'NOT_ALLOWED':
      return isHi
        ? 'Aapko ye action karne ki ijazat nahi hai.'
        : 'You are not authorized to perform this action.';
    default:
      return raw || (isHi ? 'Kuch masla aa gaya. Dobara try karein.' : 'Something went wrong. Please try again.');
  }
}

export function getAttemptDeadlineMs(attempt, quiz = null) {
  const limitMins = Number(attempt?.time_limit_minutes || quiz?.time_limit_minutes || 0);
  if (!Number.isFinite(limitMins) || limitMins <= 0 || !attempt?.started_at) return null;
  const startedMs = new Date(attempt.started_at).getTime();
  if (Number.isNaN(startedMs)) return null;
  return startedMs + limitMins * 60_000;
}

export function getRemainingAttemptMs(attempt, nowMs = Date.now(), quiz = null) {
  const deadlineMs = getAttemptDeadlineMs(attempt, quiz);
  if (deadlineMs === null) return null;
  return Math.max(0, deadlineMs - nowMs);
}

export function formatRemainingClock(ms) {
  if (ms === null || ms === undefined) return '—';
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getQuizScheduleStatus(quiz, nowMs = Date.now()) {
  if (!quiz?.is_active) return 'closed';
  if (quiz?.schedule_mode !== 'window') return 'no_schedule';
  const startsMs = quiz.starts_at ? new Date(quiz.starts_at).getTime() : null;
  const endsMs = quiz.ends_at ? new Date(quiz.ends_at).getTime() : null;
  if (startsMs && nowMs < startsMs) return 'not_started';
  if (endsMs && nowMs >= endsMs) return 'ended';
  return 'live';
}

export function formatQuizPublishSummary({
  accessMode,
  emailsCount,
  scheduleMode,
  startsAtLocal,
  endsAtLocal,
  timeMode,
  timeLimitMinutes,
  language = 'en',
}) {
  const isHi = language === 'hinglish';
  const accessPart =
    accessMode === 'specific'
      ? isHi
        ? `Sirf ${emailsCount} student${emailsCount === 1 ? '' : 's'}`
        : `Only ${emailsCount} student${emailsCount === 1 ? '' : 's'}`
      : isHi
        ? 'Link wala har koi'
        : 'Everyone with link';

  const schedulePart =
    scheduleMode === 'window' && startsAtLocal && endsAtLocal
      ? `${formatLocalDateTime(startsAtLocal)} - ${formatLocalDateTime(endsAtLocal)}`
      : isHi
        ? 'Koi schedule nahi'
        : 'No schedule';

  const durationPart =
    scheduleMode === 'window' || timeMode === 'timed'
      ? `${Number(timeLimitMinutes) || 0} min`
      : isHi
        ? 'Full time'
        : 'No limit';

  return `${accessPart} | ${schedulePart} | ${durationPart}`;
}

/**
 * Tiny client session pointer ONLY — never stores questions, answers, or correctAnswer.
 */
export function saveActiveAttemptSession(userId, { attemptId, quizId, currentIndex = 0 }) {
  if (!userId || !attemptId || !quizId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${SESSION_KEY_PREFIX}${userId}`,
      JSON.stringify({
        attemptId,
        quizId,
        currentIndex: Math.max(0, Number(currentIndex) || 0),
        savedAt: Date.now(),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadActiveAttemptSession(userId) {
  if (!userId || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${SESSION_KEY_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.attemptId || !parsed?.quizId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearActiveAttemptSession(userId) {
  if (!userId || typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${SESSION_KEY_PREFIX}${userId}`);
  } catch {
    // Ignore storage errors
  }
}
