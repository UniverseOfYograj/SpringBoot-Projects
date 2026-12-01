import { AxiosError, AxiosHeaders, type AxiosAdapter, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, isAuthRefreshExcludedUrl, normalizeApiPath } from '@/lib/api-client';
import { createSessionStore } from '@/features/auth/session';
import { createAuthSyncCoordinator } from '@/features/auth/sync';

function okResponse<T>(config: InternalAxiosRequestConfig, data: T, status = 200): AxiosResponse<T> {
  return {
    data,
    status,
    statusText: 'OK',
    headers: {},
    config,
  };
}

function httpError(config: InternalAxiosRequestConfig, status: number, data: unknown): AxiosError {
  return new AxiosError(
    `Request failed with status code ${status}`,
    status >= 500 ? 'ERR_BAD_RESPONSE' : 'ERR_BAD_REQUEST',
    config,
    undefined,
    {
      data,
      status,
      statusText: String(status),
      headers: {},
      config,
    },
  );
}

function headerValue(config: InternalAxiosRequestConfig, name: string): string | undefined {
  if (!config.headers) return undefined;
  const headers = config.headers;
  if (typeof (headers as AxiosHeaders).get === 'function') {
    const val = (headers as AxiosHeaders).get(name);
    return typeof val === 'string' ? val : undefined;
  }
  const raw = (headers as Record<string, unknown>)[name] ?? (headers as Record<string, unknown>)[name.toLowerCase()];
  return typeof raw === 'string' ? raw : undefined;
}

