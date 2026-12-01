import fs from 'node:fs';
import path from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '@/features/auth/AuthContext';
import { ProtectedRoute } from '@/features/auth/ProtectedSessionGate';
import { authApi } from '@/features/auth/api';
import {
  clearSession,
  getAccessToken,
  LEGACY_AUTH_STORAGE_KEY,
  REFRESH_META_STORAGE_KEY,
  setSession,
} from '@/features/auth/session';
import { authSync } from '@/features/auth/sync';
import type { AuthResponse, UserResponse } from '@/features/auth/types';
import { bookingApi } from '@/features/booking/api';
import { ThemeProvider } from '@/components/ui/ThemeProvider';
import { ContinuousTrainLoader } from '@/components/ui/ContinuousTrainLoader';
import { HighSpeedTrainLoader } from '@/components/ui/HighSpeedTrainLoader';
import Header from '@/components/layout/Header';
import BookingsPage from '@/pages/BookingsPage';
import LoginPage from '@/pages/LoginPage';
import RegisterPage from '@/pages/RegisterPage';

vi.mock('@/features/auth/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/auth/api')>();
  return {
    ...actual,
    authApi: {
      getCurrentUser: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
      logoutAll: vi.fn(),
      refresh: vi.fn(),
      register: vi.fn(),
    },
  };
});

vi.mock('@/features/booking/api', () => ({
  bookingApi: {
    getBookingHistory: vi.fn(),
    getBookingByPnr: vi.fn(),
    payBooking: vi.fn(),
    cancelBooking: vi.fn(),
  },
}));

const mockedAuthApi = vi.mocked(authApi);
const mockedBookingApi = vi.mocked(bookingApi);

const sampleUser: UserResponse = {
  userId: 7,
  username: 'railrider',
  fullName: 'Rail Rider',
  email: 'rider@example.com',
  phoneNumber: null,
  status: 'ACTIVE',
  createdAt: '2026-10-26T00:00:00',
};

const sampleAuthResponse: AuthResponse = {
  accessToken: 'hydrated-jwt',
  tokenType: 'Bearer',
  expiresIn: 900_000,
  message: 'OK',
};

function makeAxiosStatusError(status: number, message: string) {
  return Object.assign(new Error(message), {
    isAxiosError: true,
    response: { status, data: { message } },
  });
}

function createQueryClientWithData() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(['bookings'], [{ bookingRef: 'BKG-1' }]);
  queryClient.setQueryData(['user', 'me'], sampleUser);
  queryClient.setQueryData(['tatkal', 42], { status: 'ADMITTED' });
  queryClient.setQueryData(['trains', 'search', 'HWH', 'NDLS', ''], [{ trainNumber: '12301' }]);
  queryClient.setQueryData(['journeys', 'by-date', '2026-12-01'], [{ journeyId: 1 }]);
  queryClient.setQueryData(['bookings', 'pnr', '9847291842'], { pnr: '9847291842' });
  return queryClient;
}

