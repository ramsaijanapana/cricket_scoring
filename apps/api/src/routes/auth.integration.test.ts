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
    exists: vi.fn(async (key: string) => (store.has(key) ? 1 : 0)),
    reset() {
      store.clear();
      sets.clear();
      this.get.mockClear();
      this.set.mockClear();
      this.del.mockClear();
      this.srem.mockClear();
      this.sadd.mockClear();
      this.smembers.mockClear();
      this.exists.mockClear();
    },
  };
});

vi.mock('ioredis', () => ({
  default: class MockRedis {
    get = redisMocks.get;
    set = redisMocks.set;
    del = redisMocks.del;
    srem = redisMocks.srem;
    sadd = redisMocks.sadd;
    smembers = redisMocks.smembers;
    exists = redisMocks.exists;
  },
}));

vi.mock('../db/index', () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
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
});

describe('auth sessions', () => {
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
  });

  it('lists session handles and does not reveal refresh tokens', async () => {
    const phone = 'phone-refresh-token-secret';
    const laptop = 'laptop-refresh-token-secret';
    redisMocks.store.set(`refresh:${phone}`, JSON.stringify(userData));
    redisMocks.store.set(`refresh:${laptop}`, JSON.stringify(userData));
    redisMocks.sets.set(`sessions:${userData.userId}`, new Set([phone, laptop]));

    const access = app.jwt.sign({
      sub: userData.userId,
      email: userData.email,
      roles: ['spectator'],
    });
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/sessions',
      headers: { authorization: `Bearer ${access}` },
    });

    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain(phone);
    expect(res.body).not.toContain(laptop);
    const body = JSON.parse(res.body);
    expect(body.sessions).toHaveLength(2);
    expect(body.sessions.every((session: { tokenId: string; active: boolean }) =>
      session.active === true && /^[a-f0-9]{64}$/.test(session.tokenId),
    )).toBe(true);

    const revoke = await app.inject({
      method: 'DELETE',
      url: `/api/v1/auth/sessions/${body.sessions[0].tokenId}`,
      headers: { authorization: `Bearer ${access}` },
    });
    expect(revoke.statusCode).toBe(200);

    const remaining = [phone, laptop].filter((token) => redisMocks.store.has(`refresh:${token}`));
    expect(remaining).toHaveLength(1);

    const stillValid = await app.inject({
      method: 'POST',
      url: REFRESH_URL,
      payload: { refresh_token: remaining[0] },
    });
    expect(stillValid.statusCode).toBe(200);

    const revoked = remaining[0] === phone ? laptop : phone;
    const denied = await app.inject({
      method: 'POST',
      url: REFRESH_URL,
      payload: { refresh_token: revoked },
    });
    expect(denied.statusCode).toBe(401);
  });

  it('returns 401 when listing sessions without a bearer token', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/auth/sessions' });

    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.body)).toEqual({ error: 'Authentication required' });
  });

  it('returns 404 when revoking an unknown session handle', async () => {
    const access = app.jwt.sign({ sub: userData.userId });
    const res = await app.inject({
      method: 'DELETE',
      url: '/api/v1/auth/sessions/deadbeef',
      headers: { authorization: `Bearer ${access}` },
    });

    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.body)).toEqual({ error: 'Session not found' });
  });
});
