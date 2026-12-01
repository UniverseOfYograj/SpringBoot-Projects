import type { AuthResponse, LegacyAuthSession, RefreshMeta } from './types';

export const LEGACY_AUTH_STORAGE_KEY = 'railora_auth_session';
export const REFRESH_META_STORAGE_KEY = 'railora_refresh_meta';
export const DEFAULT_ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000;
export const DEFAULT_REFRESH_SKEW_MS = 10_000;

export interface SessionSnapshot {
  session: AuthResponse;
  generation: number;
  expiresAtMs: number;
  refreshedAtMs: number;
}

export interface LegacySessionReadResult {
  rawPresent: boolean;
  session: LegacyAuthSession | null;
  corrupt: boolean;
}

export interface SessionStore {
  setSession: (
    session: AuthResponse,
    options?: { generation?: number; refreshedAtMs?: number; now?: number },
  ) => SessionSnapshot;
  getSession: () => AuthResponse | null;
  getSnapshot: () => SessionSnapshot | null;
  getAccessToken: () => string | null;
  getGeneration: () => number;
  isTokenFreshForReplacement: (failedToken?: string | null, now?: number) => boolean;
  applyRemoteRefresh: (
    payload: {
      accessToken: string;
      tokenType?: string;
      expiresIn?: number;
      expiresAtMs?: number;
      generation: number;
      refreshedAtMs?: number;
    },
    now?: number,
  ) => boolean;
  applyRemoteLogout: (generation?: number) => boolean;
  invalidateSession: (options?: { generation?: number }) => number;
  clearSession: () => void;
  readLegacySession: () => LegacySessionReadResult;
  removeLegacySession: () => void;
  readRefreshMeta: () => RefreshMeta | null;
  writeRefreshMeta: (meta: RefreshMeta) => void;
  clearRefreshMeta: () => void;
}

function sanitizeAuthResponse(session: AuthResponse): AuthResponse {
  return {
    accessToken: session.accessToken,
    tokenType: session.tokenType || 'Bearer',
    expiresIn:
      typeof session.expiresIn === 'number' && Number.isFinite(session.expiresIn) && session.expiresIn > 0
        ? session.expiresIn
        : DEFAULT_ACCESS_TOKEN_TTL_MS,
    message: session.message || '',
  };
}

function parseJwtExpiryMs(accessToken: string): number | null {
  try {
    const parts = accessToken.split('.');
    if (parts.length !== 3 || !parts[1]) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const decoded = typeof atob === 'function' ? atob(padded) : null;
    if (!decoded) return null;
    const payload = JSON.parse(decoded) as { exp?: unknown };
    if (typeof payload.exp === 'number' && Number.isFinite(payload.exp)) {
      return payload.exp * 1000;
    }
    return null;
  } catch {
    return null;
  }
}

function computeExpiresAtMs(accessToken: string, expiresIn: unknown, now: number): number {
  if (typeof expiresIn === 'number' && Number.isFinite(expiresIn) && expiresIn > 0) {
    return now + expiresIn;
  }
  const jwtExp = parseJwtExpiryMs(accessToken);
  if (jwtExp !== null) {
    return jwtExp;
  }
  return now + DEFAULT_ACCESS_TOKEN_TTL_MS;
}

function computeSkewMs(expiresInMs: number): number {
  if (!Number.isFinite(expiresInMs) || expiresInMs <= 0) {
    return 0;
  }
  return Math.min(DEFAULT_REFRESH_SKEW_MS, Math.floor(expiresInMs * 0.1));
}

function safeGetStorageItem(key: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetStorageItem(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Graceful fallback for restricted storage environments
  }
}

function safeRemoveStorageItem(key: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Graceful fallback for restricted storage environments
  }
}

/**
 * Creates an isolated in-memory authentication session store.
 *
 * Access tokens remain strictly in volatile JS memory and are never persisted
 * to localStorage, sessionStorage, or document.cookie.
 */
