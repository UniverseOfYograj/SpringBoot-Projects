import { defaultSessionStore, type SessionStore } from './session';
import type { AuthErrorReason, AuthResponse, AuthSyncMessage } from './types';

export const AUTH_REFRESH_LOCK_NAME = 'railora_auth_refresh';
export const AUTH_SYNC_CHANNEL_NAME = 'railora_auth_sync';
export const REFRESH_LOCK_STORAGE_KEY = 'railora_refresh_lock';
export const REFRESH_REQUEST_TIMEOUT_MS = 90_000;
export const SLOW_WAKEUP_THRESHOLD_MS = 3_000;
export const FALLBACK_LOCK_WAIT_MS = 5_000;

interface FallbackRefreshLease {
  owner: string;
  expiresAtMs: number;
}

export type AuthSyncEvent =
  | { type: 'TOKEN_REFRESHED'; accessToken: string; generation: number }
  | { type: 'LOGOUT'; reason?: AuthErrorReason; notice?: string; generation?: number }
  | { type: 'SESSION_INVALIDATED'; reason: AuthErrorReason; notice: string }
  | { type: 'TRANSIENT_ERROR'; error: unknown };

export type AuthSyncListener = (event: AuthSyncEvent) => void;

export type HydrationOutcome =
  | { status: 'hydrated'; accessToken: string }
  | { status: 'unauthenticated'; reason?: AuthErrorReason; notice?: string }
  | { status: 'transient-error'; hasLegacySession: boolean; error: unknown };

export interface LockManagerLike {
  request: <T>(name: string, callback: () => Promise<T>) => Promise<T>;
}

export interface BroadcastChannelLike {
  postMessage: (message: unknown) => void;
  close: () => void;
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
}

export interface AuthSyncCoordinatorOptions {
  getLocks?: () => LockManagerLike | undefined;
  createChannel?: (name: string) => BroadcastChannelLike | null;
  now?: () => number;
  yieldTick?: () => Promise<void>;
  slowWakeUpMs?: number;
  fallbackLockWaitMs?: number;
  fallbackLockLeaseMs?: number;
}

export function getErrorHttpStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const withResponse = error as { response?: { status?: unknown }; status?: unknown };
  if (typeof withResponse.response?.status === 'number') {
    return withResponse.response.status;
  }
  if (typeof withResponse.status === 'number') {
    return withResponse.status;
  }
  return undefined;
}

export function getErrorMessage(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  const record = error as {
    message?: unknown;
    response?: { data?: { message?: unknown; error?: unknown } };
  };
  const parts = [
    record.response?.data?.message,
    record.response?.data?.error,
    record.message,
  ].filter((value): value is string => typeof value === 'string');
  return parts.join(' ').toLowerCase();
}

export function isDefinitiveAuthError(error: unknown): boolean {
  const status = getErrorHttpStatus(error);
  if (status === 400 || status === 401 || status === 403) {
    return true;
  }
  if (error && typeof error === 'object' && 'code' in error && (error as { code?: unknown }).code === 'invalid-credentials') {
    return true;
  }
  return false;
}

export function isMissingRefreshTokenRejection(error: unknown): boolean {
  const status = getErrorHttpStatus(error);
  if (status !== 401) return false;
  return getErrorMessage(error).includes('refresh token is required');
}

function createAuthRejectionError(message: string, status: number = 401): Error & {
  response: { status: number; data: { message: string } };
} {
  return Object.assign(new Error(message), {
    response: { status, data: { message } },
  });
}

