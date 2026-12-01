// Live API request & rate-limit tracker for GitHub REST API and Google Gemini API.
import { useEffect, useState } from 'react';

const STORAGE_KEY = 'rqg_api_stats_v1';
export const DEFAULT_GEMINI_DAILY_LIMIT = 250;
export const DEFAULT_GEMINI_RPM_LIMIT = 15;

function getTodayKey() {
  return new Date().toISOString().slice(0, 10);
}

const defaultStats = {
  github: {
    limit: 60,
    remaining: null,
    used: 0,
    resetAt: null,
    authenticated: false,
    requestsThisSession: 0,
    lastUpdatedAt: null,
  },
  gemini: {
    requestsThisSession: 0,
    requestsToday: 0,
    todayDate: getTodayKey(),
    dailyLimit: DEFAULT_GEMINI_DAILY_LIMIT,
    rpmLimit: DEFAULT_GEMINI_RPM_LIMIT,
    recentTimestamps: [],
    requestsTotal: 0,
    successfulRequests: 0,
    rateLimitHits: 0,
    tokensUsedSession: 0,
    lastModel: '',
    lastUpdatedAt: null,
  },
};

function pruneOldTimestamps(timestamps, now = Date.now()) {
  if (!Array.isArray(timestamps)) return [];
  return timestamps.filter((ts) => typeof ts === 'number' && now - ts < 60_000);
}

function loadInitialStats() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(defaultStats);
    const parsed = JSON.parse(raw);
    const today = getTodayKey();
    const savedGemini = parsed.gemini || {};
    const sameDay = savedGemini.todayDate === today;
    return {
      github: {
        ...defaultStats.github,
        ...(parsed.github || {}),
        requestsThisSession: 0,
      },
      gemini: {
        ...defaultStats.gemini,
        ...savedGemini,
        todayDate: today,
        requestsToday: sameDay ? Number(savedGemini.requestsToday) || 0 : 0,
        recentTimestamps: pruneOldTimestamps(savedGemini.recentTimestamps),
        requestsThisSession: 0,
        tokensUsedSession: 0,
      },
    };
  } catch {
    return structuredClone(defaultStats);
  }
}

let currentStats = typeof window !== 'undefined' ? loadInitialStats() : structuredClone(defaultStats);
const listeners = new Set();

function persistAndNotify() {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(currentStats));
    }
  } catch {
    // Ignore storage errors
  }
  for (const listener of listeners) {
    listener(currentStats);
  }
}

export function getApiStatsSnapshot() {
  return currentStats;
}

export function getGeminiQuotaSummary(gemini = currentStats.gemini) {
  const dailyLimit = Number(gemini?.dailyLimit) || DEFAULT_GEMINI_DAILY_LIMIT;
  const rpmLimit = Number(gemini?.rpmLimit) || DEFAULT_GEMINI_RPM_LIMIT;
  const today = getTodayKey();
  const usedToday = gemini?.todayDate === today ? Number(gemini?.requestsToday) || 0 : 0;
  const usedLastMinute = pruneOldTimestamps(gemini?.recentTimestamps).length;
  return {
    dailyLimit,
    usedToday,
    remainingToday: Math.max(0, dailyLimit - usedToday),
    rpmLimit,
    usedLastMinute,
    remainingThisMinute: Math.max(0, rpmLimit - usedLastMinute),
  };
}

export function updateGitHubRateLimitFromHeaders(headers, { authenticated = false } = {}) {
  if (!headers) return;
  const limitRaw = headers.get?.('X-RateLimit-Limit');
  const remainingRaw = headers.get?.('X-RateLimit-Remaining');
  const usedRaw = headers.get?.('X-RateLimit-Used');
  const resetRaw = headers.get?.('X-RateLimit-Reset');

  const limit = limitRaw !== null ? Number(limitRaw) : currentStats.github.limit;
  const remaining = remainingRaw !== null ? Number(remainingRaw) : currentStats.github.remaining;
  const used = usedRaw !== null ? Number(usedRaw) : currentStats.github.used;
  const resetAt = resetRaw ? Number(resetRaw) * 1000 : currentStats.github.resetAt;

  currentStats = {
    ...currentStats,
    github: {
      ...currentStats.github,
      limit: Number.isFinite(limit) && limit > 0 ? limit : authenticated ? 5000 : 60,
      remaining: Number.isFinite(remaining) ? remaining : currentStats.github.remaining,
      used: Number.isFinite(used) ? used : currentStats.github.used,
      resetAt: Number.isFinite(resetAt) && resetAt > 0 ? resetAt : currentStats.github.resetAt,
      authenticated: Boolean(authenticated),
      requestsThisSession: currentStats.github.requestsThisSession + 1,
      lastUpdatedAt: Date.now(),
    },
  };
  persistAndNotify();
}

export function recordGitHubRawRequest() {
  currentStats = {
    ...currentStats,
    github: {
      ...currentStats.github,
      requestsThisSession: currentStats.github.requestsThisSession + 1,
      lastUpdatedAt: Date.now(),
    },
  };
  persistAndNotify();
}

export function recordGeminiRequest({ modelId = '', success = true, rateLimited = false, tokens = 0 } = {}) {
  const now = Date.now();
  const today = getTodayKey();
  const prevToday = currentStats.gemini.todayDate === today ? currentStats.gemini.requestsToday : 0;
  const recent = [...pruneOldTimestamps(currentStats.gemini.recentTimestamps, now), now];

  currentStats = {
    ...currentStats,
    gemini: {
      ...currentStats.gemini,
      requestsThisSession: currentStats.gemini.requestsThisSession + 1,
      requestsToday: prevToday + 1,
      todayDate: today,
      recentTimestamps: recent,
      requestsTotal: currentStats.gemini.requestsTotal + 1,
      successfulRequests: currentStats.gemini.successfulRequests + (success ? 1 : 0),
      rateLimitHits: currentStats.gemini.rateLimitHits + (rateLimited ? 1 : 0),
      tokensUsedSession: currentStats.gemini.tokensUsedSession + (Number(tokens) || 0),
      lastModel: modelId || currentStats.gemini.lastModel,
      lastUpdatedAt: now,
    },
  };
  persistAndNotify();
}

export function resetSessionApiStats() {
  currentStats = structuredClone(defaultStats);
  persistAndNotify();
}

export function subscribeApiStats(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useApiStats() {
  const [stats, setStats] = useState(getApiStatsSnapshot);
  useEffect(() => {
    return subscribeApiStats((next) => setStats(next));
  }, []);
  return stats;
}
