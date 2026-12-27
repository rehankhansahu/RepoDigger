const NOTIF_STORAGE_PREFIX = 'rd_notif_';

export function loadNotificationPrefs(userId) {
  if (typeof window === 'undefined' || !userId) {
    return { lastSeenAt: 0, muted: false, dismissedIds: [] };
  }
  try {
    const raw = window.localStorage.getItem(`${NOTIF_STORAGE_PREFIX}${userId}`);
    if (!raw) return { lastSeenAt: 0, muted: false, dismissedIds: [] };
    const parsed = JSON.parse(raw);
    return {
      lastSeenAt: Number(parsed?.lastSeenAt || 0),
      muted: Boolean(parsed?.muted),
      dismissedIds: Array.isArray(parsed?.dismissedIds) ? parsed.dismissedIds : [],
    };
  } catch {
    return { lastSeenAt: 0, muted: false, dismissedIds: [] };
  }
}

export function saveNotificationPrefs(userId, prefs) {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.localStorage.setItem(
      `${NOTIF_STORAGE_PREFIX}${userId}`,
      JSON.stringify({
        lastSeenAt: Number(prefs?.lastSeenAt || 0),
        muted: Boolean(prefs?.muted),
        dismissedIds: Array.isArray(prefs?.dismissedIds) ? prefs.dismissedIds.slice(-200) : [],
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function formatTimeAgo(isoString, nowMs = Date.now()) {
  if (!isoString) return '';
  const ts = new Date(isoString).getTime();
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export function formatNotifQuizTitle(quiz, attempt) {
  const rawTitle = (attempt?.quiz_title || quiz?.title || '').trim();
  const repo = (attempt?.repo_full_name || quiz?.repo_full_name || '').trim();
  const looksLikeId = /^(qz_)?[0-9a-f]{8}-[0-9a-f]{4}-/i.test(rawTitle) || /^qz_[a-z0-9]+$/i.test(rawTitle);
  if (rawTitle && !looksLikeId) return rawTitle;
  return repo ? `${repo} - Quiz` : 'Repository - Quiz';
}

export function deriveNotifications(
  attempts = [],
  sharedQuizzes = [],
  dismissedIds = [],
  mentorRequests = [],
  isAdmin = false
) {
  const quizMap = new Map();
  for (const q of Array.isArray(sharedQuizzes) ? sharedQuizzes : []) {
    if (q?.id) quizMap.set(q.id, q);
  }
  const dismissedSet = new Set(Array.isArray(dismissedIds) ? dismissedIds : []);
  const list = [];

  if (isAdmin) {
    for (const mr of Array.isArray(mentorRequests) ? mentorRequests : []) {
      if (!mr?.id || mr.status !== 'pending') continue;
      const needsAction = !dismissedSet.has(mr.id);
      list.push({
        id: `mr:${mr.id}`,
        requestId: mr.id,
        attemptId: null,
        quizId: null,
        type: 'mentor_request',
        priority: 'high',
        studentName: mr.full_name || mr.email || 'Requester',
        studentEmail: mr.email || '',
        quizTitle: mr.institution || 'Mentor Access Request',
        eventText: `New mentor request: ${mr.full_name || mr.email}`,
        timestamp: mr.created_at || new Date().toISOString(),
        needsAction,
        statusChip: needsAction ? 'Needs action' : 'Resolved',
        mentorRequest: mr,
      });
    }
  }

  for (const a of Array.isArray(attempts) ? attempts : []) {
    if (!a?.id) continue;
    const quiz = quizMap.get(a.quiz_id);
    const quizTitle = formatNotifQuizTitle(quiz, a);
    const studentName = a.user_name || a.user_email || 'Student';
    const studentEmail = a.user_email || '';

    if (a.status === 'terminated_cheating') {
      const ts = a.violated_at || a.started_at || new Date().toISOString();
      const needsAction = !dismissedSet.has(a.id);
      list.push({
        id: `${a.id}:cheating:${ts}`,
        attemptId: a.id,
        quizId: a.quiz_id,
        type: 'cheating',
        priority: 'high',
        studentName,
        studentEmail,
        quizTitle,
        eventText: `Cheating detected: ${a.violation_reason || 'Suspicious activity'}`,
        timestamp: ts,
        needsAction,
        statusChip: needsAction ? 'Needs action' : 'Resolved',
        attempt: a,
      });
    } else if (a.status === 'completed') {
      const ts = a.completed_at || a.started_at || new Date().toISOString();
      const isTimedOut = Boolean(a.timed_out);
      list.push({
        id: `${a.id}:completed:${ts}`,
        attemptId: a.id,
        quizId: a.quiz_id,
        type: isTimedOut ? 'timed_out' : 'completed',
        priority: 'normal',
        studentName,
        studentEmail,
        quizTitle,
        eventText: isTimedOut
          ? `Time ran out (${a.score ?? 0}/${a.total_questions ?? 0})`
          : `Quiz completed (${a.score ?? 0}/${a.total_questions ?? 0})`,
        timestamp: ts,
        needsAction: false,
        statusChip: 'Resolved',
        attempt: a,
      });
    }
  }

  return list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
}

export function getUnreadCount(notifications = [], lastSeenAt = 0) {
  const seen = Number(lastSeenAt || 0);
  return notifications.filter((n) => {
    const ts = new Date(n.timestamp).getTime();
    return Number.isFinite(ts) && ts > seen;
  }).length;
}

export function playAlertBeep() {
  if (typeof window === 'undefined') return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(660, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
  } catch {
    // Ignore autoplay / unsupported AudioContext errors
  }
}
