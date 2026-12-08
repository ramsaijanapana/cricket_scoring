import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import Fastify from 'fastify';
import fastifyJwt from '@fastify/jwt';

const REFRESH_URL = '/api/v1/auth/refresh';

const userData = {
  userId: 'user-123',
  email: 'test@example.com',
  role: 'spectator',
};

const redisMocks = vi.hoisted(() => {
  const store = new Map<string, string>();
  const sets = new Map<string, Set<string>>();

  return {
    store,
    sets,
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
      return 'OK';
    }),
    del: vi.fn(async (key: string) => {
      store.delete(key);
      sets.delete(key);
      return 1;
    }),
    srem: vi.fn(async (key: string, member: string) => {
      sets.get(key)?.delete(member);
      return 1;
    }),
    sadd: vi.fn(async (key: string, member: string) => {
      if (!sets.has(key)) sets.set(key, new Set());
      sets.get(key)!.add(member);
      return 1;
    }),
    smembers: vi.fn(async (key: string) => Array.from(sets.get(key) ?? [])),
    reset() {
      store.clear();
      sets.clear();
      this.get.mockClear();
      this.set.mockClear();
      this.del.mockClear();
      this.srem.mockClear();
      this.sadd.mockClear();
      this.smembers.mockClear();
    },
  };
});

const dbMocks = vi.hoisted(() => ({
  account: { id: 'user-123', isActive: true } as { id: string; isActive: boolean } | null,
}));

vi.mock('ioredis', () => ({
  default: class MockRedis {
    get = redisMocks.get;
    set = redisMocks.set;
    del = redisMocks.del;
    srem = redisMocks.srem;
    sadd = redisMocks.sadd;
    smembers = redisMocks.smembers;
  },
}));

vi.mock('argon2', () => ({
  hash: vi.fn(async () => 'hashed-password'),
  argon2id: 2,
}));

vi.mock('../db/index', () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(async () => (dbMocks.account ? [dbMocks.account] : [])),
        })),
      })),
    })),
    insert: vi.fn(),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(async () => []),
      })),
    })),
  },
}));

vi.mock('../services/email-service', () => ({
  sendVerificationEmail: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
}));

import { authRoutes } from './auth';

describe('POST /api/v1/auth/refresh', () => {
  let app: ReturnType<typeof Fastify>;

  beforeAll(async () => {
    app = Fastify();
    await app.register(fastifyJwt, { secret: 'test-secret' });
    await app.register(authRoutes, { prefix: '/api/v1/auth' });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    redisMocks.reset();
    dbMocks.account = { id: userData.userId, isActive: true };
  });

  it('returns 400 when refresh_token is missing', async () => {
    const res = await app.inject({
      method: 'POST',
      url: REFRESH_URL,
      payload: {},
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toEqual({ error: 'refresh_token is required' });
  });

  it('returns 401 for invalid or expired refresh token', async () => {
    const res = await app.inject({
      method: 'POST',
      url: REFRESH_URL,
      payload: { refresh_token: 'unknown-token' },
    });

    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.body)).toEqual({ error: 'Invalid or expired refresh token' });
  });

  it('returns new access and refresh tokens for valid refresh token', async () => {
    const oldToken = 'valid-refresh-token';
    redisMocks.store.set(`refresh:${oldToken}`, JSON.stringify(userData));
    redisMocks.sets.set(`sessions:${userData.userId}`, new Set([oldToken]));

    const res = await app.inject({
      method: 'POST',
      url: REFRESH_URL,
      payload: { refresh_token: oldToken },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.access_token).toBeTypeOf('string');
    expect(body.refresh_token).toBeTypeOf('string');
    expect(body.refresh_token).not.toBe(oldToken);
    expect(body.expires_in).toBe(3600);
  });

  it('invalidates the old refresh token after successful refresh', async () => {
    const oldToken = 'rotate-me-token';
    redisMocks.store.set(`refresh:${oldToken}`, JSON.stringify(userData));
    redisMocks.sets.set(`sessions:${userData.userId}`, new Set([oldToken]));

    await app.inject({
      method: 'POST',
      url: REFRESH_URL,
      payload: { refresh_token: oldToken },
    });

    expect(redisMocks.del).toHaveBeenCalledWith(`refresh:${oldToken}`);
    expect(redisMocks.srem).toHaveBeenCalledWith(`sessions:${userData.userId}`, oldToken);
    expect(redisMocks.store.has(`refresh:${oldToken}`)).toBe(false);

    const retry = await app.inject({
      method: 'POST',
      url: REFRESH_URL,
      payload: { refresh_token: oldToken },
    });

    expect(retry.statusCode).toBe(401);
  });

  it('rejects a refresh token after the account is deactivated', async () => {
    const oldToken = 'deactivated-user-token';
    redisMocks.store.set(`refresh:${oldToken}`, JSON.stringify(userData));
    redisMocks.sets.set(`sessions:${userData.userId}`, new Set([oldToken, 'other-session']));
    redisMocks.store.set('refresh:other-session', JSON.stringify(userData));
    dbMocks.account = { id: userData.userId, isActive: false };

    const res = await app.inject({
      method: 'POST',
      url: REFRESH_URL,
      payload: { refresh_token: oldToken },
    });

    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.body)).toEqual({ error: 'Account is deactivated' });
    expect(redisMocks.store.has(`refresh:${oldToken}`)).toBe(false);
    expect(redisMocks.store.has('refresh:other-session')).toBe(false);
    expect(redisMocks.sets.has(`sessions:${userData.userId}`)).toBe(false);
  });
});

describe('POST /api/v1/auth/reset-password', () => {
  let app: ReturnType<typeof Fastify>;

  beforeAll(async () => {
    app = Fastify();
    await app.register(fastifyJwt, { secret: 'test-secret' });
    await app.register(authRoutes, { prefix: '/api/v1/auth' });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    redisMocks.reset();
    dbMocks.account = { id: userData.userId, isActive: true };
  });

  it('rejects a new password shorter than 8 characters', async () => {
    redisMocks.store.set('reset:reset-token', userData.userId);

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      payload: { token: 'reset-token', newPassword: 'short' },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toEqual({ error: 'Password must be at least 8 characters' });
    expect(redisMocks.store.has('reset:reset-token')).toBe(true);
  });

  it('revokes every refresh session when the password changes', async () => {
    redisMocks.store.set('reset:reset-token', userData.userId);
    redisMocks.sets.set(
      `sessions:${userData.userId}`,
      new Set(['stolen-refresh', 'phone-refresh']),
    );
    redisMocks.store.set('refresh:stolen-refresh', JSON.stringify(userData));
    redisMocks.store.set('refresh:phone-refresh', JSON.stringify(userData));

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      payload: { token: 'reset-token', newPassword: 'new-password-1' },
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ message: 'Password reset successful' });
    expect(redisMocks.store.has('reset:reset-token')).toBe(false);
    expect(redisMocks.store.has('refresh:stolen-refresh')).toBe(false);
    expect(redisMocks.store.has('refresh:phone-refresh')).toBe(false);
    expect(redisMocks.sets.has(`sessions:${userData.userId}`)).toBe(false);
  });
});