describe('ApiClient Auth Interceptors & Single-Flight Refresh', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('configures withCredentials=true and attaches in-memory Bearer token on protected routes', async () => {
    const store = createSessionStore();
    const sync = createAuthSyncCoordinator(store, {
      getLocks: () => undefined,
      createChannel: () => null,
    });
    store.setSession({
      accessToken: 'jwt-initial',
      tokenType: 'Bearer',
      expiresIn: 900_000,
      message: 'OK',
    });

    const seenConfigs: InternalAxiosRequestConfig[] = [];
    const adapter: AxiosAdapter = async (config) => {
      seenConfigs.push(config);
      return okResponse(config, { ok: true });
    };

    const client = createApiClient(store, sync);
    client.defaults.adapter = adapter;

    expect(client.defaults.withCredentials).toBe(true);

    await client.get('/bookings');
    await client.post('/auth/logout-all', {});
    await client.post('/auth/login', { username: 'u', password: 'p' });
    await client.post('/auth/refresh', {});

    expect(headerValue(seenConfigs[0], 'Authorization')).toBe('Bearer jwt-initial');
    expect(headerValue(seenConfigs[1], 'Authorization')).toBe('Bearer jwt-initial');
    expect(headerValue(seenConfigs[2], 'Authorization')).toBeUndefined();
    expect(headerValue(seenConfigs[3], 'Authorization')).toBeUndefined();
    expect(seenConfigs.every((cfg) => cfg.withCredentials === true)).toBe(true);
    sync.close();
  });

  it('coalesces 3 concurrent 401 requests into exactly one /auth/refresh call and replays each once', async () => {
    const store = createSessionStore();
    const sync = createAuthSyncCoordinator(store, {
      getLocks: () => undefined,
      createChannel: () => null,
    });
    store.setSession({
      accessToken: 'expired-jwt',
      tokenType: 'Bearer',
      expiresIn: 900_000,
      message: 'OK',
    });

    let refreshCount = 0;
    const callLog: Array<{ url: string; auth?: string }> = [];

    const adapter: AxiosAdapter = async (config) => {
      const path = normalizeApiPath(config.url);
      const auth = headerValue(config, 'Authorization');
      callLog.push({ url: path, auth });

      if (path === '/auth/refresh') {
        refreshCount += 1;
        expect(config.withCredentials).toBe(true);
        expect(config.timeout).toBe(90_000);
        expect(config.data).toBe('{}');
        await new Promise((resolve) => setTimeout(resolve, 15));
        return okResponse(config, {
          accessToken: 'fresh-jwt',
          tokenType: 'Bearer',
          expiresIn: 900_000,
          message: 'Refreshed',
        });
      }

      if (auth === 'Bearer fresh-jwt') {
        return okResponse(config, { path, ok: true });
      }
      throw httpError(config, 401, { error: 'Unauthorized' });
    };

    const client = createApiClient(store, sync);
    client.defaults.adapter = adapter;

    const [r1, r2, r3] = await Promise.all([
      client.get('/bookings'),
      client.get('/users/me'),
      client.post('/tatkal/journeys/7/queue', { journeyId: 7 }),
    ]);

    expect(r1.data).toEqual({ path: '/bookings', ok: true });
    expect(r2.data).toEqual({ path: '/users/me', ok: true });
    expect(r3.data).toEqual({ path: '/tatkal/journeys/7/queue', ok: true });
    expect(refreshCount).toBe(1);
    expect(store.getAccessToken()).toBe('fresh-jwt');
    expect(callLog.filter((entry) => entry.url === '/auth/refresh')).toHaveLength(1);
    expect(callLog.filter((entry) => entry.auth === 'Bearer fresh-jwt')).toHaveLength(3);
    sync.close();
  });

  it('never retries a request more than once when replayed request also returns 401', async () => {
    const store = createSessionStore();
    const sync = createAuthSyncCoordinator(store, {
      getLocks: () => undefined,
      createChannel: () => null,
    });
    store.setSession({
      accessToken: 'expired-jwt',
      tokenType: 'Bearer',
      expiresIn: 900_000,
      message: 'OK',
    });

    let refreshCount = 0;
    let bookingsCount = 0;
    const client = createApiClient(store, sync);
    client.defaults.adapter = async (config) => {
      const path = normalizeApiPath(config.url);
      if (path === '/auth/refresh') {
        refreshCount += 1;
        return okResponse(config, {
          accessToken: 'fresh-jwt',
          tokenType: 'Bearer',
          expiresIn: 900_000,
          message: 'Refreshed',
        });
      }
      bookingsCount += 1;
      throw httpError(config, 401, { error: 'Still unauthorized' });
    };

    await expect(client.get('/bookings')).rejects.toMatchObject({
      response: { status: 401 },
    });
    expect(refreshCount).toBe(1);
    expect(bookingsCount).toBe(2);
    sync.close();
  });

  it('excludes all auth lifecycle endpoints from 401 auto-refresh recursion', async () => {
    const excluded = [
      '/auth/login',
      '/auth/register',
      '/users/register',
      '/auth/refresh',
      '/auth/logout',
      '/auth/logout-all',
    ];

    for (const path of excluded) {
      expect(isAuthRefreshExcludedUrl(path)).toBe(true);
      expect(isAuthRefreshExcludedUrl(`/api${path}`)).toBe(true);
    }
    expect(isAuthRefreshExcludedUrl('/bookings')).toBe(false);

    const store = createSessionStore();
    const sync = createAuthSyncCoordinator(store, {
      getLocks: () => undefined,
      createChannel: () => null,
    });
    const refreshSpy = vi.spyOn(sync, 'coordinateRefresh');
    const client = createApiClient(store, sync);
    client.defaults.adapter = async (config) => {
      throw httpError(config, 401, { error: 'Unauthorized' });
    };

    for (const path of excluded) {
      await expect(client.post(path, {})).rejects.toMatchObject({
        response: { status: 401 },
      });
    }

    expect(refreshSpy).not.toHaveBeenCalled();
    sync.close();
  });

  it('clears in-memory session on definitive refresh 401 without wiping on transient 503', async () => {
    const store = createSessionStore();
    const sync = createAuthSyncCoordinator(store, {
      getLocks: () => undefined,
      createChannel: () => null,
    });
    const invalidatedListener = vi.fn();
    sync.subscribe((ev) => {
      if (ev.type === 'SESSION_INVALIDATED') invalidatedListener(ev);
    });

    store.setSession({
      accessToken: 'expired-jwt',
      tokenType: 'Bearer',
      expiresIn: 900_000,
      message: 'OK',
    });

    let refreshMode: 'transient-503' | 'definitive-401' = 'transient-503';
    const client = createApiClient(store, sync);
    client.defaults.adapter = async (config) => {
      const path = normalizeApiPath(config.url);
      if (path === '/auth/refresh') {
        if (refreshMode === 'transient-503') {
          throw httpError(config, 503, { message: 'Service Unavailable' });
        }
        throw httpError(config, 401, { message: 'Refresh token is revoked' });
      }
      throw httpError(config, 401, { message: 'Unauthorized' });
    };

    // Transient 503 rejects without wiping session or emitting SESSION_INVALIDATED
    await expect(client.get('/bookings')).rejects.toMatchObject({
      response: { status: 503 },
    });
    expect(store.getAccessToken()).toBe('expired-jwt');
    expect(invalidatedListener).not.toHaveBeenCalled();

    // Definitive 401 clears session and emits SESSION_INVALIDATED
    refreshMode = 'definitive-401';
    await expect(client.get('/bookings')).rejects.toMatchObject({
      response: { status: 401 },
    });
    expect(store.getAccessToken()).toBeNull();
    expect(invalidatedListener).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'SESSION_INVALIDATED',
        reason: 'reuse-detected',
      }),
    );
    sync.close();
  });

  it('preserves public train search, seat availability, PNR lookup, booking, and payment APIs', async () => {
    const store = createSessionStore();
    const sync = createAuthSyncCoordinator(store, {
      getLocks: () => undefined,
      createChannel: () => null,
    });
    const seen: Array<{ method?: string; url: string; auth?: string; withCredentials?: boolean }> = [];

    const client = createApiClient(store, sync);
    client.defaults.adapter = async (config) => {
      seen.push({
        method: config.method,
        url: normalizeApiPath(config.url),
        auth: headerValue(config, 'Authorization'),
        withCredentials: config.withCredentials,
      });
      return okResponse(config, { ok: true });
    };

    // Public endpoints work without any in-memory access token
    await client.get('/trains/search', { params: { from: 'HWH', to: 'NDLS' } });
    await client.get('/journeys/10/seats');
    await client.get('/bookings/pnr/9847291842');

    // Authenticated booking & payment attach Bearer token
    store.setSession({
      accessToken: 'active-jwt',
      tokenType: 'Bearer',
      expiresIn: 900_000,
      message: 'OK',
    });
    await client.post('/bookings', { journeyId: 10 });
    await client.post('/bookings/BKG-1/pay', { paymentMethod: 'MOCK_UPI', simulateFailure: false });

    expect(seen).toEqual([
      { method: 'get', url: '/trains/search', auth: undefined, withCredentials: true },
      { method: 'get', url: '/journeys/10/seats', auth: undefined, withCredentials: true },
      { method: 'get', url: '/bookings/pnr/9847291842', auth: undefined, withCredentials: true },
      { method: 'post', url: '/bookings', auth: 'Bearer active-jwt', withCredentials: true },
      { method: 'post', url: '/bookings/BKG-1/pay', auth: 'Bearer active-jwt', withCredentials: true },
    ]);
    sync.close();
  });
});
