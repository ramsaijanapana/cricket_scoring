import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import Fastify from 'fastify';
import fastifyJwt from '@fastify/jwt';
import { env } from '../config';

const TOURNAMENT_ID = '11111111-1111-4111-8111-111111111111';
const BASE_URL = '/api/v1/tournaments';

const mockTournament = {
  id: TOURNAMENT_ID,
  name: 'Summer League',
  format: 't20',
  startDate: new Date('2026-07-01'),
  endDate: new Date('2026-08-01'),
  createdAt: new Date('2026-06-01'),
};

const dbMocks = vi.hoisted(() => {
  const returning = vi.fn();
  const values = vi.fn(() => ({ returning }));
  const insert = vi.fn(() => ({ values }));

  return {
    tournamentFindMany: vi.fn(),
    tournamentFindFirst: vi.fn(),
    matchFindMany: vi.fn(),
    matchTeamFindMany: vi.fn(),
    teamFindMany: vi.fn(),
    inningsFindMany: vi.fn(),
    formatFindMany: vi.fn(),
    returning,
    values,
    insert,
  };
});

vi.mock('../db/index', () => ({
  db: {
    query: {
      tournament: {
        findMany: dbMocks.tournamentFindMany,
        findFirst: dbMocks.tournamentFindFirst,
      },
      match: { findMany: dbMocks.matchFindMany },
      matchTeam: { findMany: dbMocks.matchTeamFindMany },
      team: { findMany: dbMocks.teamFindMany },
      innings: { findMany: dbMocks.inningsFindMany },
      matchFormatConfig: { findMany: dbMocks.formatFindMany },
    },
    insert: dbMocks.insert,
  },
}));

import { tournamentRoutes } from './tournaments';

describe('Tournament routes', () => {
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

    await app.register(tournamentRoutes, { prefix: BASE_URL });
    await app.ready();
  });

  afterAll(async () => {
    env.ALLOW_DEV_AUTH = originalAllowDevAuth;
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    dbMocks.returning.mockResolvedValue([mockTournament]);
    dbMocks.matchFindMany.mockResolvedValue([]);
    dbMocks.matchTeamFindMany.mockResolvedValue([]);
    dbMocks.teamFindMany.mockResolvedValue([]);
    dbMocks.inningsFindMany.mockResolvedValue([]);
    dbMocks.formatFindMany.mockResolvedValue([]);
  });

  function signToken() {
    return app.jwt.sign({ sub: 'user-123', roles: ['admin'] });
  }

  it('GET / returns paginated tournaments with computed status', async () => {
    dbMocks.tournamentFindMany.mockResolvedValueOnce([mockTournament]);

    const res = await app.inject({ method: 'GET', url: BASE_URL });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({
      id: TOURNAMENT_ID,
      name: 'Summer League',
      status: expect.stringMatching(/upcoming|live|completed/),
    });
    expect(body.pagination).toMatchObject({ page: 1, limit: 20 });
  });

  it('POST / returns 401 without authentication', async () => {
    const res = await app.inject({
      method: 'POST',
      url: BASE_URL,
      payload: { name: 'New Cup', format: 't20' },
    });

    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.body)).toEqual({ error: 'Authentication required' });
    expect(dbMocks.insert).not.toHaveBeenCalled();
  });

  it('POST / returns 400 for invalid tournament body', async () => {
    const res = await app.inject({
      method: 'POST',
      url: BASE_URL,
      headers: { authorization: `Bearer ${signToken()}` },
      payload: { name: '', format: 't20' },
    });

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBeDefined();
    expect(dbMocks.insert).not.toHaveBeenCalled();
  });

  it('POST / creates tournament and returns 201', async () => {
    const res = await app.inject({
      method: 'POST',
      url: BASE_URL,
      headers: { authorization: `Bearer ${signToken()}` },
      payload: { name: 'Winter Cup', format: 'odi', season: '2026' },
    });

    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.body);
    expect(body).toMatchObject({
      id: TOURNAMENT_ID,
      name: 'Summer League',
      teamIds: [],
    });
    expect(dbMocks.insert).toHaveBeenCalledOnce();
  });

  it('GET /:id returns 404 when tournament not found', async () => {
    dbMocks.tournamentFindFirst.mockResolvedValueOnce(undefined);

    const res = await app.inject({ method: 'GET', url: `${BASE_URL}/${TOURNAMENT_ID}` });

    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.body)).toEqual({ error: 'Tournament not found' });
  });

  it('GET /:id/points-table returns empty table when no matches exist', async () => {
    dbMocks.tournamentFindFirst.mockResolvedValueOnce(mockTournament);
    dbMocks.matchFindMany.mockResolvedValueOnce([]);

    const res = await app.inject({
      method: 'GET',
      url: `${BASE_URL}/${TOURNAMENT_ID}/points-table`,
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ pointsTable: [] });
  });

  it('charges an all-out side its full allotment and ignores the super over', async () => {
    const formatId = '22222222-2222-4222-8222-222222222222';
    const matchId = '33333333-3333-4333-8333-333333333333';
    const teamA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const teamB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    dbMocks.tournamentFindFirst.mockResolvedValueOnce(mockTournament);
    dbMocks.matchFindMany.mockResolvedValueOnce([{
      id: matchId,
      status: 'completed',
      formatConfigId: formatId,
      isDlsApplied: false,
      winnerTeamId: teamB,
      isDeleted: false,
    }]);
    dbMocks.formatFindMany.mockResolvedValueOnce([{ id: formatId, oversPerInnings: 20 }]);
    dbMocks.matchTeamFindMany.mockResolvedValueOnce([
      { matchId, teamId: teamA },
      { matchId, teamId: teamB },
    ]);
    dbMocks.teamFindMany.mockResolvedValueOnce([
      { id: teamA, name: 'Team A' },
      { id: teamB, name: 'Team B' },
    ]);
    dbMocks.inningsFindMany.mockResolvedValueOnce([
      {
        matchId,
        battingTeamId: teamA,
        bowlingTeamId: teamB,
        totalRuns: 100,
        totalOvers: '15.2',
        allOut: true,
        isSuperOver: false,
      },
      {
        matchId,
        battingTeamId: teamB,
        bowlingTeamId: teamA,
        totalRuns: 101,
        totalOvers: '10.1',
        allOut: false,
        isSuperOver: false,
      },
      {
        matchId,
        battingTeamId: teamA,
        bowlingTeamId: teamB,
        totalRuns: 18,
        totalOvers: '1.0',
        allOut: false,
        isSuperOver: true,
      },
      {
        matchId,
        battingTeamId: teamB,
        bowlingTeamId: teamA,
        totalRuns: 6,
        totalOvers: '0.4',
        allOut: false,
        isSuperOver: true,
      },
    ]);

    const res = await app.inject({
      method: 'GET',
      url: `${BASE_URL}/${TOURNAMENT_ID}/points-table`,
    });

    expect(res.statusCode).toBe(200);
    const { pointsTable } = JSON.parse(res.body);
    const rowA = pointsTable.find((row: { teamId: string }) => row.teamId === teamA);
    const rowB = pointsTable.find((row: { teamId: string }) => row.teamId === teamB);
    const chaseOvers = 10 + 1 / 6;
    // 100/20 faced, 101 conceded from 10.1. Super-over 18 and 6 must not move this.
    expect(rowA.nrr).toBeCloseTo(100 / 20 - 101 / chaseOvers, 3);
    expect(rowB.nrr).toBeCloseTo(101 / chaseOvers - 100 / 20, 3);
    expect(rowA.points).toBe(0);
    expect(rowB.points).toBe(2);
  });
});
