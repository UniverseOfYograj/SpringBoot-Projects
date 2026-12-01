import type { AxiosResponse } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { mockGet, mockPost } = vi.hoisted(() => ({
  mockGet: vi.fn(),
  mockPost: vi.fn(),
}));

vi.mock('@/lib/api-client', () => ({
  default: {
    get: mockGet,
    post: mockPost,
  },
}));

import { authApi } from '@/features/auth/api';

function axiosError(status: number, data: unknown) {
  return Object.assign(new Error('Request failed'), {
    isAxiosError: true,
    response: { status, data },
  });
}

function response<T>(data: T): AxiosResponse<T> {
  return { data } as AxiosResponse<T>;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('authentication API', () => {
  it('sends the verified login payload and returns the auth response without refreshToken', async () => {
    const authResponse = {
      accessToken: 'access',
      tokenType: 'Bearer',
      expiresIn: 900000,
      message: 'Authentication successful',
    };
    mockPost.mockResolvedValueOnce(response(authResponse));

    await expect(authApi.login({ username: 'traveller@example.com', password: 'secret' }))
      .resolves.toEqual(authResponse);
    expect(mockPost).toHaveBeenCalledWith('/auth/login', {
      username: 'traveller@example.com',
      password: 'secret',
    });
  });

  it('returns a useful message for failed login without exposing server details', async () => {
    mockPost.mockRejectedValueOnce(axiosError(401, { message: 'private exception detail' }));

    await expect(authApi.login({ username: 'rider', password: 'wrong' }))
      .rejects.toMatchObject({
        name: 'AuthApiError',
        code: 'invalid-credentials',
        message: 'The username or password is incorrect.',
      });
  });

  it('maps duplicate registration responses to a safe user-facing message', async () => {
    mockPost.mockRejectedValueOnce(axiosError(500, { message: 'Username already exists' }));

    await expect(authApi.register({
      username: 'rider',
      fullName: 'Rail Rider',
      email: 'rider@example.com',
      phoneNumber: '',
      password: 'secret',
    })).rejects.toMatchObject({
      name: 'AuthApiError',
      code: 'duplicate-registration',
      message: 'That username or email is already registered. Try signing in or use different details.',
    });
  });

  it('calls cookie-based refresh with empty payload and cold-start-tolerant timeout', async () => {
    const authResponse = {
      accessToken: 'new-access',
      tokenType: 'Bearer',
      expiresIn: 900000,
      message: 'Token refreshed successfully',
    };
    mockPost.mockResolvedValueOnce(response(authResponse));

    await expect(authApi.refresh()).resolves.toEqual(authResponse);
    expect(mockPost).toHaveBeenCalledWith('/auth/refresh', {}, {
      withCredentials: true,
      timeout: 90_000,
    });
  });

  it('supports one-time legacy refresh token body migration exchange', async () => {
    const authResponse = {
      accessToken: 'new-access',
      tokenType: 'Bearer',
      expiresIn: 900000,
      message: 'Token refreshed successfully',
    };
    mockPost.mockResolvedValueOnce(response(authResponse));

    await expect(authApi.refresh('legacy-refresh')).resolves.toEqual(authResponse);
    expect(mockPost).toHaveBeenCalledWith('/auth/refresh', { refreshToken: 'legacy-refresh' }, {
      withCredentials: true,
      timeout: 90_000,
    });
  });

  it('calls single-session logout and global logout-all endpoints with credentials', async () => {
    mockPost.mockResolvedValueOnce(response({ message: 'Logged out successfully' }));
    await authApi.logout();
    expect(mockPost).toHaveBeenCalledWith('/auth/logout', {}, { withCredentials: true });

    mockPost.mockResolvedValueOnce(response({ message: 'Logged out from all devices successfully' }));
    await authApi.logoutAll('access-token');
    expect(mockPost).toHaveBeenCalledWith('/auth/logout-all', {}, {
      withCredentials: true,
      headers: { Authorization: 'Bearer access-token' },
    });
  });

  it('uses a safe account hint for unstructured server-side registration errors', async () => {
    mockPost.mockRejectedValueOnce(axiosError(500, { message: 'database exception detail' }));

    const request = authApi.register({
      username: 'rider',
      fullName: 'Rail Rider',
      email: 'rider@example.com',
      phoneNumber: '',
      password: 'secret',
    });
    await expect(request).rejects.toMatchObject({
      name: 'AuthApiError',
      code: 'request-failed',
      message: 'We could not create your account. Check whether the username or email is already in use, then try again.',
    });
  });

  it('loads the current user with the access-token bearer header', async () => {
    const currentUser = {
      userId: 7,
      username: 'railrider',
      fullName: 'Rail Rider',
      email: 'rider@example.com',
      phoneNumber: null,
      status: 'ACTIVE',
      createdAt: '2026-10-26T00:00:00',
    };
    mockGet.mockResolvedValueOnce(response(currentUser));

    await expect(authApi.getCurrentUser('access-token')).resolves.toEqual(currentUser);
    expect(mockGet).toHaveBeenCalledWith('/users/me', {
      headers: { Authorization: 'Bearer access-token' },
    });
  });

  it('returns clear user-facing feedback when login or registration is rate limited (429)', async () => {
    mockPost.mockRejectedValueOnce(axiosError(429, { message: 'Too many login attempts' }));
    await expect(authApi.login({ username: 'rider', password: 'secret' })).rejects.toMatchObject({
      name: 'AuthApiError',
      code: 'request-failed',
      status: 429,
      message: 'Too many sign-in attempts. Please wait a moment and try again.',
    });

    mockPost.mockRejectedValueOnce(axiosError(429, { message: 'Too many registration attempts' }));
    await expect(
      authApi.register({
        username: 'rider',
        fullName: 'Rail Rider',
        email: 'rider@example.com',
        phoneNumber: '',
        password: 'StrongPassword123',
      }),
    ).rejects.toMatchObject({
      name: 'AuthApiError',
      code: 'request-failed',
      status: 429,
      message: 'Too many registration attempts. Please wait a moment and try again.',
    });
  });
});
