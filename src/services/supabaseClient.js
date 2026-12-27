import { createClient } from '@supabase/supabase-js';

const SUPABASE_CONFIG_KEY = 'rqg_supabase_config';
const DEFAULT_SUPABASE_URL = 'https://prgeehgylgxyqutphzvj.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_WzMuUJDrHsQfn-heu9Up_Q_xlNMhP8g';
const DEFAULT_ADMIN_EMAILS = 'sahurehan2032@gmail.com';
let cachedClient = null;
let cachedSignature = '';

function safeGetConfigFromStorage() {
  try {
    const raw = window.localStorage.getItem(SUPABASE_CONFIG_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getSupabaseConfig() {
  const stored = typeof window !== 'undefined' ? safeGetConfigFromStorage() : {};
  const envUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
  const envKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const envAdmins = (import.meta.env.VITE_ADMIN_EMAILS || '').trim();

  const url = envUrl || (stored.url || '').trim() || DEFAULT_SUPABASE_URL;
  const anonKey = envKey || (stored.anonKey || '').trim() || DEFAULT_SUPABASE_PUBLISHABLE_KEY;
  const adminEmailsRaw = envAdmins || (stored.adminEmails || '').trim() || DEFAULT_ADMIN_EMAILS;

  const adminEmails = adminEmailsRaw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  return {
    url,
    anonKey,
    adminEmailsRaw,
    adminEmails,
    fromEnv: Boolean((envUrl && envKey) || (DEFAULT_SUPABASE_URL && DEFAULT_SUPABASE_PUBLISHABLE_KEY)),
  };
}

export function saveSupabaseConfig({ url, anonKey, adminEmails = '' }) {
  try {
    window.localStorage.setItem(
      SUPABASE_CONFIG_KEY,
      JSON.stringify({
        url: (url || '').trim(),
        anonKey: (anonKey || '').trim(),
        adminEmails: (adminEmails || '').trim(),
      })
    );
    cachedClient = null;
    cachedSignature = '';
    return true;
  } catch {
    return false;
  }
}

export function clearSupabaseConfig() {
  try {
    window.localStorage.removeItem(SUPABASE_CONFIG_KEY);
    cachedClient = null;
    cachedSignature = '';
    return true;
  } catch {
    return false;
  }
}

export function isSupabaseConfigured() {
  const { url, anonKey } = getSupabaseConfig();
  return Boolean(url && anonKey);
}

export function isAdminEmail(email) {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return false;
  const { adminEmails } = getSupabaseConfig();
  return adminEmails.includes(clean);
}

export function getSupabase() {
  const { url, anonKey } = getSupabaseConfig();
  if (!url || !anonKey) return null;
  const sig = `${url}|${anonKey}`;
  if (cachedClient && cachedSignature === sig) {
    return cachedClient;
  }
  cachedClient = createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  cachedSignature = sig;
  return cachedClient;
}

export function buildRedirectUrl() {
  const url = new URL(window.location.href);
  // Keep ?quiz=... if student is signing in for a specific shared quiz URL
  const quizId = url.searchParams.get('quiz');
  url.hash = '';
  url.search = quizId ? `?quiz=${encodeURIComponent(quizId)}` : '';
  return url.toString();
}

export async function signInWithGoogle() {
  const supabase = getSupabase();
  if (!supabase) {
    throw new Error('Supabase is not configured yet. Please enter Supabase URL and Anon Key.');
  }
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: buildRedirectUrl(),
      skipBrowserRedirect: true,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });
  if (error) throw error;
  if (!data?.url) {
    throw new Error('Could not generate Google Sign-In URL. Check Supabase Auth settings.');
  }
  window.location.assign(data.url);
  return data.url;
}

export async function signOutUser(userId = null) {
  const supabase = getSupabase();
  if (!supabase) return;
  try {
    let targetUserId = userId;
    if (!targetUserId) {
      const { data } = await supabase.auth.getUser();
      targetUserId = data?.user?.id || null;
    }
    if (targetUserId) {
      await supabase
        .from('profiles')
        .update({
          is_signed_in: false,
          last_seen_at: new Date().toISOString(),
        })
        .eq('id', targetUserId);
    }
  } catch {
    // Do not block auth sign-out if profile status update fails
  }
  await supabase.auth.signOut();
}

/**
 * Loads or creates the user's profile row and verifies whether they are deactivated or restricted.
 */
export async function fetchAndSyncUserProfile(user) {
  const supabase = getSupabase();
  if (!supabase || !user) return null;

  const email = (user.email || '').trim().toLowerCase();
  const fullName =
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    email.split('@')[0] ||
    'User';
  const avatarUrl = user.user_metadata?.avatar_url || user.user_metadata?.picture || '';
  const allowlistedAdmin = isAdminEmail(email);

  // Check explicit restricted_emails list first
  const { data: restrictedRow } = await supabase
    .from('restricted_emails')
    .select('email, reason')
    .eq('email', email)
    .maybeSingle();

  let { data: profile, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (!profile) {
    const newRow = {
      id: user.id,
      email,
      full_name: fullName,
      avatar_url: avatarUrl,
      role: allowlistedAdmin ? 'admin' : 'user',
      is_active: true,
      is_signed_in: true,
      is_restricted: Boolean(restrictedRow),
      last_seen_at: new Date().toISOString(),
    };
    const { data: inserted, error: insertErr } = await supabase
      .from('profiles')
      .upsert(newRow, { onConflict: 'id' })
      .select()
      .single();
    if (insertErr) throw insertErr;
    profile = inserted;
  } else {
    const updates = {
      last_seen_at: new Date().toISOString(),
      is_signed_in: true,
      full_name: profile.full_name || fullName,
      avatar_url: profile.avatar_url || avatarUrl,
    };
    if (allowlistedAdmin && profile.role !== 'admin') {
      updates.role = 'admin';
    }
    if (restrictedRow && !profile.is_restricted) {
      updates.is_restricted = true;
    }
    const { data: updated } = await supabase
      .from('profiles')
      .update(updates)
      .eq('id', user.id)
      .select()
      .single();
    if (updated) profile = updated;
  }

  const isAdmin = profile.role === 'admin' || allowlistedAdmin;
  const isTeacher = profile.role === 'teacher';

  return {
    ...profile,
    isAdmin,
    isTeacher,
    canMentor: isAdmin || isTeacher,
    restrictionReason: restrictedRow?.reason || '',
    blocked: !profile.is_active || profile.is_restricted || Boolean(restrictedRow),
  };
}

// ==================== Admin Portal APIs ====================

export async function fetchAllProfiles() {
  const supabase = getSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function setUserActiveStatus(userId, isActive) {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase not configured');
  const { data, error } = await supabase
    .from('profiles')
    .update({ is_active: Boolean(isActive) })
    .eq('id', userId)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function setUserRole(userId, role) {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase not configured');
  const normalizedRole = role === 'teacher' ? 'teacher' : 'user';
  const { data, error } = await supabase
    .from('profiles')
    .update({ role: normalizedRole })
    .eq('id', userId)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function fetchRestrictedEmails() {
  const supabase = getSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('restricted_emails')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function restrictEmail({ email, reason = 'Restricted by Admin', adminEmail = '' }) {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase not configured');
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail) throw new Error('Email is required');

  const { error: resErr } = await supabase.from('restricted_emails').upsert(
    {
      email: cleanEmail,
      reason: reason.trim() || 'Restricted by Admin',
      restricted_by: adminEmail,
    },
    { onConflict: 'email' }
  );
  if (resErr) throw resErr;

  await supabase
    .from('profiles')
    .update({ is_restricted: true })
    .eq('email', cleanEmail);
}

export async function unrestrictEmail(email) {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase not configured');
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail) return;

  const { error: delErr } = await supabase
    .from('restricted_emails')
    .delete()
    .eq('email', cleanEmail);
  if (delErr) throw delErr;

  await supabase
    .from('profiles')
    .update({ is_restricted: false })
    .eq('email', cleanEmail);
}

// ==================== Shared Quiz URLs ====================

function generateQuizCode() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let code = 'qz_';
  for (let i = 0; i < 8; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function buildSharedQuizUrl(quizId) {
  const url = new URL(window.location.href);
  url.hash = '';
  url.search = `?quiz=${encodeURIComponent(quizId)}`;
  return url.toString();
}

export async function createSharedQuiz({
  title,
  repoFullName,
  repoUrl,
  language,
  questions,
  strictProctoring = true,
  accessMode = null,
  assignedEmails = [],
  scheduleMode = 'none',
  startsAt = null,
  endsAt = null,
  timeLimitMinutes = null,
  user,
}) {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase not configured');
  const id = generateQuizCode();
  const normalizedEmails = Array.from(
    new Set(
      (Array.isArray(assignedEmails)
        ? assignedEmails
        : String(assignedEmails || '').split(/[\s,;]+/)
      )
        .map((e) => String(e || '').trim().toLowerCase())
        .filter(Boolean)
    )
  );
  const resolvedAccessMode =
    accessMode === 'specific' || accessMode === 'everyone'
      ? accessMode
      : normalizedEmails.length > 0
        ? 'specific'
        : 'everyone';
  const resolvedScheduleMode = scheduleMode === 'window' ? 'window' : 'none';
  const parsedTime =
    timeLimitMinutes !== null && timeLimitMinutes !== '' && Number(timeLimitMinutes) > 0
      ? Math.round(Number(timeLimitMinutes))
      : null;

  const payload = {
    id,
    title: (title || `${repoFullName || 'Repository'} Quiz`).trim(),
    repo_full_name: repoFullName || 'Repository',
    repo_url: repoUrl || '',
    language: language || 'en',
    questions,
    strict_proctoring: Boolean(strictProctoring),
    access_mode: resolvedAccessMode,
    assigned_emails: resolvedAccessMode === 'specific' ? normalizedEmails : [],
    schedule_mode: resolvedScheduleMode,
    starts_at: resolvedScheduleMode === 'window' ? startsAt : null,
    ends_at: resolvedScheduleMode === 'window' ? endsAt : null,
    time_limit_minutes: parsedTime,
    is_active: true,
    created_by: user?.id || null,
    created_by_email: (user?.email || '').toLowerCase(),
  };

  const { data, error } = await supabase
    .from('shared_quizzes')
    .insert(payload)
    .select()
    .single();
  if (error) throw error;

  return {
    quiz: data,
    shareUrl: buildSharedQuizUrl(data.id),
  };
}

export function formatServerAttemptError(error, language = 'en') {
  const msg = (error?.message || '').toLowerCase();
  const isHi = language === 'hinglish';
  if (msg.includes('expired') || msg.includes('time limit')) {
    return isHi
      ? 'Quiz ka waqt khatam ho gaya hai. Aapka attempt ab submit kiya ja raha hai.'
      : 'Your quiz time limit has expired. Finalizing your attempt now.';
  }
  if (msg.includes('already answered')) {
    return isHi
      ? 'Ye sawal pehle hi submit ho chuka hai.'
      : 'This question has already been answered.';
  }
  if (msg.includes('finalized') || msg.includes('not active')) {
    return isHi
      ? 'Ye quiz attempt pehle hi submit ya band ho chuka hai.'
      : 'This quiz attempt is already completed or closed.';
  }
  if (msg.includes('read-only')) {
    return isHi
      ? 'Site is waqt Read-Only Mode me hai.'
      : 'The site is currently in Read-Only Mode.';
  }
  return error?.message || (isHi ? 'Server se jawab verify nahi ho saka.' : 'Could not verify answer on server.');
}

export async function fetchAssignedQuizzesForUser(userEmail, userId) {
  const supabase = getSupabase();
  const cleanEmail = (userEmail || '').trim().toLowerCase();
  if (!supabase || !cleanEmail) return [];

  const { data: quizzes, error } = await supabase.rpc('get_assigned_quizzes_for_student');
  if (error) throw error;

  const quizList = Array.isArray(quizzes) ? quizzes : [];
  if (quizList.length === 0) return [];

  let attemptsMap = new Map();
  if (userId) {
    const quizIds = quizList.map((q) => q.id);
    const { data: userAttempts } = await supabase
      .from('quiz_attempts')
      .select('*')
      .eq('user_id', userId)
      .in('quiz_id', quizIds)
      .order('started_at', { ascending: false });
    for (const att of userAttempts || []) {
      if (!attemptsMap.has(att.quiz_id)) {
        attemptsMap.set(att.quiz_id, att);
      }
    }
  }

  return quizList.map((q) => ({
    ...q,
    userAttempt: attemptsMap.get(q.id) || null,
  }));
}

export async function fetchSharedQuizById(quizId) {
  const supabase = getSupabase();
  if (!supabase || !quizId) return null;
  const { data, error } = await supabase.rpc('get_student_quiz', { p_quiz_id: quizId });
  if (error) throw error;
  return data || null;
}

export async function fetchAdminSharedQuizzes({ createdBy = null } = {}) {
  const supabase = getSupabase();
  if (!supabase) return [];
  let query = supabase
    .from('shared_quizzes')
    .select('*')
    .order('created_at', { ascending: false });
  if (createdBy) {
    query = query.eq('created_by', createdBy);
  }
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function toggleSharedQuizActive(quizId, isActive) {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase not configured');
  const { data, error } = await supabase
    .from('shared_quizzes')
    .update({ is_active: Boolean(isActive) })
    .eq('id', quizId)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteSharedQuiz(quizId) {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase not configured');
  const { error } = await supabase.from('shared_quizzes').delete().eq('id', quizId);
  if (error) throw error;
}

// ==================== Quiz Attempts & Anti-Cheat Violations ====================

export async function fetchUserQuizAttempt(quizId, userId) {
  const supabase = getSupabase();
  if (!supabase || !quizId || !userId) return null;
  const { data, error } = await supabase
    .from('quiz_attempts')
    .select('*')
    .eq('quiz_id', quizId)
    .eq('user_id', userId)
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function startQuizAttempt({ quizId, user }) {
  const supabase = getSupabase();
  if (!supabase || !user || !quizId) return null;
  const { data, error } = await supabase.rpc('start_attempt', { p_quiz_id: quizId });
  if (error) throw error;
  return data || null;
}

export async function submitQuizAnswer({ attemptId, questionId, choice }) {
  const supabase = getSupabase();
  if (!supabase || !attemptId) throw new Error('Supabase or attempt missing');
  const { data, error } = await supabase.rpc('submit_answer', {
    p_attempt_id: attemptId,
    p_question_id: questionId,
    p_choice: choice,
  });
  if (error) throw error;
  return data;
}

export async function completeQuizAttempt({ attemptId }) {
  const supabase = getSupabase();
  if (!supabase || !attemptId) return null;
  const { data, error } = await supabase.rpc('finish_attempt', {
    p_attempt_id: attemptId,
  });
  if (error) throw error;
  return data || null;
}

export async function reportCheatingViolation({
  attemptId,
  quizId,
  user,
  reason,
}) {
  const supabase = getSupabase();
  if (!supabase || !user) return null;

  const { data, error } = await supabase.rpc('report_cheating_violation', {
    p_quiz_id: quizId || '',
    p_attempt_id: attemptId || null,
    p_reason: reason || 'Suspicious activity detected',
  });
  if (error) throw error;
  return data || null;
}

export async function deleteQuizAttempt(attemptId) {
  const supabase = getSupabase();
  if (!supabase || !attemptId) throw new Error('Supabase not configured');
  const { error } = await supabase.from('quiz_attempts').delete().eq('id', attemptId);
  if (error) throw error;
}

export async function fetchAttemptById(attemptId) {
  const supabase = getSupabase();
  if (!supabase || !attemptId) return null;
  const { data, error } = await supabase
    .from('quiz_attempts')
    .select('*')
    .eq('id', attemptId)
    .maybeSingle();
  if (error) return null;
  return data || null;
}

export async function getAttemptState(attemptId) {
  const supabase = getSupabase();
  if (!supabase || !attemptId) return null;
  const { data, error } = await supabase.rpc('get_attempt_state', {
    p_attempt_id: attemptId,
  });
  if (error) throw error;
  return data || null;
}

export async function adminSubmitAttempt(attemptId, note = '') {
  const supabase = getSupabase();
  if (!supabase || !attemptId) throw new Error('Supabase not configured');
  const { data, error } = await supabase.rpc('admin_submit_attempt', {
    p_attempt_id: attemptId,
    p_note: note || null,
  });
  if (error) throw error;
  return data;
}

export async function adminAllowRetake(attemptId, note = '') {
  const supabase = getSupabase();
  if (!supabase || !attemptId) throw new Error('Supabase not configured');
  const { data, error } = await supabase.rpc('admin_allow_retake', {
    p_attempt_id: attemptId,
    p_note: note || null,
  });
  if (error) throw error;
  return data;
}

export async function getAttemptReview(attemptId) {
  const supabase = getSupabase();
  if (!supabase || !attemptId) return null;
  const { data, error } = await supabase.rpc('get_attempt_review', {
    p_attempt_id: attemptId,
  });
  if (error) throw error;
  return data || null;
}

export async function warnAndContinueAttempt(
  attemptId,
  { warningMessage = '', note = '' } = {}
) {
  const supabase = getSupabase();
  if (!supabase || !attemptId) throw new Error('Supabase not configured');
  const resolvedNote = (note || warningMessage || '').trim() || null;
  const { data, error } = await supabase.rpc('admin_warn_continue', {
    p_attempt_id: attemptId,
    p_note: resolvedNote,
  });
  if (error) throw error;
  return data;
}

let realtimeChannelSeq = 0;

function nextChannelName(base) {
  realtimeChannelSeq += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${base}-${realtimeChannelSeq}-${rand}`;
}

export function subscribeAttemptUpdates(attemptId, onAttemptUpdate) {
  const supabase = getSupabase();
  if (!supabase || !attemptId) return () => {};

  const channel = supabase
    .channel(nextChannelName(`attempt-watch-${attemptId}`))
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'quiz_attempts', filter: `id=eq.${attemptId}` },
      (payload) => {
        if (payload?.new) {
          onAttemptUpdate?.(payload.new);
        }
      }
    );

  channel.subscribe();

  return () => {
    try {
      supabase.removeChannel(channel);
    } catch {
      // Ignore cleanup errors
    }
  };
}

export async function fetchAllQuizAttempts({ quizIds = null } = {}) {
  const supabase = getSupabase();
  if (!supabase) return [];
  if (Array.isArray(quizIds) && quizIds.length === 0) {
    return [];
  }
  let query = supabase
    .from('quiz_attempts')
    .select('*')
    .order('started_at', { ascending: false })
    .limit(200);
  if (Array.isArray(quizIds)) {
    query = query.in('quiz_id', quizIds);
  }
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export function subscribeAdminUpdates({ onAttemptChange, onProfileChange, onMentorRequestChange } = {}) {
  const supabase = getSupabase();
  if (!supabase) return () => {};

  const channel = supabase
    .channel(nextChannelName('admin-realtime-monitor'))
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'quiz_attempts' },
      (payload) => onAttemptChange?.(payload)
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'profiles' },
      (payload) => onProfileChange?.(payload)
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'mentor_requests' },
      (payload) => onMentorRequestChange?.(payload)
    );

  channel.subscribe();

  return () => {
    try {
      supabase.removeChannel(channel);
    } catch {
      // Ignore cleanup errors
    }
  };
}

// ==================== Mentor Approval RPCs ====================

export async function requestMentorAccess({ fullName, institution = '', reason }) {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase not configured');
  const { data, error } = await supabase.rpc('request_mentor_access', {
    p_full_name: fullName,
    p_institution: institution || '',
    p_reason: reason,
  });
  if (error) throw error;
  return data;
}

export async function getMyMentorStatus() {
  const supabase = getSupabase();
  if (!supabase) return { role: 'user', latest_request: null };
  const { data, error } = await supabase.rpc('get_my_mentor_status');
  if (error) throw error;
  return data || { role: 'user', latest_request: null };
}

export async function fetchAllMentorRequests() {
  const supabase = getSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('mentor_requests')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function adminDecideMentorRequest(requestId, approve, note = '') {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase not configured');
  const { data, error } = await supabase.rpc('admin_decide_mentor_request', {
    p_request_id: requestId,
    p_approve: Boolean(approve),
    p_note: note || null,
  });
  if (error) throw error;
  return data;
}

export async function adminRevokeMentor(userId) {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase not configured');
  const { data, error } = await supabase.rpc('admin_revoke_mentor', {
    p_user_id: userId,
  });
  if (error) throw error;
  return data;
}

export function subscribeMyMentorRequests(userId, onChange) {
  const supabase = getSupabase();
  if (!supabase || !userId) return () => {};

  const channel = supabase
    .channel(nextChannelName(`my-mentor-req-${userId}`))
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'mentor_requests', filter: `user_id=eq.${userId}` },
      (payload) => onChange?.(payload)
    );

  channel.subscribe();

  return () => {
    try {
      supabase.removeChannel(channel);
    } catch {
      // Ignore cleanup errors
    }
  };
}

// ==================== Global App Settings (Read-Only Mode) ====================

export async function fetchAppSettings() {
  const supabase = getSupabase();
  if (!supabase) return { read_only_mode: false };
  const { data, error } = await supabase
    .from('app_settings')
    .select('*')
    .eq('id', 'global')
    .maybeSingle();
  if (error) return { read_only_mode: false };
  return data || { read_only_mode: false };
}

export async function setReadOnlyMode(enabled, adminEmail = '') {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase not configured');
  const { data, error } = await supabase
    .from('app_settings')
    .upsert(
      {
        id: 'global',
        read_only_mode: Boolean(enabled),
        updated_at: new Date().toISOString(),
        updated_by: (adminEmail || '').toLowerCase() || null,
      },
      { onConflict: 'id' }
    )
    .select()
    .single();
  if (error) throw error;
  return data;
}

export function subscribeAppSettings(onSettingsChange) {
  const supabase = getSupabase();
  if (!supabase) return () => {};

  const channel = supabase
    .channel(nextChannelName('global-app-settings'))
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'app_settings', filter: 'id=eq.global' },
      (payload) => {
        if (payload?.new) {
          onSettingsChange?.(payload.new);
        }
      }
    );

  channel.subscribe();

  return () => {
    try {
      supabase.removeChannel(channel);
    } catch {
      // Ignore cleanup errors
    }
  };
}
