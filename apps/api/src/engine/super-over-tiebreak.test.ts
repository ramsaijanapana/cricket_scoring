import { describe, expect, it } from 'vitest';
import {
  countSuperOverScoringShots,
  resolveSuperOverTieBreak,
  tiedSuperOverPair,
} from './super-over-tiebreak';

describe('tied super over', () => {
  const regulation = [
    { id: 'reg-1', isSuperOver: false, status: 'completed', totalRuns: 180, battingTeamId: 'team-a' },
    { id: 'reg-2', isSuperOver: false, status: 'completed', totalRuns: 180, battingTeamId: 'team-b' },
  ];

  it('selects the level super over pair and ignores the regulation innings', () => {
    // Team A batted first in the match but second in the super over.
    // The tie break has to follow the super over, not the 20-over totals.
    const pair = tiedSuperOverPair([
      ...regulation,
      { id: 'so-1', isSuperOver: true, status: 'completed', totalRuns: 10, battingTeamId: 'team-b' },
      { id: 'so-2', isSuperOver: true, status: 'completed', totalRuns: 10, battingTeamId: 'team-a' },
    ]);

    expect(pair?.map((inn) => inn.id)).toEqual(['so-1', 'so-2']);
  });

  it('does not treat an unfinished super over or a super over won on runs as tied', () => {
    expect(tiedSuperOverPair([
      ...regulation,
      { id: 'so-1', isSuperOver: true, status: 'completed', totalRuns: 12, battingTeamId: 'team-a' },
    ])).toBeNull();

    expect(tiedSuperOverPair([
      ...regulation,
      { id: 'so-1', isSuperOver: true, status: 'completed', totalRuns: 12, battingTeamId: 'team-a' },
      { id: 'so-2', isSuperOver: true, status: 'completed', totalRuns: 8, battingTeamId: 'team-b' },
    ])).toBeNull();
  });

  it('uses the latest pair after an earlier super over was also tied', () => {
    const pair = tiedSuperOverPair([
      { id: 'so-1', isSuperOver: true, status: 'completed', totalRuns: 8, battingTeamId: 'team-a' },
      { id: 'so-2', isSuperOver: true, status: 'completed', totalRuns: 8, battingTeamId: 'team-b' },
      { id: 'so-3', isSuperOver: true, status: 'completed', totalRuns: 6, battingTeamId: 'team-b' },
      { id: 'so-4', isSuperOver: true, status: 'completed', totalRuns: 6, battingTeamId: 'team-a' },
    ]);

    expect(pair?.map((inn) => inn.id)).toEqual(['so-3', 'so-4']);
  });
});

describe('super over scoring shots', () => {
  it('counts a four as a boundary and a six as both a boundary and a six', () => {
    expect(countSuperOverScoringShots([
      { runsBatsman: 4 },
      { runsBatsman: 6 },
      { runsBatsman: 1 },
      { runsBatsman: 0 },
    ])).toEqual({ boundaries: 2, sixes: 1 });
  });
});

describe('resolveSuperOverTieBreak', () => {
  it('awards the match to the super over side with more boundaries', () => {
    // Team A scored more boundaries across the regulation match. That must
    // not matter: Team B hit the only super-over boundary.
    const decision = resolveSuperOverTieBreak(
      { battingTeamId: 'team-b', boundaries: 1, sixes: 0 },
      { battingTeamId: 'team-a', boundaries: 0, sixes: 0 },
    );

    expect(decision).toEqual({
      winnerId: 'team-b',
      reason: 'boundaries',
      firstCount: 1,
      secondCount: 0,
    });
  });

  it('uses sixes when the super over boundary counts are level', () => {
    const decision = resolveSuperOverTieBreak(
      { battingTeamId: 'team-a', boundaries: 1, sixes: 0 },
      { battingTeamId: 'team-b', boundaries: 1, sixes: 1 },
    );

    expect(decision).toEqual({
      winnerId: 'team-b',
      reason: 'sixes',
      firstCount: 0,
      secondCount: 1,
    });
  });

  it('asks for another super over when boundaries and sixes are level', () => {
    expect(resolveSuperOverTieBreak(
      { battingTeamId: 'team-a', boundaries: 2, sixes: 1 },
      { battingTeamId: 'team-b', boundaries: 2, sixes: 1 },
    )).toBeNull();
  });
});
