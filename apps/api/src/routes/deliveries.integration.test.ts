import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import Fastify from 'fastify';
import fastifyJwt from '@fastify/jwt';
import { env } from '../config';

vi.mock('../db/index', () => ({
  db: {
    query: {
      innings: {
        findFirst: vi.fn(),
      },
      delivery: {
        findFirst: vi.fn(),
      },
    },
  },
}));

vi.mock('../engine/scoring-engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../engine/scoring-engine')>();
  return {
    ...actual,
    scoringEngine: {
      recordDelivery: vi.fn(),
      undoLastBall: vi.fn(),
      correctDelivery: vi.fn(),
    },
  };
});

vi.mock('../services/scoring-orchestrator', () => ({
  orchestrateDeliveryRecorded: vi.fn(),
  orchestrateDeliveryUndone: vi.fn(),
}));

import { db } from '../db/index';
import { scoringEngine } from '../engine/scoring-engine';
import { orchestrateDeliveryRecorded } from '../services/scoring-orchestrator';
import { deliveryRoutes } from './deliveries';

const MATCH_ID = '11111111-1111-4111-8111-111111111111';
const POST_URL = `/api/v1/matches/${MATCH_ID}/deliveries`;

const validDeliveryBody = {
  innings_num: 1,
  bowler_id: '22222222-2222-4222-8222-222222222222',
  striker_id: '33333333-3333-4333-8333-333333333333',
  non_striker_id: '44444444-4444-4444-8444-444444444444',
  runs_batsman: 1,
};

describe('POST /api/v1/matches/:id/deliveries', () => {
  let app: ReturnType<typeof Fastify>;
  const originalAllowDevAuth = env.ALLOW_DEV_AUTH;

  beforeAll(async () => {
    env.ALLOW_DEV_AUTH = false;
    app = Fastify();
    await app.register(fastifyJwt, { secret: 'test-secret' });

    app.addHook('onRequest', async (request) => {
      const authHeader = request.headers.authorization;
      if (authHeader?.startsWith('Bearer ')) {
        try {
          const decoded = await request.jwtVerify();
          (request as any).user = decoded;
        } catch {
          // leave user unset — route preHandler will reject
        }
      }
    });

    await app.register(deliveryRoutes, { prefix: '/api/v1/matches' });
    await app.ready();
  });

  afterAll(async () => {
    env.ALLOW_DEV_AUTH = originalAllowDevAuth;
    await app.close();
  });

  function signToken(roles: string[]) {
    return app.jwt.sign({ sub: 'user-123', roles });
  }

  it('returns 401 without authentication', async () => {
    const res = await app.inject({
      method: 'POST',
      url: POST_URL,
      payload: validDeliveryBody,
    });

    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.body)).toEqual({ error: 'Authentication required' });
    expect(scoringEngine.recordDelivery).not.toHaveBeenCalled();
    expect(orchestrateDeliveryRecorded).not.toHaveBeenCalled();
  });

  it('returns 403 for spectator role', async () => {
    const token = signToken(['spectator']);
    const res = await app.inject({
      method: 'POST',
      url: POST_URL,
      headers: { authorization: `Bearer ${token}` },
      payload: validDeliveryBody,
    });

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body)).toEqual({
      error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
    });
    expect(scoringEngine.recordDelivery).not.toHaveBeenCalled();
    expect(orchestrateDeliveryRecorded).not.toHaveBeenCalled();
  });

  it('returns 400 with validation errors for invalid body', async () => {
    const token = signToken(['scorer']);
    const res = await app.inject({
      method: 'POST',
      url: POST_URL,
      headers: { authorization: `Bearer ${token}` },
      payload: {},
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.message).toBe('Invalid request body');
    expect(body.error.details).toBeDefined();
    expect(body.error.details.innings_num).toBeDefined();
    expect(body.error.details.bowler_id).toBeDefined();
    expect(body.error.details.striker_id).toBeDefined();
    expect(body.error.details.non_striker_id).toBeDefined();
    expect(scoringEngine.recordDelivery).not.toHaveBeenCalled();
    expect(orchestrateDeliveryRecorded).not.toHaveBeenCalled();
  });

  it('returns the stored ball when a retry repeats client_id after the stack moved', async () => {
    const token = signToken(['scorer']);
    const existing = {
      id: '55555555-5555-4555-8555-555555555555',
      clientId: '66666666-6666-4666-8666-666666666666',
      strikerId: validDeliveryBody.striker_id,
      nonStrikerId: validDeliveryBody.non_striker_id,
      runsBatsman: 1,
      extraType: null,
      isWicket: false,
      dismissedId: null,
      isDeadBall: false,
      inningsScore: 1,
      inningsWickets: 0,
      inningsOvers: '0.1',
      runRate: '6.00',
      undoStackPos: 1,
    };
    vi.mocked(db.query.delivery.findFirst).mockResolvedValueOnce(existing as never);

    const res = await app.inject({
      method: 'POST',
      url: POST_URL,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        ...validDeliveryBody,
        client_id: existing.clientId,
        expected_stack_pos: 0,
      },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.idempotent).toBe(true);
    expect(body.delivery.id).toBe(existing.id);
    expect(body.newStrikerId).toBe(validDeliveryBody.non_striker_id);
    expect(body.newNonStrikerId).toBe(validDeliveryBody.striker_id);
    expect(scoringEngine.recordDelivery).not.toHaveBeenCalled();
    expect(db.query.innings.findFirst).not.toHaveBeenCalled();
  });

  it('returns the stored ball when a retry arrives after the innings already ended', async () => {
    const token = signToken(['scorer']);
    const existing = {
      id: '77777777-7777-4777-8777-777777777777',
      clientId: '88888888-8888-4888-8888-888888888888',
      strikerId: validDeliveryBody.striker_id,
      nonStrikerId: validDeliveryBody.non_striker_id,
      runsBatsman: 4,
      extraType: null,
      isWicket: false,
      dismissedId: null,
      isDeadBall: false,
      inningsScore: 120,
      inningsWickets: 4,
      inningsOvers: '20.0',
      runRate: '6.00',
      undoStackPos: 120,
    };
    vi.mocked(db.query.delivery.findFirst).mockResolvedValueOnce(existing as never);

    const res = await app.inject({
      method: 'POST',
      url: POST_URL,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        ...validDeliveryBody,
        runs_batsman: 4,
        client_id: existing.clientId,
        expected_stack_pos: 119,
      },
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).idempotent).toBe(true);
    expect(scoringEngine.recordDelivery).not.toHaveBeenCalled();
  });
});
