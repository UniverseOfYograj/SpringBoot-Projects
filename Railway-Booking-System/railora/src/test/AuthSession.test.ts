import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearSession,
  createSessionStore,
  getAccessToken,
  getSession,
  LEGACY_AUTH_STORAGE_KEY,
  REFRESH_META_STORAGE_KEY,
  setSession,
} from '@/features/auth/session';
import { getSafeRedirectPath } from '@/features/auth/redirect';
import type { AuthResponse } from '@/features/auth/types';

function makeAuthResponse(accessToken: string, expiresIn = 900_000): AuthResponse {
  return {
    accessToken,
    tokenType: 'Bearer',
    expiresIn,
    message: 'OK',
  };
}

describe('Auth Session Store & Token Handling', () => {
  beforeEach(() => {
    clearSession();
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    clearSession();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('stores accessToken strictly in memory and never persists tokens to storage or cookies', () => {
    const legacyFieldPayload = {
      ...makeAuthResponse('in-memory-jwt'),
      refreshToken: 'must-never-persist',
    } as AuthResponse;

    setSession(legacyFieldPayload);

    expect(getAccessToken()).toBe('in-memory-jwt');
    expect(getSession()).toEqual({
      accessToken: 'in-memory-jwt',
      tokenType: 'Bearer',
      expiresIn: 900_000,
      message: 'OK',
    });
    expect(localStorage.getItem(LEGACY_AUTH_STORAGE_KEY)).toBeNull();
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe('');
  });

  it('does not read legacy localStorage sessions as active in-memory sessions', () => {
    localStorage.setItem(
      LEGACY_AUTH_STORAGE_KEY,
      JSON.stringify({
        accessToken: 'legacy-access',
        refreshToken: 'legacy-refresh',
        tokenType: 'Bearer',
        expiresIn: 900_000,
      }),
    );

    const store = createSessionStore();
    expect(store.getSession()).toBeNull();
    expect(store.getAccessToken()).toBeNull();

    const legacy = store.readLegacySession();
    expect(legacy.rawPresent).toBe(true);
    expect(legacy.corrupt).toBe(false);
    expect(legacy.session?.refreshToken).toBe('legacy-refresh');
  });

  it('handles corrupt legacy localStorage safely without throwing', () => {
    localStorage.setItem(LEGACY_AUTH_STORAGE_KEY, '{invalid-json');
    const store = createSessionStore();
    const result = store.readLegacySession();

    expect(result).toEqual({
      rawPresent: true,
      session: null,
      corrupt: true,
    });
  });

  it('writes only non-secret monotonic generation metadata to railora_refresh_meta', () => {
    const store = createSessionStore();
    store.writeRefreshMeta({ generation: 4, refreshedAtMs: 1_700_000_000_000 });

    const raw = localStorage.getItem(REFRESH_META_STORAGE_KEY);
    expect(raw).not.toBeNull();
    expect(raw).not.toContain('accessToken');
    expect(raw).not.toContain('refreshToken');
    expect(store.readRefreshMeta()).toEqual({
      generation: 4,
      refreshedAtMs: 1_700_000_000_000,
      loggedOut: false,
    });
  });

  it('validates replacement freshness against failed tokens and expiry skew', () => {
    const store = createSessionStore();
    const now = 1_000_000;
    store.setSession(makeAuthResponse('jwt-2', 60_000), { generation: 2, now, refreshedAtMs: now });

    expect(store.isTokenFreshForReplacement('jwt-2', now + 1_000)).toBe(false);
    expect(store.isTokenFreshForReplacement('jwt-1', now + 1_000)).toBe(true);
    // Within 6s (10% of 60s) expiry skew window -> treated as not fresh
    expect(store.isTokenFreshForReplacement('jwt-1', now + 55_000)).toBe(false);
  });

  it('rejects stale TOKEN_REFRESHED updates using monotonic generation and expiry checks', () => {
    const store = createSessionStore();
    const now = 2_000_000;
    store.setSession(makeAuthResponse('jwt-gen-5', 900_000), {
      generation: 5,
      refreshedAtMs: now,
      now,
    });

    // Older generation is rejected even with longer expiry
    expect(
      store.applyRemoteRefresh(
        {
          accessToken: 'stale-gen-4',
          generation: 4,
          expiresAtMs: now + 5_000_000,
          refreshedAtMs: now + 1_000,
        },
        now,
      ),
    ).toBe(false);
    expect(store.getAccessToken()).toBe('jwt-gen-5');

    // Equal generation with earlier refreshedAtMs or earlier expiry is rejected
    expect(
      store.applyRemoteRefresh(
        {
          accessToken: 'stale-same-gen',
          generation: 5,
          expiresAtMs: now + 800_000,
          refreshedAtMs: now - 100,
        },
        now,
      ),
    ).toBe(false);
    expect(store.getAccessToken()).toBe('jwt-gen-5');

    // Already expired token is rejected regardless of higher generation
    expect(
      store.applyRemoteRefresh(
        {
          accessToken: 'already-expired-gen-6',
          generation: 6,
          expiresAtMs: now - 1,
          refreshedAtMs: now,
        },
        now,
      ),
    ).toBe(false);
    expect(store.getAccessToken()).toBe('jwt-gen-5');

    // Strictly newer generation with valid future expiry succeeds
    expect(
      store.applyRemoteRefresh(
        {
          accessToken: 'fresh-gen-6',
          generation: 6,
          expiresAtMs: now + 900_000,
          refreshedAtMs: now + 500,
        },
        now,
      ),
    ).toBe(true);
    expect(store.getAccessToken()).toBe('fresh-gen-6');
    expect(store.getGeneration()).toBe(6);
  });

  it('prevents delayed earlier-generation broadcasts from resurrecting a logged-out session', () => {
    const store = createSessionStore();
    const now = 3_000_000;
    store.setSession(makeAuthResponse('jwt-gen-2', 900_000), {
      generation: 2,
      refreshedAtMs: now,
      now,
    });

    // Local or remote logout advances monotonic generation to 3
    expect(store.applyRemoteLogout(3)).toBe(true);
    expect(store.getAccessToken()).toBeNull();
    expect(store.getGeneration()).toBe(3);

    // Delayed broadcast from generation 2 or 3 cannot resurrect the session
    expect(
      store.applyRemoteRefresh(
        {
          accessToken: 'resurrect-attempt-2',
          generation: 2,
          expiresAtMs: now + 900_000,
          refreshedAtMs: now,
        },
        now,
      ),
    ).toBe(false);
    expect(
      store.applyRemoteRefresh(
        {
          accessToken: 'resurrect-attempt-3',
          generation: 3,
          expiresAtMs: now + 900_000,
          refreshedAtMs: now,
        },
        now,
      ),
    ).toBe(false);
    expect(store.getAccessToken()).toBeNull();

    // Subsequent fresh login at generation 4 works and stale logout(3) is ignored
    store.setSession(makeAuthResponse('jwt-gen-4', 900_000), {
      generation: 4,
      refreshedAtMs: now + 1000,
      now: now + 1000,
    });
    expect(store.applyRemoteLogout(3)).toBe(false);
    expect(store.getAccessToken()).toBe('jwt-gen-4');
  });

  it('validates redirect targets and rejects open-redirect payloads', () => {
    expect(getSafeRedirectPath('/')).toBe('/');
    expect(getSafeRedirectPath('/search?from=HWH&to=NDLS')).toBe('/search?from=HWH&to=NDLS');
    expect(getSafeRedirectPath('  /search?from=HWH&to=NDLS#results  ')).toBe(
      '/search?from=HWH&to=NDLS#results',
    );
    expect(getSafeRedirectPath('/bookings')).toBe('/bookings');
    expect(getSafeRedirectPath('/search?q=caf%C3%A9')).toBe('/search?q=caf%C3%A9');

    expect(getSafeRedirectPath('//evil.com/phish')).toBe('/');
    expect(getSafeRedirectPath('/\\evil.com/phish')).toBe('/');
    expect(getSafeRedirectPath('https://evil.com/login')).toBe('/');
    expect(getSafeRedirectPath('javascript:alert(1)')).toBe('/');
    expect(getSafeRedirectPath('bookings')).toBe('/');
    expect(getSafeRedirectPath('   ')).toBe('/');
    expect(getSafeRedirectPath(undefined, '/login')).toBe('/login');
    expect(getSafeRedirectPath(null, '')).toBe('');
    expect(getSafeRedirectPath('//evil.com/phish', '/login')).toBe('/login');
    expect(getSafeRedirectPath('/%2f/evil.com')).toBe('/');
    expect(getSafeRedirectPath('/%5cevil.com')).toBe('/');
    expect(getSafeRedirectPath('/bookings/%E0%A4%A')).toBe('/');
  });

  it('rejects control characters in redirect targets while allowing printable boundaries', () => {
    expect(getSafeRedirectPath('/\u0000evil.com')).toBe('/');
    expect(getSafeRedirectPath('/bookings\u0000?tab=1')).toBe('/');
    expect(getSafeRedirectPath('/\tevil.com')).toBe('/');
    expect(getSafeRedirectPath('/\nevil.com')).toBe('/');
    expect(getSafeRedirectPath('/bookings\revil.com')).toBe('/');
    expect(getSafeRedirectPath('/bookings\u001f/next')).toBe('/');
    expect(getSafeRedirectPath('/bookings\u007f/next')).toBe('/');
    expect(getSafeRedirectPath('/bookings%20next')).toBe('/bookings%20next');
    expect(getSafeRedirectPath('/bookings~v1')).toBe('/bookings~v1');
  });
});
