import axios, {
  AxiosHeaders,
  type AxiosError,
  type AxiosInstance,
  type InternalAxiosRequestConfig,
} from 'axios';
import { defaultSessionStore, type SessionStore } from '@/features/auth/session';
import {
  authSync,
  isDefinitiveAuthError,
  REFRESH_REQUEST_TIMEOUT_MS,
  type AuthSyncCoordinator,
} from '@/features/auth/sync';
import type { AuthResponse } from '@/features/auth/types';
import { API_PATHS } from '@/lib/constants';

export interface RetryableAxiosRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
  skipAuthRefresh?: boolean;
}

const AUTH_REFRESH_EXCLUDED_PATHS = new Set<string>([
  API_PATHS.AUTH.LOGIN,
  API_PATHS.AUTH.REGISTER,
  API_PATHS.USERS.REGISTER,
  API_PATHS.AUTH.REFRESH,
  API_PATHS.AUTH.LOGOUT,
  API_PATHS.AUTH.LOGOUT_ALL,
]);

const AUTH_HEADER_OMITTED_PATHS = new Set<string>([
  API_PATHS.AUTH.LOGIN,
  API_PATHS.AUTH.REGISTER,
  API_PATHS.USERS.REGISTER,
  API_PATHS.AUTH.REFRESH,
  API_PATHS.AUTH.LOGOUT,
]);

export function normalizeApiPath(url?: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url, 'https://railora.local');
    let pathname = parsed.pathname;
    if (pathname.startsWith('/api/')) {
      pathname = pathname.slice(4);
    } else if (pathname === '/api') {
      pathname = '/';
    }
    if (pathname.length > 1 && pathname.endsWith('/')) {
      pathname = pathname.slice(0, -1);
    }
    return pathname;
  } catch {
    return url.split('?')[0].split('#')[0];
  }
}

export function isAuthRefreshExcludedUrl(url?: string): boolean {
  return AUTH_REFRESH_EXCLUDED_PATHS.has(normalizeApiPath(url));
}

function shouldOmitAuthHeader(url?: string): boolean {
  return AUTH_HEADER_OMITTED_PATHS.has(normalizeApiPath(url));
}

function getAuthorizationHeader(config?: InternalAxiosRequestConfig): string | null {
  if (!config?.headers) return null;
  const headers = config.headers;
  const raw =
    typeof (headers as AxiosHeaders).get === 'function'
      ? (headers as AxiosHeaders).get('Authorization')
      : (headers as Record<string, unknown>).Authorization ??
        (headers as Record<string, unknown>).authorization;
  return typeof raw === 'string' && raw.trim().length > 0 ? raw : null;
}

function extractBearerToken(config?: InternalAxiosRequestConfig): string | null {
  const header = getAuthorizationHeader(config);
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1] : null;
}

function setAuthorizationHeader(config: InternalAxiosRequestConfig, token: string): void {
  if (!config.headers) {
    config.headers = new AxiosHeaders();
  }
  if (typeof (config.headers as AxiosHeaders).set === 'function') {
    (config.headers as AxiosHeaders).set('Authorization', `Bearer ${token}`);
  } else {
    (config.headers as Record<string, string>).Authorization = `Bearer ${token}`;
  }
}

/**
 * Creates a configured Axios API client with `withCredentials: true`,
 * in-memory Bearer token attachment, and single-flight + cross-tab 401 refresh recovery.
 */
export function createApiClient(
  sessionStore: SessionStore = defaultSessionStore,
  syncCoordinator: AuthSyncCoordinator = authSync,
): AxiosInstance {
  const instance = axios.create({
    baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
    withCredentials: true,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    timeout: 15_000,
  });

  // Attach the active in-memory access token to eligible requests.
  instance.interceptors.request.use(
    (config) => {
      const retryableConfig = config as RetryableAxiosRequestConfig;
      if (shouldOmitAuthHeader(config.url)) {
        return config;
      }

      const accessToken = sessionStore.getAccessToken();
      if (accessToken && (retryableConfig._retry || !getAuthorizationHeader(config))) {
        setAuthorizationHeader(config, accessToken);
      }
      return config;
    },
    (error) => Promise.reject(error),
  );

  // Coalesce concurrent 401 responses through single-flight + Web Lock refresh coordination.
  instance.interceptors.response.use(
    (response) => response,
    async (error: AxiosError) => {
      const originalRequest = error.config as RetryableAxiosRequestConfig | undefined;
      const status = error.response?.status;

      if (
        status !== 401 ||
        !originalRequest ||
        originalRequest._retry ||
        originalRequest.skipAuthRefresh ||
        isAuthRefreshExcludedUrl(originalRequest.url)
      ) {
        return Promise.reject(error);
      }

      const failedToken = extractBearerToken(originalRequest);

      try {
        const nextAccessToken = await syncCoordinator.coordinateRefresh({
          failedToken,
          executeRefresh: async () => {
            const response = await instance.post<AuthResponse>(
              API_PATHS.AUTH.REFRESH,
              {},
              {
                withCredentials: true,
                timeout: REFRESH_REQUEST_TIMEOUT_MS,
              },
            );
            return response.data;
          },
        });

        originalRequest._retry = true;
        setAuthorizationHeader(originalRequest, nextAccessToken);
        return instance(originalRequest);
      } catch (refreshError) {
        if (isDefinitiveAuthError(refreshError)) {
          return Promise.reject(error);
        }
        return Promise.reject(refreshError);
      }
    },
  );

  return instance;
}

const apiClient = createApiClient();

export default apiClient;