let senderSeq = 0;
function nextSenderId(): string {
  senderSeq += 1;
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${crypto.randomUUID()}-${senderSeq}`;
  }
  return `railora-tab-${Date.now()}-${senderSeq}`;
}

function defaultGetLocks(): LockManagerLike | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const locks = (navigator as Navigator & { locks?: LockManagerLike }).locks;
  return locks && typeof locks.request === 'function' ? locks : undefined;
}

function defaultCreateChannel(name: string): BroadcastChannelLike | null {
  try {
    if (typeof globalThis.BroadcastChannel === 'function') {
      return new globalThis.BroadcastChannel(name);
    }
    return null;
  } catch {
    return null;
  }
}

function defaultYieldTick(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export interface AuthSyncCoordinator {
  subscribe: (listener: AuthSyncListener) => () => void;
  ensureChannelConnected: () => void;
  close: () => void;
  commitAuthenticatedSession: (response: AuthResponse) => void;
  broadcastLogout: (options?: { reason?: AuthErrorReason; notice?: string }) => number;
  coordinateRefresh: (params: {
    failedToken?: string | null;
    executeRefresh: () => Promise<AuthResponse | undefined>;
  }) => Promise<string>;
  runCoordinatedHydration: (params: {
    executeRefresh: (legacyRefreshToken?: string) => Promise<AuthResponse | undefined>;
    onSlowWakeUp?: () => void;
  }) => Promise<HydrationOutcome>;
}

/**
 * Three-layer refresh & cross-tab authentication coordinator:
 * 1. Per-tab single-flight promise mutex.
 * 2. Cross-tab exclusive Web Lock (`railora_auth_refresh`).
 * 3. Cross-tab `BroadcastChannel` (`railora_auth_sync`) + non-secret metadata generation check.
 */
export function createAuthSyncCoordinator(
  sessionStore: SessionStore = defaultSessionStore,
  options: AuthSyncCoordinatorOptions = {},
): AuthSyncCoordinator {
  const senderId = nextSenderId();
  const getLocks = options.getLocks ?? defaultGetLocks;
  const createChannel = options.createChannel ?? defaultCreateChannel;
  const now = options.now ?? (() => Date.now());
  const yieldTick = options.yieldTick ?? defaultYieldTick;
  const slowWakeUpMs = options.slowWakeUpMs ?? SLOW_WAKEUP_THRESHOLD_MS;
  const fallbackLockWaitMs = options.fallbackLockWaitMs ?? FALLBACK_LOCK_WAIT_MS;
  const fallbackLockLeaseMs = options.fallbackLockLeaseMs ?? REFRESH_REQUEST_TIMEOUT_MS;

  const listeners = new Set<AuthSyncListener>();
  let channel: BroadcastChannelLike | null = null;
  let inFlightRefreshPromise: Promise<string> | null = null;
  let inFlightHydrationPromise: Promise<HydrationOutcome> | null = null;
  const activePeerLocks = new Map<string, number>();

  function readFallbackLease(): FallbackRefreshLease | null {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return null;
      const raw = window.localStorage.getItem(REFRESH_LOCK_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<FallbackRefreshLease>;
      if (
        typeof parsed.owner === 'string' &&
        parsed.owner.length > 0 &&
        typeof parsed.expiresAtMs === 'number' &&
        Number.isFinite(parsed.expiresAtMs)
      ) {
        if (parsed.expiresAtMs <= now()) {
          window.localStorage.removeItem(REFRESH_LOCK_STORAGE_KEY);
          return null;
        }
        return { owner: parsed.owner, expiresAtMs: parsed.expiresAtMs };
      }
      return null;
    } catch {
      return null;
    }
  }

  function writeFallbackLease(lease: FallbackRefreshLease): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(REFRESH_LOCK_STORAGE_KEY, JSON.stringify(lease));
      }
    } catch {
      // Ignore storage write failures in restricted environments
    }
  }

  function clearFallbackLease(expectedOwner: string): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      const current = readFallbackLease();
      if (!current || current.owner === expectedOwner) {
        window.localStorage.removeItem(REFRESH_LOCK_STORAGE_KEY);
      }
    } catch {
      // Ignore storage cleanup failures
    }
  }

  function hasActivePeerRefreshLock(): boolean {
    const currentNow = now();
    for (const [peerId, expiresAt] of Array.from(activePeerLocks.entries())) {
      if (expiresAt <= currentNow) {
        activePeerLocks.delete(peerId);
      } else {
        return true;
      }
    }
    const stored = readFallbackLease();
    return Boolean(stored && stored.owner !== senderId);
  }

  function emit(event: AuthSyncEvent): void {
    for (const listener of Array.from(listeners)) {
      listener(event);
    }
  }

  function handleIncomingMessage(raw: unknown): void {
    if (!raw || typeof raw !== 'object') return;
    const msg = raw as Partial<AuthSyncMessage>;
    if (msg.senderId === senderId) return;

    if (msg.type === 'REFRESH_STARTED') {
      if (typeof msg.senderId === 'string' && typeof msg.expiresAtMs === 'number') {
        activePeerLocks.set(msg.senderId, msg.expiresAtMs);
      }
      return;
    }

    if (msg.type === 'REFRESH_FINISHED') {
      if (typeof msg.senderId === 'string') {
        activePeerLocks.delete(msg.senderId);
      }
      return;
    }

    if (msg.type === 'TOKEN_REFRESHED') {
      if (typeof msg.senderId === 'string') {
        activePeerLocks.delete(msg.senderId);
      }
      if (
        typeof msg.accessToken !== 'string' ||
        typeof msg.generation !== 'number'
      ) {
        return;
      }
      const applied = sessionStore.applyRemoteRefresh(
        {
          accessToken: msg.accessToken,
          tokenType: msg.tokenType,
          expiresIn: msg.expiresIn,
          expiresAtMs: msg.expiresAtMs,
          generation: msg.generation,
          refreshedAtMs: msg.refreshedAtMs,
        },
        now(),
      );
      if (applied) {
        emit({
          type: 'TOKEN_REFRESHED',
          accessToken: msg.accessToken,
          generation: msg.generation,
        });
      }
      return;
    }

    if (msg.type === 'LOGOUT') {
      const applied = sessionStore.applyRemoteLogout(msg.generation);
      if (applied) {
        emit({
          type: 'LOGOUT',
          reason: msg.reason,
          notice: msg.notice,
          generation: msg.generation,
        });
      }
    }
  }

  function ensureChannelConnected(): void {
    if (channel) return;
    const nextChannel = createChannel(AUTH_SYNC_CHANNEL_NAME);
    if (!nextChannel) return;
    nextChannel.onmessage = (event: MessageEvent<unknown>) => {
      handleIncomingMessage(event.data);
    };
    channel = nextChannel;
  }

  function postSyncMessage(message: AuthSyncMessage): void {
    ensureChannelConnected();
    try {
      channel?.postMessage(message);
    } catch {
      // Ignore closed/unsupported channel errors
    }
  }

  function close(): void {
    if (channel) {
      try {
        channel.onmessage = null;
        channel.close();
      } catch {
        // Ignore close errors
      }
      channel = null;
    }
  }

  async function withRefreshLock<T>(task: () => Promise<T>): Promise<T> {
    ensureChannelConnected();
    const locks = getLocks();
    if (locks) {
      return locks.request(AUTH_REFRESH_LOCK_NAME, task);
    }

    // Best-effort fallback when Web Locks are unavailable (legacy browsers):
    // wait for any active peer lease instead of firing parallel refresh rotations,
    // and fail closed if contention persists past the wait budget.
    const metaOnEntry = sessionStore.readRefreshMeta()?.generation ?? 0;
    const waitDeadline = now() + fallbackLockWaitMs;
    let pollCount = 0;
    const maxPolls = 500;
    while (hasActivePeerRefreshLock()) {
      const latestMetaGen = sessionStore.readRefreshMeta()?.generation ?? 0;
      if (latestMetaGen > metaOnEntry) {
        break;
      }
      if (now() >= waitDeadline || pollCount >= maxPolls) {
        throw createAuthRejectionError(
          'Session refresh is already in progress in another tab. Please retry.',
          503,
        );
      }
      pollCount += 1;
      await yieldTick();
    }

    const leaseExpiresAt = now() + fallbackLockLeaseMs;
    writeFallbackLease({ owner: senderId, expiresAtMs: leaseExpiresAt });
    postSyncMessage({ type: 'REFRESH_STARTED', senderId, expiresAtMs: leaseExpiresAt });

    try {
      return await task();
    } finally {
      clearFallbackLease(senderId);
      postSyncMessage({ type: 'REFRESH_FINISHED', senderId });
    }
  }

  function publishTokenRefreshed(response: AuthResponse): {
    accessToken: string;
    generation: number;
    expiresAtMs: number;
    refreshedAtMs: number;
  } {
    const currentNow = now();
    const metaGen = sessionStore.readRefreshMeta()?.generation ?? 0;
    const nextGen = Math.max(metaGen, sessionStore.getGeneration()) + 1;
    const snapshot = sessionStore.setSession(response, {
      generation: nextGen,
      refreshedAtMs: currentNow,
      now: currentNow,
    });
    sessionStore.removeLegacySession();
    sessionStore.writeRefreshMeta({
      generation: snapshot.generation,
      refreshedAtMs: snapshot.refreshedAtMs,
      loggedOut: false,
    });

    postSyncMessage({
      type: 'TOKEN_REFRESHED',
      senderId,
      accessToken: snapshot.session.accessToken,
      tokenType: snapshot.session.tokenType,
      expiresIn: snapshot.session.expiresIn,
      expiresAtMs: snapshot.expiresAtMs,
      generation: snapshot.generation,
      refreshedAtMs: snapshot.refreshedAtMs,
    });

    return {
      accessToken: snapshot.session.accessToken,
      generation: snapshot.generation,
      expiresAtMs: snapshot.expiresAtMs,
      refreshedAtMs: snapshot.refreshedAtMs,
    };
  }

  function commitAuthenticatedSession(response: AuthResponse): void {
    ensureChannelConnected();
    const published = publishTokenRefreshed(response);
    emit({
      type: 'TOKEN_REFRESHED',
      accessToken: published.accessToken,
      generation: published.generation,
    });
  }

  function broadcastLogout(opts?: { reason?: AuthErrorReason; notice?: string }): number {
    ensureChannelConnected();
    const generation = sessionStore.invalidateSession();
    const currentNow = now();
    sessionStore.writeRefreshMeta({
      generation,
      refreshedAtMs: currentNow,
      loggedOut: true,
    });
    postSyncMessage({
      type: 'LOGOUT',
      senderId,
      generation,
      reason: opts?.reason,
      notice: opts?.notice,
    });
    return generation;
  }

  function subscribe(listener: AuthSyncListener): () => void {
    ensureChannelConnected();
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  async function coordinateRefresh(params: {
    failedToken?: string | null;
    executeRefresh: () => Promise<AuthResponse | undefined>;
  }): Promise<string> {
    if (inFlightRefreshPromise) {
      return inFlightRefreshPromise;
    }

    inFlightRefreshPromise = (async () => {
      const metaBeforeWait = sessionStore.readRefreshMeta();

      return withRefreshLock(async () => {
        // Re-check whether a peer tab already delivered a fresh token via BroadcastChannel.
        if (sessionStore.isTokenFreshForReplacement(params.failedToken, now())) {
          return sessionStore.getAccessToken()!;
        }

        const metaAfterWait = sessionStore.readRefreshMeta();
        if (
          metaAfterWait &&
          metaAfterWait.generation > (metaBeforeWait?.generation ?? 0)
        ) {
          if (metaAfterWait.loggedOut) {
            sessionStore.invalidateSession({ generation: metaAfterWait.generation });
            const notice = 'Your session ended. Please sign in again.';
            emit({ type: 'SESSION_INVALIDATED', reason: 'session-expired', notice });
            throw createAuthRejectionError(notice, 401);
          }

          // Peer tab committed a refresh; allow pending BroadcastChannel delivery one tick.
          await yieldTick();
          if (sessionStore.isTokenFreshForReplacement(params.failedToken, now())) {
            return sessionStore.getAccessToken()!;
          }
        }

        try {
          const response = await params.executeRefresh();
          if (!response || !response.accessToken) {
            throw createAuthRejectionError('Refresh token is required', 401);
          }
          const published = publishTokenRefreshed(response);
          emit({
            type: 'TOKEN_REFRESHED',
            accessToken: published.accessToken,
            generation: published.generation,
          });
          return published.accessToken;
        } catch (error) {
          if (isDefinitiveAuthError(error)) {
            const msg = getErrorMessage(error);
            const reason: AuthErrorReason =
              msg.includes('revoked') || msg.includes('reuse') ? 'reuse-detected' : 'session-expired';
            const notice =
              reason === 'reuse-detected'
                ? 'Your session ended for security. Please sign in again.'
                : 'Your session expired. Please sign in again.';
            broadcastLogout({ reason, notice });
            emit({ type: 'SESSION_INVALIDATED', reason, notice });
          } else {
            emit({ type: 'TRANSIENT_ERROR', error });
          }
          throw error;
        }
      });
    })().finally(() => {
      inFlightRefreshPromise = null;
    });

    return inFlightRefreshPromise;
  }

  async function runCoordinatedHydration(params: {
    executeRefresh: (legacyRefreshToken?: string) => Promise<AuthResponse | undefined>;
    onSlowWakeUp?: () => void;
  }): Promise<HydrationOutcome> {
    if (inFlightHydrationPromise) {
      return inFlightHydrationPromise;
    }

    inFlightHydrationPromise = (async () => {
      const metaBeforeWait = sessionStore.readRefreshMeta();

      return withRefreshLock(async (): Promise<HydrationOutcome> => {
        if (sessionStore.isTokenFreshForReplacement(null, now())) {
          return { status: 'hydrated', accessToken: sessionStore.getAccessToken()! };
        }

        const metaAfterWait = sessionStore.readRefreshMeta();
        if (
          metaAfterWait &&
          !metaAfterWait.loggedOut &&
          metaAfterWait.generation > (metaBeforeWait?.generation ?? 0)
        ) {
          await yieldTick();
          if (sessionStore.isTokenFreshForReplacement(null, now())) {
            return { status: 'hydrated', accessToken: sessionStore.getAccessToken()! };
          }
        }

        const legacy = sessionStore.readLegacySession();
        if (legacy.rawPresent && (legacy.corrupt || !legacy.session?.refreshToken?.trim())) {
          sessionStore.removeLegacySession();
        }
        const legacyRefreshToken = legacy.session?.refreshToken?.trim() || undefined;

        let slowTimer: ReturnType<typeof setTimeout> | null = null;
        if (params.onSlowWakeUp) {
          slowTimer = setTimeout(() => {
            params.onSlowWakeUp?.();
          }, slowWakeUpMs);
        }

        try {
          const response = await params.executeRefresh(legacyRefreshToken);
          if (legacyRefreshToken) {
            // Immediate cleanup after definitive 200 OK migration response.
            sessionStore.removeLegacySession();
          }
          if (!response || !response.accessToken) {
            return { status: 'unauthenticated' };
          }
          const published = publishTokenRefreshed(response);
          emit({
            type: 'TOKEN_REFRESHED',
            accessToken: published.accessToken,
            generation: published.generation,
          });
          return { status: 'hydrated', accessToken: published.accessToken };
        } catch (error) {
          if (isDefinitiveAuthError(error)) {
            if (legacyRefreshToken) {
              // Immediate cleanup after definitive 400/401/403 migration rejection.
              sessionStore.removeLegacySession();
              const notice =
                'Your previous session expired or ended for security. Please sign in again.';
              broadcastLogout({ reason: 'legacy-migration-failed', notice });
              return {
                status: 'unauthenticated',
                reason: 'legacy-migration-failed',
                notice,
              };
            }

            sessionStore.invalidateSession();
            if (!isMissingRefreshTokenRejection(error)) {
              const prevMeta = sessionStore.readRefreshMeta();
              const hadActiveMeta = Boolean(prevMeta && !prevMeta.loggedOut);
              const msg = getErrorMessage(error);
              const reason: AuthErrorReason =
                msg.includes('revoked') || msg.includes('reuse')
                  ? 'reuse-detected'
                  : 'session-expired';
              const notice =
                reason === 'reuse-detected'
                  ? 'Your session ended for security. Please sign in again.'
                  : 'Your session expired. Please sign in again.';
              broadcastLogout({ reason, notice: hadActiveMeta || reason === 'reuse-detected' ? notice : undefined });
              return hadActiveMeta || reason === 'reuse-detected'
                ? { status: 'unauthenticated', reason, notice }
                : { status: 'unauthenticated' };
            }
            return { status: 'unauthenticated' };
          }

          // Transient 5xx / timeout / network failure: keep legacy session for explicit user retry,
          // do not wipe cookie or auto-retry in a background storm.
          return {
            status: 'transient-error',
            hasLegacySession: Boolean(legacyRefreshToken),
            error,
          };
        } finally {
          if (slowTimer !== null) {
            clearTimeout(slowTimer);
          }
        }
      });
    })().finally(() => {
      inFlightHydrationPromise = null;
    });

    return inFlightHydrationPromise;
  }

  return {
    subscribe,
    ensureChannelConnected,
    close,
    commitAuthenticatedSession,
    broadcastLogout,
    coordinateRefresh,
    runCoordinatedHydration,
  };
}

export const authSync = createAuthSyncCoordinator(defaultSessionStore);