export function createSessionStore(): SessionStore {
  let currentSession: AuthResponse | null = null;
  let currentGeneration = 0;
  let currentExpiresAtMs = 0;
  let currentRefreshedAtMs = 0;

  function readRefreshMeta(): RefreshMeta | null {
    const raw = safeGetStorageItem(REFRESH_META_STORAGE_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<RefreshMeta>;
      if (
        typeof parsed.generation === 'number' &&
        Number.isFinite(parsed.generation) &&
        typeof parsed.refreshedAtMs === 'number' &&
        Number.isFinite(parsed.refreshedAtMs)
      ) {
        return {
          generation: parsed.generation,
          refreshedAtMs: parsed.refreshedAtMs,
          loggedOut: Boolean(parsed.loggedOut),
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  function writeRefreshMeta(meta: RefreshMeta): void {
    // Store only non-secret monotonic coordination metadata (never tokens or PII).
    safeSetStorageItem(
      REFRESH_META_STORAGE_KEY,
      JSON.stringify({
        generation: meta.generation,
        refreshedAtMs: meta.refreshedAtMs,
        ...(meta.loggedOut ? { loggedOut: true } : {}),
      }),
    );
  }

  function clearRefreshMeta(): void {
    safeRemoveStorageItem(REFRESH_META_STORAGE_KEY);
  }

  function readLegacySession(): LegacySessionReadResult {
    const raw = safeGetStorageItem(LEGACY_AUTH_STORAGE_KEY);
    if (raw === null) {
      return { rawPresent: false, session: null, corrupt: false };
    }
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object') {
        return { rawPresent: true, session: null, corrupt: true };
      }
      const record = parsed as Record<string, unknown>;
      return {
        rawPresent: true,
        session: {
          accessToken: typeof record.accessToken === 'string' ? record.accessToken : undefined,
          refreshToken: typeof record.refreshToken === 'string' ? record.refreshToken : undefined,
          tokenType: typeof record.tokenType === 'string' ? record.tokenType : undefined,
          expiresIn: typeof record.expiresIn === 'number' ? record.expiresIn : undefined,
          message: typeof record.message === 'string' ? record.message : undefined,
        },
        corrupt: false,
      };
    } catch {
      return { rawPresent: true, session: null, corrupt: true };
    }
  }

  function removeLegacySession(): void {
    safeRemoveStorageItem(LEGACY_AUTH_STORAGE_KEY);
  }

  function setSession(
    session: AuthResponse,
    options?: { generation?: number; refreshedAtMs?: number; now?: number },
  ): SessionSnapshot {
    const now = options?.now ?? Date.now();
    const sanitized = sanitizeAuthResponse(session);
    const nextGeneration =
      options?.generation !== undefined
        ? Math.max(options.generation, currentGeneration)
        : Math.max(readRefreshMeta()?.generation ?? 0, currentGeneration) + 1;

    currentSession = sanitized;
    currentGeneration = nextGeneration;
    currentExpiresAtMs = computeExpiresAtMs(sanitized.accessToken, session.expiresIn, now);
    currentRefreshedAtMs = options?.refreshedAtMs ?? now;

    return {
      session: sanitized,
      generation: currentGeneration,
      expiresAtMs: currentExpiresAtMs,
      refreshedAtMs: currentRefreshedAtMs,
    };
  }

  function getSession(): AuthResponse | null {
    return currentSession;
  }

  function getSnapshot(): SessionSnapshot | null {
    if (!currentSession) return null;
    return {
      session: currentSession,
      generation: currentGeneration,
      expiresAtMs: currentExpiresAtMs,
      refreshedAtMs: currentRefreshedAtMs,
    };
  }

  function getAccessToken(): string | null {
    return currentSession?.accessToken ?? null;
  }

  function getGeneration(): number {
    return currentGeneration;
  }

  function isTokenFreshForReplacement(failedToken?: string | null, now: number = Date.now()): boolean {
    if (!currentSession) return false;
    if (failedToken && currentSession.accessToken === failedToken) return false;
    const skewMs = computeSkewMs(currentSession.expiresIn);
    return currentExpiresAtMs > now + skewMs;
  }

  function applyRemoteRefresh(
    payload: {
      accessToken: string;
      tokenType?: string;
      expiresIn?: number;
      expiresAtMs?: number;
      generation: number;
      refreshedAtMs?: number;
    },
    now: number = Date.now(),
  ): boolean {
    if (!payload.accessToken || typeof payload.accessToken !== 'string') {
      return false;
    }
    if (!Number.isFinite(payload.generation)) {
      return false;
    }

    const incomingRefreshedAtMs = payload.refreshedAtMs ?? now;
    const incomingExpiresAtMs =
      typeof payload.expiresAtMs === 'number' && Number.isFinite(payload.expiresAtMs)
        ? payload.expiresAtMs
        : computeExpiresAtMs(payload.accessToken, payload.expiresIn, incomingRefreshedAtMs);

    // Never accept an already-expired token broadcast.
    if (incomingExpiresAtMs <= now) {
      return false;
    }

    // Reject stale generations strictly (including broadcasts from before a logout or newer refresh).
    if (payload.generation < currentGeneration) {
      return false;
    }

    if (payload.generation === currentGeneration && currentSession !== null) {
      if (incomingRefreshedAtMs < currentRefreshedAtMs) {
        return false;
      }
      if (incomingRefreshedAtMs === currentRefreshedAtMs && incomingExpiresAtMs <= currentExpiresAtMs) {
        return false;
      }
    }

    if (payload.generation === currentGeneration && currentSession === null && currentGeneration > 0) {
      // Same generation as a prior logout or cleared session must not resurrect it.
      return false;
    }

    const sanitized = sanitizeAuthResponse({
      accessToken: payload.accessToken,
      tokenType: payload.tokenType ?? 'Bearer',
      expiresIn: payload.expiresIn ?? Math.max(1, incomingExpiresAtMs - now),
      message: 'Token refreshed',
    });

    currentSession = sanitized;
    currentGeneration = payload.generation;
    currentExpiresAtMs = incomingExpiresAtMs;
    currentRefreshedAtMs = incomingRefreshedAtMs;
    return true;
  }

  function applyRemoteLogout(generation?: number): boolean {
    if (typeof generation === 'number' && Number.isFinite(generation)) {
      if (generation < currentGeneration) {
        return false;
      }
      currentGeneration = generation;
    } else {
      currentGeneration = Math.max(readRefreshMeta()?.generation ?? 0, currentGeneration) + 1;
    }

    currentSession = null;
    currentExpiresAtMs = 0;
    currentRefreshedAtMs = 0;
    removeLegacySession();
    return true;
  }

  function invalidateSession(options?: { generation?: number }): number {
    const nextGeneration =
      options?.generation !== undefined
        ? Math.max(options.generation, currentGeneration)
        : Math.max(readRefreshMeta()?.generation ?? 0, currentGeneration) + 1;

    currentSession = null;
    currentGeneration = nextGeneration;
    currentExpiresAtMs = 0;
    currentRefreshedAtMs = 0;
    removeLegacySession();
    return nextGeneration;
  }

  function clearSession(): void {
    currentSession = null;
    currentGeneration = 0;
    currentExpiresAtMs = 0;
    currentRefreshedAtMs = 0;
    removeLegacySession();
    clearRefreshMeta();
  }

  return {
    setSession,
    getSession,
    getSnapshot,
    getAccessToken,
    getGeneration,
    isTokenFreshForReplacement,
    applyRemoteRefresh,
    applyRemoteLogout,
    invalidateSession,
    clearSession,
    readLegacySession,
    removeLegacySession,
    readRefreshMeta,
    writeRefreshMeta,
    clearRefreshMeta,
  };
}

export const defaultSessionStore = createSessionStore();

export function setSession(
  session: AuthResponse,
  options?: { generation?: number; refreshedAtMs?: number; now?: number },
): SessionSnapshot {
  return defaultSessionStore.setSession(session, options);
}

export function getSession(): AuthResponse | null {
  return defaultSessionStore.getSession();
}

export function getAccessToken(): string | null {
  return defaultSessionStore.getAccessToken();
}

export function clearSession(): void {
  defaultSessionStore.clearSession();
}
