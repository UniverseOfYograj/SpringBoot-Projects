import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { authApi } from './api';
import { purgeUserScopedCaches } from './cachePurge';
import { defaultSessionStore, getAccessToken, getSession } from './session';
import { authSync, isDefinitiveAuthError } from './sync';
import type { AuthState, LoginCredentials } from './types';

export interface AuthContextValue {
  state: AuthState;
  login: (credentials: LoginCredentials) => Promise<void>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  retrySession: () => Promise<void>;
}

const INACTIVITY_TIMEOUT_MS = 15 * 60 * 1000;
const LAST_ACTIVITY_STORAGE_KEY = 'railora_last_activity_ms';

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useContext(QueryClientContext);
  const queryClientRef = useRef(queryClient);
  queryClientRef.current = queryClient;

  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const stateRef = useRef<AuthState>(state);
  stateRef.current = state;

  const mountedRef = useRef(true);
  const loggingInRef = useRef(false);
  const hydrationRunIdRef = useRef(0);

  const runHydration = useCallback(async () => {
    const runId = ++hydrationRunIdRef.current;
    const isCurrentRun = () => mountedRef.current && hydrationRunIdRef.current === runId;

    setState({ status: 'loading' });

    const hydrateViaRefresh = async () => {
      const outcome = await authSync.runCoordinatedHydration({
        executeRefresh: async (legacyRefreshToken) => {
          if (typeof authApi.refresh !== 'function') {
            return undefined;
          }
          return authApi.refresh(legacyRefreshToken);
        },
        onSlowWakeUp: () => {
          if (isCurrentRun()) {
            setState((current) =>
              current.status === 'loading' ? { status: 'loading', isSlowWakeUp: true } : current,
            );
          }
        },
      });

      if (!isCurrentRun()) return;

      if (outcome.status === 'hydrated') {
        try {
          const user = await authApi.getCurrentUser(outcome.accessToken);
          if (isCurrentRun()) {
            setState({ status: 'authenticated', user });
          }
        } catch (error) {
          if (!isCurrentRun()) return;
          if (isDefinitiveAuthError(error)) {
            authSync.broadcastLogout({ reason: 'session-expired' });
            purgeUserScopedCaches(queryClientRef.current);
            setState({ status: 'unauthenticated' });
          } else {
            setState({
              status: 'error',
              message: 'Unable to verify your account right now. Please retry or sign in.',
              canRetry: true,
              hasLegacySession: false,
            });
          }
        }
        return;
      }

      if (outcome.status === 'transient-error') {
        setState({
          status: 'error',
          message:
            'Unable to verify your session right now. Check your connection and retry, or sign in again.',
          canRetry: true,
          hasLegacySession: outcome.hasLegacySession,
        });
        return;
      }

      if (outcome.reason) {
        purgeUserScopedCaches(queryClientRef.current);
      }
      setState({
        status: 'unauthenticated',
        notice: outcome.notice,
        reason: outcome.reason,
      });
    };

    const existingSession = getSession();
    if (existingSession?.accessToken) {
      try {
        const user = await authApi.getCurrentUser(existingSession.accessToken);
        if (isCurrentRun()) {
          setState({ status: 'authenticated', user });
        }
        return;
      } catch (error) {
        if (!isCurrentRun()) return;
        if (!isDefinitiveAuthError(error)) {
          setState({
            status: 'error',
            message: 'Unable to verify your account right now. Please retry or sign in.',
            canRetry: true,
            hasLegacySession: false,
          });
          return;
        }
        // In-memory token was rejected definitively; attempt silent cookie/migration recovery once.
        defaultSessionStore.invalidateSession();
      }
    }

    await hydrateViaRefresh();
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    authSync.ensureChannelConnected();

    const unsubscribe = authSync.subscribe((event) => {
      if (!mountedRef.current) return;

      if (event.type === 'LOGOUT' || event.type === 'SESSION_INVALIDATED') {
        purgeUserScopedCaches(queryClientRef.current);
        setState({
          status: 'unauthenticated',
          notice: event.notice,
          reason: event.reason,
        });
        return;
      }

      if (event.type === 'TOKEN_REFRESHED') {
        if (loggingInRef.current) return;
        if (stateRef.current.status !== 'authenticated') {
          void authApi.getCurrentUser(event.accessToken).then(
            (user) => {
              if (mountedRef.current) {
                setState({ status: 'authenticated', user });
              }
            },
            () => {
              // Wait for explicit interaction or next hydration cycle on profile fetch error.
            },
          );
        }
      }
    });

    void runHydration();

    return () => {
      mountedRef.current = false;
      hydrationRunIdRef.current += 1;
      unsubscribe();
    };
  }, [runHydration]);

  const login = useCallback(async (credentials: LoginCredentials) => {
    loggingInRef.current = true;
    try {
      const session = await authApi.login(credentials);
      authSync.commitAuthenticatedSession(session);
      const user = await authApi.getCurrentUser(session.accessToken);
      if (mountedRef.current) {
        setState({ status: 'authenticated', user });
      }
    } catch (error) {
      defaultSessionStore.clearSession();
      if (mountedRef.current) {
        setState({ status: 'unauthenticated' });
      }
      throw error;
    } finally {
      loggingInRef.current = false;
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      window.localStorage.removeItem(LAST_ACTIVITY_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    authSync.broadcastLogout();
    purgeUserScopedCaches(queryClientRef.current);
    if (mountedRef.current) {
      setState({ status: 'unauthenticated' });
    }
    if (typeof authApi.logout === 'function') {
      try {
        await authApi.logout();
      } catch {
        // Local memory and sibling tabs are already cleared; backend cookie revocation is best-effort.
      }
    }
  }, []);

  const logoutAll = useCallback(async () => {
    const activeToken = getAccessToken();
    if (typeof authApi.logoutAll === 'function') {
      await authApi.logoutAll(activeToken);
    }
    const notice = 'You have been signed out from all devices.';
    authSync.broadcastLogout({ notice });
    purgeUserScopedCaches(queryClientRef.current);
    if (mountedRef.current) {
      setState({ status: 'unauthenticated', notice });
    }
  }, []);

  const retrySession = useCallback(async () => {
    await runHydration();
  }, [runHydration]);

  useEffect(() => {
    if (state.status !== 'authenticated') return;

    const now = Date.now();
    try {
      const lastRaw = window.localStorage.getItem(LAST_ACTIVITY_STORAGE_KEY);
      if (lastRaw) {
        const lastMs = Number(lastRaw);
        if (Number.isFinite(lastMs) && now - lastMs >= INACTIVITY_TIMEOUT_MS) {
          void logout();
          return;
        }
      }
      window.localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(now));
    } catch {
      // Ignore storage errors
    }

    let timerId = window.setTimeout(() => {
      void logout();
    }, INACTIVITY_TIMEOUT_MS);

    let lastWriteMs = now;
    const recordActivity = () => {
      const current = Date.now();
      window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        void logout();
      }, INACTIVITY_TIMEOUT_MS);

      if (current - lastWriteMs >= 10_000) {
        lastWriteMs = current;
        try {
          window.localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(current));
        } catch {
          // Ignore storage errors
        }
      }
    };

    const events: Array<keyof WindowEventMap> = [
      'mousemove',
      'keydown',
      'click',
      'scroll',
      'touchstart',
    ];
    for (const eventName of events) {
      window.addEventListener(eventName, recordActivity, { passive: true });
    }

    return () => {
      window.clearTimeout(timerId);
      for (const eventName of events) {
        window.removeEventListener(eventName, recordActivity);
      }
    };
  }, [state.status, logout]);

  const value = useMemo(
    () => ({ state, login, logout, logoutAll, retrySession }),
    [state, login, logout, logoutAll, retrySession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    return {
      state: { status: 'unauthenticated' },
      login: async () => {},
      logout: async () => {},
      logoutAll: async () => {},
      retrySession: async () => {},
    };
  }
  return context;
}