describe('Gate C2 Auth Lifecycle, Migration, Logout, Redirect & CSP', () => {
  beforeEach(() => {
    clearSession();
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
    mockedAuthApi.getCurrentUser.mockResolvedValue(sampleUser);
    mockedAuthApi.logout.mockResolvedValue(undefined);
    mockedAuthApi.logoutAll.mockResolvedValue(undefined);
    mockedBookingApi.getBookingHistory.mockResolvedValue({
      content: [],
      page: 0,
      size: 10,
      totalElements: 0,
      totalPages: 0,
      first: true,
      last: true,
      hasNext: false,
      hasPrevious: false,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    clearSession();
    localStorage.clear();
    sessionStorage.clear();
  });

  describe('Silent session hydration on reload', () => {
    it('hydrates authenticated session from cookie refresh on reload with zero persistent token storage', async () => {
      mockedAuthApi.refresh.mockResolvedValueOnce(sampleAuthResponse);

      render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={['/bookings']}>
            <ThemeProvider>
              <AuthProvider>
                <Header />
                <BookingsPage />
              </AuthProvider>
            </ThemeProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      expect(await screen.findByText('Rail Rider')).toBeInTheDocument();
      expect(await screen.findByRole('heading', { name: /no bookings found/i })).toBeInTheDocument();
      expect(mockedAuthApi.refresh).toHaveBeenCalledWith(undefined);
      expect(getAccessToken()).toBe('hydrated-jwt');
      expect(localStorage.getItem(LEGACY_AUTH_STORAGE_KEY)).toBeNull();
      expect(sessionStorage.length).toBe(0);
      expect(document.cookie).toBe('');
      expect(localStorage.getItem(REFRESH_META_STORAGE_KEY)).not.toContain('hydrated-jwt');
    });

    it('shows non-blocking cold-start wake-up indicator after 3 seconds and recovers when refresh resolves', async () => {
      vi.useFakeTimers();
      let resolveRefresh!: (val: AuthResponse) => void;
      mockedAuthApi.refresh.mockImplementationOnce(
        () => new Promise<AuthResponse>((resolve) => { resolveRefresh = resolve; }),
      );

      render(
        <MemoryRouter>
          <ThemeProvider>
            <AuthProvider>
              <Header />
            </AuthProvider>
          </ThemeProvider>
        </MemoryRouter>,
      );

      expect(screen.getByRole('status')).toHaveTextContent('Checking account…');

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_100);
      });
      expect(screen.getByRole('status')).toHaveTextContent('Restoring session / Waking server…');

      await act(async () => {
        resolveRefresh(sampleAuthResponse);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(screen.getByText('Rail Rider')).toBeInTheDocument();
    });

    it('surfaces retryable error state on transient 503 during hydration and recovers on manual Retry', async () => {
      mockedAuthApi.refresh
        .mockRejectedValueOnce(makeAxiosStatusError(503, 'Backend waking up'))
        .mockResolvedValueOnce(sampleAuthResponse);

      render(
        <MemoryRouter initialEntries={['/bookings']}>
          <ThemeProvider>
            <AuthProvider>
              <BookingsPage />
            </AuthProvider>
          </ThemeProvider>
        </MemoryRouter>,
      );

      expect(await screen.findByRole('heading', { name: /unable to verify session/i })).toBeInTheDocument();
      const retryButton = screen.getByRole('button', { name: /retry/i });
      expect(mockedAuthApi.refresh).toHaveBeenCalledTimes(1);

      fireEvent.click(retryButton);
      expect(await screen.findByRole('heading', { name: /no bookings found/i })).toBeInTheDocument();
      expect(mockedAuthApi.refresh).toHaveBeenCalledTimes(2);
    });
  });

  describe('One-time legacy localStorage migration', () => {
    it('exchanges valid legacy localStorage token once, deletes railora_auth_session immediately, and sets in-memory token', async () => {
      localStorage.setItem(
        LEGACY_AUTH_STORAGE_KEY,
        JSON.stringify({
          accessToken: 'old-access',
          refreshToken: 'legacy-refresh-token',
          tokenType: 'Bearer',
          expiresIn: 900_000,
        }),
      );
      mockedAuthApi.refresh.mockResolvedValueOnce({
        accessToken: 'migrated-jwt',
        tokenType: 'Bearer',
        expiresIn: 900_000,
        message: 'Migrated',
      });

      render(
        <MemoryRouter>
          <ThemeProvider>
            <AuthProvider>
              <Header />
            </AuthProvider>
          </ThemeProvider>
        </MemoryRouter>,
      );

      expect(await screen.findByText('Rail Rider')).toBeInTheDocument();
      expect(mockedAuthApi.refresh).toHaveBeenCalledWith('legacy-refresh-token');
      expect(localStorage.getItem(LEGACY_AUTH_STORAGE_KEY)).toBeNull();
      expect(getAccessToken()).toBe('migrated-jwt');
    });

    it('deletes railora_auth_session immediately on 401 migration rejection and prompts login', async () => {
      localStorage.setItem(
        LEGACY_AUTH_STORAGE_KEY,
        JSON.stringify({
          accessToken: 'old-access',
          refreshToken: 'expired-legacy-token',
          tokenType: 'Bearer',
          expiresIn: 900_000,
        }),
      );
      mockedAuthApi.refresh.mockRejectedValueOnce(makeAxiosStatusError(401, 'Refresh token expired'));

      render(
        <MemoryRouter initialEntries={['/bookings']}>
          <ThemeProvider>
            <AuthProvider>
              <BookingsPage />
            </AuthProvider>
          </ThemeProvider>
        </MemoryRouter>,
      );

      expect(await screen.findByRole('heading', { name: /sign in to view your bookings/i })).toBeInTheDocument();
      expect(screen.getByText(/previous session expired or ended for security/i)).toBeInTheDocument();
      expect(localStorage.getItem(LEGACY_AUTH_STORAGE_KEY)).toBeNull();
      expect(getAccessToken()).toBeNull();
    });

    it('preserves legacy session without auto-retry storm on 503 and cleans up if subsequent manual retry returns 401', async () => {
      localStorage.setItem(
        LEGACY_AUTH_STORAGE_KEY,
        JSON.stringify({
          accessToken: 'old-access',
          refreshToken: 'legacy-token-under-503',
          tokenType: 'Bearer',
          expiresIn: 900_000,
        }),
      );
      mockedAuthApi.refresh
        .mockRejectedValueOnce(makeAxiosStatusError(503, 'Service unavailable'))
        .mockRejectedValueOnce(makeAxiosStatusError(401, 'Token already rotated'));

      render(
        <MemoryRouter initialEntries={['/bookings']}>
          <ThemeProvider>
            <AuthProvider>
              <BookingsPage />
            </AuthProvider>
          </ThemeProvider>
        </MemoryRouter>,
      );

      expect(await screen.findByRole('heading', { name: /unable to verify session/i })).toBeInTheDocument();
      // Must NOT auto-retry or destroy legacy token on transient 503
      expect(mockedAuthApi.refresh).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem(LEGACY_AUTH_STORAGE_KEY)).not.toBeNull();

      // User manually retries and server definitively rejects 401 -> immediate cleanup
      fireEvent.click(screen.getByRole('button', { name: /retry/i }));
      expect(await screen.findByRole('heading', { name: /sign in to view your bookings/i })).toBeInTheDocument();
      expect(mockedAuthApi.refresh).toHaveBeenCalledTimes(2);
      expect(localStorage.getItem(LEGACY_AUTH_STORAGE_KEY)).toBeNull();
    });
  });

  describe('Logout synchronization & selective React Query cache invalidation', () => {
    it('purges user-scoped caches on logout while preserving public train search and schedule caches', async () => {
      mockedAuthApi.refresh.mockResolvedValueOnce(sampleAuthResponse);
      const queryClient = createQueryClientWithData();

      function LogoutTrigger() {
        const { state, logout } = useAuth();
        return (
          <div>
            <span data-testid="auth-status">{state.status}</span>
            <button type="button" onClick={() => void logout()}>Trigger Logout</button>
          </div>
        );
      }

      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <AuthProvider>
              <LogoutTrigger />
            </AuthProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('auth-status').textContent).toBe('authenticated');
      });

      fireEvent.click(screen.getByRole('button', { name: 'Trigger Logout' }));

      await waitFor(() => {
        expect(screen.getByTestId('auth-status').textContent).toBe('unauthenticated');
      });

      expect(mockedAuthApi.logout).toHaveBeenCalledTimes(1);
      expect(getAccessToken()).toBeNull();

      // User-scoped caches are purged
      expect(queryClient.getQueryData(['bookings'])).toBeUndefined();
      expect(queryClient.getQueryData(['user', 'me'])).toBeUndefined();
      expect(queryClient.getQueryData(['tatkal', 42])).toBeUndefined();

      // Public caches remain intact
      expect(queryClient.getQueryData(['trains', 'search', 'HWH', 'NDLS', ''])).toEqual([{ trainNumber: '12301' }]);
      expect(queryClient.getQueryData(['journeys', 'by-date', '2026-12-01'])).toEqual([{ journeyId: 1 }]);
      expect(queryClient.getQueryData(['bookings', 'pnr', '9847291842'])).toEqual({ pnr: '9847291842' });
    });

    it('synchronizes cross-tab LOGOUT via BroadcastChannel and purges user-scoped caches', async () => {
      // Provide an explicit in-memory BroadcastChannel bus so peer delivery is 100% deterministic in jsdom
      const listeners = new Set<MockChannel>();
      class MockChannel {
        onmessage: ((ev: MessageEvent<unknown>) => void) | null = null;
        constructor(public readonly name: string) {
          listeners.add(this);
        }
        postMessage(data: unknown) {
          for (const peer of listeners) {
            if (peer !== this && peer.name === this.name && peer.onmessage) {
              peer.onmessage({ data } as MessageEvent<unknown>);
            }
          }
        }
        close() {
          listeners.delete(this);
        }
      }
      vi.stubGlobal('BroadcastChannel', MockChannel);
      authSync.close();

      try {
        mockedAuthApi.refresh.mockResolvedValueOnce(sampleAuthResponse);
        const queryClient = createQueryClientWithData();

        render(
          <QueryClientProvider client={queryClient}>
            <MemoryRouter initialEntries={['/bookings']}>
              <ThemeProvider>
                <AuthProvider>
                  <BookingsPage />
                </AuthProvider>
              </ThemeProvider>
            </MemoryRouter>
          </QueryClientProvider>,
        );

        expect(await screen.findByRole('heading', { name: /no bookings found/i })).toBeInTheDocument();

        await act(async () => {
          const peerTabChannel = new BroadcastChannel('railora_auth_sync');
          peerTabChannel.postMessage({
            type: 'LOGOUT',
            senderId: 'other-tab',
            generation: 99,
            reason: 'session-expired',
            notice: 'Signed out in another tab.',
          });
          peerTabChannel.close();
        });

        expect(await screen.findByRole('heading', { name: /sign in to view your bookings/i })).toBeInTheDocument();
        expect(screen.getByText('Signed out in another tab.')).toBeInTheDocument();
        expect(getAccessToken()).toBeNull();
        expect(queryClient.getQueryData(['bookings'])).toBeUndefined();
        expect(queryClient.getQueryData(['user', 'me'])).toBeUndefined();
        expect(queryClient.getQueryData(['trains', 'search', 'HWH', 'NDLS', ''])).toEqual([{ trainNumber: '12301' }]);
      } finally {
        authSync.close();
        vi.unstubAllGlobals();
      }
    });

    it('calls logout-all endpoint and purges user-scoped caches from BookingsPage', async () => {
      mockedAuthApi.refresh.mockResolvedValueOnce(sampleAuthResponse);
      const queryClient = createQueryClientWithData();

      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/bookings']}>
            <ThemeProvider>
              <AuthProvider>
                <BookingsPage />
              </AuthProvider>
            </ThemeProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      expect(await screen.findByRole('heading', { name: /no bookings found/i })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /sign out all devices/i }));

      await waitFor(() => {
        expect(mockedAuthApi.logoutAll).toHaveBeenCalledWith('hydrated-jwt');
      });

      expect(await screen.findByRole('heading', { name: /sign in to view your bookings/i })).toBeInTheDocument();
      expect(getAccessToken()).toBeNull();
      expect(queryClient.getQueryData(['bookings'])).toBeUndefined();
      expect(queryClient.getQueryData(['user', 'me'])).toBeUndefined();
      expect(queryClient.getQueryData(['trains', 'search', 'HWH', 'NDLS', ''])).toEqual([{ trainNumber: '12301' }]);
    });

    it('refreshes an expired access token proactively before calling logout-all and completes global sign-out', async () => {
      setSession(
        {
          accessToken: 'expired-jwt',
          tokenType: 'Bearer',
          expiresIn: 5_000,
          message: 'OK',
        },
        { now: Date.now() - 60_000, refreshedAtMs: Date.now() - 60_000 },
      );
      mockedAuthApi.refresh.mockResolvedValueOnce({
        accessToken: 'fresh-logout-jwt',
        tokenType: 'Bearer',
        expiresIn: 900_000,
        message: 'Refreshed',
      });

      const queryClient = createQueryClientWithData();

      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/bookings']}>
            <ThemeProvider>
              <AuthProvider>
                <BookingsPage />
              </AuthProvider>
            </ThemeProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      expect(await screen.findByRole('heading', { name: /no bookings found/i })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /sign out all devices/i }));

      await waitFor(() => {
        expect(mockedAuthApi.refresh).toHaveBeenCalledTimes(1);
        expect(mockedAuthApi.logoutAll).toHaveBeenCalledWith('fresh-logout-jwt');
      });

      expect(await screen.findByRole('heading', { name: /sign in to view your bookings/i })).toBeInTheDocument();
      expect(screen.getByText('You have been signed out from all devices.')).toBeInTheDocument();
      expect(getAccessToken()).toBeNull();
      expect(queryClient.getQueryData(['bookings'])).toBeUndefined();
    });

    it('retries logout-all once after reactive 401 refresh when server rejects current token', async () => {
      mockedAuthApi.refresh
        .mockResolvedValueOnce(sampleAuthResponse)
        .mockResolvedValueOnce({
          accessToken: 'reissued-jwt',
          tokenType: 'Bearer',
          expiresIn: 900_000,
          message: 'Refreshed',
        });
      mockedAuthApi.logoutAll
        .mockRejectedValueOnce(makeAxiosStatusError(401, 'Access token expired'))
        .mockResolvedValueOnce(undefined);

      render(
        <QueryClientProvider client={createQueryClientWithData()}>
          <MemoryRouter initialEntries={['/bookings']}>
            <ThemeProvider>
              <AuthProvider>
                <BookingsPage />
              </AuthProvider>
            </ThemeProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      expect(await screen.findByRole('heading', { name: /no bookings found/i })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /sign out all devices/i }));

      await waitFor(() => {
        expect(mockedAuthApi.logoutAll).toHaveBeenNthCalledWith(1, 'hydrated-jwt');
        expect(mockedAuthApi.logoutAll).toHaveBeenNthCalledWith(2, 'reissued-jwt');
      });

      expect(await screen.findByText('You have been signed out from all devices.')).toBeInTheDocument();
      expect(getAccessToken()).toBeNull();
    });

    it('handles transient refresh failure during logout-all without falsely claiming global sign-out', async () => {
      mockedAuthApi.refresh
        .mockResolvedValueOnce(sampleAuthResponse)
        .mockRejectedValueOnce(makeAxiosStatusError(503, 'Service unavailable'));
      mockedAuthApi.logoutAll.mockRejectedValueOnce(makeAxiosStatusError(401, 'Expired'));

      const queryClient = createQueryClientWithData();

      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/bookings']}>
            <ThemeProvider>
              <AuthProvider>
                <BookingsPage />
              </AuthProvider>
            </ThemeProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      expect(await screen.findByRole('heading', { name: /no bookings found/i })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /sign out all devices/i }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /unable to sign out all devices right now/i,
      );
      expect(screen.queryByText('You have been signed out from all devices.')).not.toBeInTheDocument();
      expect(mockedAuthApi.logoutAll).toHaveBeenCalledTimes(1);
      expect(getAccessToken()).toBe('hydrated-jwt');
      expect(queryClient.getQueryData(['bookings'])).toBeDefined();
    });

    it('surfaces expired-session notice rather than global logout success when refresh fails definitively on logout-all', async () => {
      mockedAuthApi.refresh
        .mockResolvedValueOnce(sampleAuthResponse)
        .mockRejectedValueOnce(makeAxiosStatusError(401, 'Refresh token revoked'));
      mockedAuthApi.logoutAll.mockRejectedValueOnce(makeAxiosStatusError(401, 'Expired'));

      render(
        <QueryClientProvider client={createQueryClientWithData()}>
          <MemoryRouter initialEntries={['/bookings']}>
            <ThemeProvider>
              <AuthProvider>
                <BookingsPage />
              </AuthProvider>
            </ThemeProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      expect(await screen.findByRole('heading', { name: /no bookings found/i })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /sign out all devices/i }));

      expect(await screen.findByRole('heading', { name: /sign in to view your bookings/i })).toBeInTheDocument();
      expect(screen.queryByText('You have been signed out from all devices.')).not.toBeInTheDocument();
      expect(getAccessToken()).toBeNull();
    });
  });

  describe('Open-redirect safety on RegisterPage & LoginPage', () => {
    it('strips unsafe redirect targets on RegisterPage navigation and Sign in link', async () => {
      mockedAuthApi.refresh.mockRejectedValue(makeAxiosStatusError(401, 'Refresh token is required'));
      mockedAuthApi.register.mockResolvedValueOnce(sampleUser);

      render(
        <MemoryRouter initialEntries={['/register?redirect=%2F%2Fevil.com%2Fphish']}>
          <ThemeProvider>
            <AuthProvider>
              <Routes>
                <Route path="/register" element={<RegisterPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/" element={<h1>Safe Home</h1>} />
              </Routes>
            </AuthProvider>
          </ThemeProvider>
        </MemoryRouter>,
      );

      const signInLink = screen.getByRole('link', { name: 'Sign in' });
      expect(signInLink).toHaveAttribute('href', '/login');

      fireEvent.change(screen.getByRole('textbox', { name: 'Username' }), { target: { value: 'rider' } });
      fireEvent.change(screen.getByRole('textbox', { name: 'Full name' }), { target: { value: 'Rail Rider' } });
      fireEvent.change(screen.getByRole('textbox', { name: 'Email address' }), { target: { value: 'rider@example.com' } });
      fireEvent.change(screen.getByLabelText(/Password/), { target: { value: 'StrongPass123!' } });
      fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

      expect(await screen.findByRole('heading', { name: 'Sign in to Railora' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Create an account' })).toHaveAttribute('href', '/register');
    });
  });

  describe('Document CSP & Gate C4 same-origin proxy configuration', () => {
    it('configures same-origin /api proxy precedence, SPA fallback, /api base URL, and strict CSP in vercel.json', () => {
      const vercelPath = path.resolve(__dirname, '../../vercel.json');
      const raw = fs.readFileSync(vercelPath, 'utf-8');
      const parsed = JSON.parse(raw) as {
        build?: { env?: Record<string, string> };
        rewrites?: Array<{ source: string; destination: string }>;
        headers?: Array<{
          source: string;
          headers: Array<{ key: string; value: string }>;
        }>;
      };

      expect(parsed.build?.env?.VITE_API_BASE_URL).toBe('/api');
      expect(parsed.rewrites).toEqual([
        {
          source: '/api/:path*',
          destination: 'https://railora-backend-298b.onrender.com/api/:path*',
        },
        {
          source: '/(.*)',
          destination: '/index.html',
        },
      ]);
      expect(parsed.headers).toBeDefined();

      const headerRule = parsed.headers?.[0];
      expect(headerRule?.source).toBe('/((?!api(?:/|$)).*)');

      const cspHeader = headerRule?.headers.find((h) => h.key === 'Content-Security-Policy');
      expect(cspHeader).toBeDefined();
      expect(cspHeader?.value).toContain("default-src 'self'");
      expect(cspHeader?.value).toContain("script-src 'self'");
      expect(cspHeader?.value).toContain("style-src 'self' https://fonts.googleapis.com");
      expect(cspHeader?.value).toContain("font-src 'self' https://fonts.gstatic.com");
      expect(cspHeader?.value).toContain("connect-src 'self'");
      expect(cspHeader?.value).toContain("img-src 'self' data:");
      expect(cspHeader?.value).toContain("object-src 'none'");
      expect(cspHeader?.value).toContain("base-uri 'self'");
      expect(cspHeader?.value).toContain("frame-ancestors 'none'");
      expect(cspHeader?.value).toContain("form-action 'self'");
      expect(cspHeader?.value).not.toContain("'unsafe-inline'");
      expect(cspHeader?.value).not.toContain("'unsafe-eval'");
    });

    it('redirects unauthenticated users on ProtectedRoute to login with safe return URL', async () => {
      mockedAuthApi.refresh.mockRejectedValueOnce(makeAxiosStatusError(401, 'Refresh token is required'));

      render(
        <MemoryRouter initialEntries={['/profile?tab=security']}>
          <ThemeProvider>
            <AuthProvider>
              <Routes>
                <Route
                  path="/profile"
                  element={
                    <ProtectedRoute>
                      <div>Private Profile Page</div>
                    </ProtectedRoute>
                  }
                />
                <Route path="/login" element={<LoginPage />} />
              </Routes>
            </AuthProvider>
          </ThemeProvider>
        </MemoryRouter>,
      );

      expect(await screen.findByRole('heading', { name: 'Sign in to Railora' })).toBeInTheDocument();
      expect(screen.queryByText('Private Profile Page')).not.toBeInTheDocument();
    });

    it('renders loader components without injecting inline <style> tags', () => {
      const { container: c1 } = render(<ContinuousTrainLoader from="HWH" to="NDLS" />);
      const { container: c2 } = render(<HighSpeedTrainLoader from="HWH" to="NDLS" />);

      expect(c1.querySelectorAll('style')).toHaveLength(0);
      expect(c2.querySelectorAll('style')).toHaveLength(0);
    });

    it('configures matching document CSP headers in vite preview config', () => {
      const viteConfigPath = path.resolve(__dirname, '../../vite.config.ts');
      const viteConfigRaw = fs.readFileSync(viteConfigPath, 'utf-8');
      expect(viteConfigRaw).toContain('preview:');
      expect(viteConfigRaw).toContain('Content-Security-Policy');
      expect(viteConfigRaw).toContain("https://fonts.googleapis.com");
      expect(viteConfigRaw).toContain("https://fonts.gstatic.com");
      expect(viteConfigRaw).toContain("frame-ancestors 'none'");
    });
  });
});
