import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiClient, normalizeApiPath } from '@/lib/api-client';
import { createSessionStore, LEGACY_AUTH_STORAGE_KEY } from '@/features/auth/session';
import {
  createAuthSyncCoordinator,
  type BroadcastChannelLike,
  type LockManagerLike,
} from '@/features/auth/sync';

function createMockWebLocks(): {
  locks: LockManagerLike;
  acquisitions: number;
} {
  let queue: Promise<void> = Promise.resolve();
  const state = {
    acquisitions: 0,
    locks: {
      request: async <T>(_name: string, callback: () => Promise<T>): Promise<T> => {
        const previous = queue;
        let release!: () => void;
        queue = new Promise<void>((resolve) => {
          release = resolve;
        });
        await previous;
        state.acquisitions += 1;
        try {
          return await callback();
        } finally {
          release();
        }
      },
    },
  };
  return state;
}

class FakeBroadcastBus {
  private readonly peers = new Set<FakeBroadcastChannel>();

  createChannel(): BroadcastChannelLike {
    const channel = new FakeBroadcastChannel(this);
    this.peers.add(channel);
    return channel;
  }

  broadcast(sender: FakeBroadcastChannel, data: unknown): void {
    for (const peer of Array.from(this.peers)) {
      if (peer === sender || peer.closed) continue;
      setTimeout(() => {
        if (!peer.closed && peer.onmessage) {
          peer.onmessage({ data } as MessageEvent<unknown>);
        }
      }, 0);
    }
  }

  remove(channel: FakeBroadcastChannel): void {
    this.peers.delete(channel);
  }
}

class FakeBroadcastChannel implements BroadcastChannelLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  closed = false;

  constructor(private readonly bus: FakeBroadcastBus) {}

  postMessage(message: unknown): void {
    if (this.closed) return;
    this.bus.broadcast(this, message);
  }

  close(): void {
    this.closed = true;
    this.onmessage = null;
    this.bus.remove(this);
  }
}

function okResponse<T>(config: InternalAxiosRequestConfig, data: T): AxiosResponse<T> {
  return {
    data,
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
  };
}

function httpError(config: InternalAxiosRequestConfig, status: number, data: unknown): AxiosError {
  return new AxiosError(
    `Request failed with status code ${status}`,
    'ERR_BAD_REQUEST',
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

function headerAuth(config: InternalAxiosRequestConfig): string | undefined {
  const headers = config.headers;
  if (!headers) return undefined;
  const raw =
    typeof (headers as AxiosHeaders).get === 'function'
      ? (headers as AxiosHeaders).get('Authorization')
      : (headers as Record<string, unknown>).Authorization;
  return typeof raw === 'string' ? raw : undefined;
}

describe('Cross-Tab Auth Coordination (Web Locks + BroadcastChannel)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('serializes simultaneous 401s across two tabs with 1 /auth/refresh and zero reuse revocation', async () => {
    const bus = new FakeBroadcastBus();
    const lockState = createMockWebLocks();

    const storeA = createSessionStore();
    const storeB = createSessionStore();
    storeA.setSession({ accessToken: 'old-jwt', tokenType: 'Bearer', expiresIn: 900_000, message: 'OK' }, { generation: 1 });
    storeB.setSession({ accessToken: 'old-jwt', tokenType: 'Bearer', expiresIn: 900_000, message: 'OK' }, { generation: 1 });

    const syncA = createAuthSyncCoordinator(storeA, {
      getLocks: () => lockState.locks,
      createChannel: () => bus.createChannel(),
    });
    const syncB = createAuthSyncCoordinator(storeB, {
      getLocks: () => lockState.locks,
      createChannel: () => bus.createChannel(),
    });

    // Simulate shared browser cookie jar and rotating refresh token server
    let activeCookieToken = 'T1';
    const revokedTokens = new Set<string>();
    let refreshCallCount = 0;
    let reuseDetected = false;

    const createAdapter = (tabName: string) => async (config: InternalAxiosRequestConfig) => {
      const path = normalizeApiPath(config.url);
      if (path === '/auth/refresh') {
        refreshCallCount += 1;
        const presentedCookie = activeCookieToken;
        await new Promise((resolve) => setTimeout(resolve, 20));
        if (revokedTokens.has(presentedCookie)) {
          reuseDetected = true;
          throw httpError(config, 401, { message: 'Refresh token reuse detected' });
        }
        revokedTokens.add(presentedCookie);
        activeCookieToken = `T${refreshCallCount + 1}`;
        return okResponse(config, {
          accessToken: `fresh-jwt-${tabName}`,
          tokenType: 'Bearer',
          expiresIn: 900_000,
          message: 'Refreshed',
        });
      }

      if (headerAuth(config) === 'Bearer fresh-jwt-A') {
        return okResponse(config, { tab: tabName, status: 'ok' });
      }
      throw httpError(config, 401, { message: 'Access token expired' });
    };

    const clientA = createApiClient(storeA, syncA);
    const clientB = createApiClient(storeB, syncB);
    clientA.defaults.adapter = createAdapter('A');
    clientB.defaults.adapter = createAdapter('B');

    const [resA, resB] = await Promise.all([
      clientA.get('/bookings'),
      clientB.get('/users/me'),
    ]);

    expect(resA.data).toEqual({ tab: 'A', status: 'ok' });
    expect(resB.data).toEqual({ tab: 'B', status: 'ok' });
    expect(refreshCallCount).toBe(1);
    expect(reuseDetected).toBe(false);
    expect(lockState.acquisitions).toBe(2);
    expect(storeA.getAccessToken()).toBe('fresh-jwt-A');
    expect(storeB.getAccessToken()).toBe('fresh-jwt-A');

    syncA.close();
    syncB.close();
  });

  it('prevents stale broadcasts from overwriting newer tokens across tabs and syncs logout', async () => {
    const bus = new FakeBroadcastBus();
    const lockState = createMockWebLocks();

    const storeA = createSessionStore();
    const storeB = createSessionStore();
    const syncA = createAuthSyncCoordinator(storeA, {
      getLocks: () => lockState.locks,
      createChannel: () => bus.createChannel(),
    });
    const syncB = createAuthSyncCoordinator(storeB, {
      getLocks: () => lockState.locks,
      createChannel: () => bus.createChannel(),
    });
    // Establish generation 3 on Tab B through coordinated commit (updates memory + railora_refresh_meta)
    storeB.writeRefreshMeta({ generation: 2, refreshedAtMs: Date.now() - 10_000 });
    syncB.commitAuthenticatedSession({
      accessToken: 'newer-jwt-gen-3',
      tokenType: 'Bearer',
      expiresIn: 900_000,
      message: 'OK',
    });
    expect(storeB.getGeneration()).toBe(3);

    const peerEventsB: string[] = [];
    syncB.subscribe((event) => {
      peerEventsB.push(event.type);
    });

    // A stale generation 2 refresh broadcast arrives -> Tab B must ignore it
    const rogueChannel = bus.createChannel();
    rogueChannel.postMessage({
      type: 'TOKEN_REFRESHED',
      senderId: 'stale-tab',
      accessToken: 'stale-jwt-gen-2',
      tokenType: 'Bearer',
      expiresIn: 900_000,
      expiresAtMs: Date.now() + 900_000,
      generation: 2,
      refreshedAtMs: Date.now() - 5_000,
    });

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(storeB.getAccessToken()).toBe('newer-jwt-gen-3');
    expect(peerEventsB).not.toContain('TOKEN_REFRESHED');

    // Tab A logs out -> advances monotonic generation to 4 and Tab B clears immediately
    const logoutGen = syncA.broadcastLogout({ reason: 'session-expired', notice: 'Signed out' });
    expect(logoutGen).toBe(4);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(storeB.getAccessToken()).toBeNull();
    expect(peerEventsB).toContain('LOGOUT');

    rogueChannel.close();
    syncA.close();
    syncB.close();
  });

  it('skips duplicate refresh even when BroadcastChannel delivery trails Web Lock acquisition by one macrotask', async () => {
    const bus = new FakeBroadcastBus();
    const lockState = createMockWebLocks();

    const storeA = createSessionStore();
    const storeB = createSessionStore();
    storeA.setSession({ accessToken: 'old-jwt', tokenType: 'Bearer', expiresIn: 900_000, message: 'OK' }, { generation: 1 });
    storeB.setSession({ accessToken: 'old-jwt', tokenType: 'Bearer', expiresIn: 900_000, message: 'OK' }, { generation: 1 });

    // Simulate a BroadcastChannel that delivers strictly after lock release via queued macrotask
    let broadcastDelivered = false;
    const trackingBusFactory = (): BroadcastChannelLike => {
      const inner = bus.createChannel();
      return {
        get onmessage() {
          return inner.onmessage;
        },
        set onmessage(handler) {
          inner.onmessage = handler
            ? (ev) => {
                broadcastDelivered = true;
                handler(ev);
              }
            : null;
        },
        postMessage: (msg) => inner.postMessage(msg),
        close: () => inner.close(),
      };
    };

    let sawNotYetDeliveredOnLockEntry = false;
    const wrappedLocks: LockManagerLike = {
      request: (name, cb) =>
        lockState.locks.request(name, async () => {
          if (lockState.acquisitions === 2 && !broadcastDelivered) {
            sawNotYetDeliveredOnLockEntry = true;
          }
          return cb();
        }),
    };

    const syncA = createAuthSyncCoordinator(storeA, {
      getLocks: () => wrappedLocks,
      createChannel: trackingBusFactory,
    });
    const syncB = createAuthSyncCoordinator(storeB, {
      getLocks: () => wrappedLocks,
      createChannel: trackingBusFactory,
    });

    let refreshCount = 0;
    const executeRefresh = (tab: string) => async () => {
      refreshCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return {
        accessToken: `fresh-jwt-${tab}`,
        tokenType: 'Bearer',
        expiresIn: 900_000,
        message: 'Refreshed',
      };
    };

    const [tokA, tokB] = await Promise.all([
      syncA.coordinateRefresh({ failedToken: 'old-jwt', executeRefresh: executeRefresh('A') }),
      syncB.coordinateRefresh({ failedToken: 'old-jwt', executeRefresh: executeRefresh('B') }),
    ]);

    expect(sawNotYetDeliveredOnLockEntry).toBe(true);
    expect(tokA).toBe('fresh-jwt-A');
    expect(tokB).toBe('fresh-jwt-A');
    expect(refreshCount).toBe(1);

    syncA.close();
    syncB.close();
  });

  it('serializes simultaneous two-tab startup legacy migration inside the Web Lock', async () => {
    localStorage.setItem(
      LEGACY_AUTH_STORAGE_KEY,
      JSON.stringify({
        accessToken: 'legacy-access',
        refreshToken: 'T_legacy',
        tokenType: 'Bearer',
        expiresIn: 900_000,
      }),
    );

    const bus = new FakeBroadcastBus();
    const lockState = createMockWebLocks();

    const storeA = createSessionStore();
    const storeB = createSessionStore();
    const syncA = createAuthSyncCoordinator(storeA, {
      getLocks: () => lockState.locks,
      createChannel: () => bus.createChannel(),
    });
    const syncB = createAuthSyncCoordinator(storeB, {
      getLocks: () => lockState.locks,
      createChannel: () => bus.createChannel(),
    });

    const submittedLegacyTokens: string[] = [];
    const executeRefresh = (tab: string) => async (legacyToken?: string) => {
      if (legacyToken) submittedLegacyTokens.push(`${tab}:${legacyToken}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
      return {
        accessToken: `migrated-jwt-${tab}`,
        tokenType: 'Bearer',
        expiresIn: 900_000,
        message: 'Migrated',
      };
    };

    const [outcomeA, outcomeB] = await Promise.all([
      syncA.runCoordinatedHydration({ executeRefresh: executeRefresh('A') }),
      syncB.runCoordinatedHydration({ executeRefresh: executeRefresh('B') }),
    ]);

    expect(outcomeA).toEqual({ status: 'hydrated', accessToken: 'migrated-jwt-A' });
    expect(outcomeB).toEqual({ status: 'hydrated', accessToken: 'migrated-jwt-A' });
    expect(submittedLegacyTokens).toEqual(['A:T_legacy']);
    expect(localStorage.getItem(LEGACY_AUTH_STORAGE_KEY)).toBeNull();
    expect(storeA.getAccessToken()).toBe('migrated-jwt-A');
    expect(storeB.getAccessToken()).toBe('migrated-jwt-A');

    syncA.close();
    syncB.close();
  });

  it('prevents parallel refresh rotation via storage/broadcast fallback when Web Locks are unavailable', async () => {
    const bus = new FakeBroadcastBus();
    const storeA = createSessionStore();
    const storeB = createSessionStore();
    storeA.setSession(
      { accessToken: 'old-jwt', tokenType: 'Bearer', expiresIn: 900_000, message: 'OK' },
      { generation: 1 },
    );
    storeB.setSession(
      { accessToken: 'old-jwt', tokenType: 'Bearer', expiresIn: 900_000, message: 'OK' },
      { generation: 1 },
    );

    const syncA = createAuthSyncCoordinator(storeA, {
      getLocks: () => undefined,
      createChannel: () => bus.createChannel(),
    });
    const syncB = createAuthSyncCoordinator(storeB, {
      getLocks: () => undefined,
      createChannel: () => bus.createChannel(),
    });

    let activeCookieToken = 'T1';
    const revokedTokens = new Set<string>();
    let refreshCallCount = 0;
    let reuseDetected = false;

    const createAdapter = (tabName: string) => async (config: InternalAxiosRequestConfig) => {
      const path = normalizeApiPath(config.url);
      if (path === '/auth/refresh') {
        refreshCallCount += 1;
        const presentedCookie = activeCookieToken;
        await new Promise((resolve) => setTimeout(resolve, 25));
        if (revokedTokens.has(presentedCookie)) {
          reuseDetected = true;
          throw httpError(config, 401, { message: 'Refresh token reuse detected' });
        }
        revokedTokens.add(presentedCookie);
        activeCookieToken = `T${refreshCallCount + 1}`;
        return okResponse(config, {
          accessToken: `fallback-jwt-${tabName}`,
          tokenType: 'Bearer',
          expiresIn: 900_000,
          message: 'Refreshed',
        });
      }

      if (headerAuth(config) === 'Bearer fallback-jwt-A') {
        return okResponse(config, { tab: tabName, status: 'ok' });
      }
      throw httpError(config, 401, { message: 'Access token expired' });
    };

    const clientA = createApiClient(storeA, syncA);
    const clientB = createApiClient(storeB, syncB);
    clientA.defaults.adapter = createAdapter('A');
    clientB.defaults.adapter = createAdapter('B');

    const [resA, resB] = await Promise.all([
      clientA.get('/bookings'),
      clientB.get('/users/me'),
    ]);

    expect(resA.data).toEqual({ tab: 'A', status: 'ok' });
    expect(resB.data).toEqual({ tab: 'B', status: 'ok' });
    expect(refreshCallCount).toBe(1);
    expect(reuseDetected).toBe(false);
    expect(storeA.getAccessToken()).toBe('fallback-jwt-A');
    expect(storeB.getAccessToken()).toBe('fallback-jwt-A');

    syncA.close();
    syncB.close();
  });

  it('fails closed without issuing a second refresh if fallback lease remains held past wait budget', async () => {
    const storeB = createSessionStore();
    storeB.setSession(
      { accessToken: 'old-jwt', tokenType: 'Bearer', expiresIn: 900_000, message: 'OK' },
      { generation: 1 },
    );

    localStorage.setItem(
      'railora_refresh_lock',
      JSON.stringify({ owner: 'stalled-tab', expiresAtMs: Date.now() + 60_000 }),
    );

    const syncB = createAuthSyncCoordinator(storeB, {
      getLocks: () => undefined,
      createChannel: () => null,
      fallbackLockWaitMs: 15,
    });

    let parallelRefreshCalled = false;
    await expect(
      syncB.coordinateRefresh({
        failedToken: 'old-jwt',
        executeRefresh: async () => {
          parallelRefreshCalled = true;
          return {
            accessToken: 'unsafe-parallel-jwt',
            tokenType: 'Bearer',
            expiresIn: 900_000,
            message: 'Refreshed',
          };
        },
      }),
    ).rejects.toThrow(/already in progress/i);

    expect(parallelRefreshCalled).toBe(false);
    expect(storeB.getAccessToken()).toBe('old-jwt');
    syncB.close();
  });
});
