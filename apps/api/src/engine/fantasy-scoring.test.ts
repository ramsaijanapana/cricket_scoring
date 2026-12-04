import { describe, expect, it } from 'vitest';
import {
  aggregateBowlingSpells,
  calculatePlayerPoints,
  mergeRules,
} from './fantasy-scoring';

const rules = mergeRules({});

describe('fantasy bowling points', () => {
  it('awards the economy bonus for a spell that concedes nothing', () => {
    // 4 overs, 0 runs is economy 0.00, which is under 6 and used to be skipped
    // because the scorer required a rate greater than zero.
    const { total, breakdown } = calculatePlayerPoints(
      null,
      { wicketsTaken: 0, maidens: 4, oversBowled: '4.0', economyRate: '0.00' },
      null,
      rules,
    );

    expect(breakdown).toContainEqual({ reason: 'economy_bonus', points: 6 });
    expect(breakdown).toContainEqual({ reason: 'maidens', points: 48 });
    expect(total).toBe(54);
  });

  it('still penalises an expensive spell', () => {
    const { breakdown } = calculatePlayerPoints(
      null,
      { wicketsTaken: 1, maidens: 0, oversBowled: '4.0', economyRate: '15.00' },
      null,
      rules,
    );

    expect(breakdown).toContainEqual({ reason: 'economy_penalty', points: -6 });
    expect(breakdown).toContainEqual({ reason: 'wickets', points: 25 });
  });
});

describe('aggregateBowlingSpells', () => {
  it('adds cricket overs by balls and recomputes economy across a super over', () => {
    // 4 overs for 24 (economy 6.00) plus a super over of 15.
    // The old sum kept the super-over rate of 15.00, a -6 penalty.
    // Combined: 39 runs off 30 balls = 7.80, which is a +2 bonus.
    const combined = aggregateBowlingSpells([
      { wicketsTaken: 1, maidens: 0, oversBowled: '4.0', runsConceded: 24 },
      { wicketsTaken: 0, maidens: 0, oversBowled: '1.0', runsConceded: 15 },
    ]);

    expect(combined).toEqual({
      wicketsTaken: 1,
      maidens: 0,
      oversBowled: '5.0',
      economyRate: '7.80',
    });

    const { breakdown } = calculatePlayerPoints(null, combined, null, rules);
    expect(breakdown).toContainEqual({ reason: 'economy_bonus', points: 2 });
    expect(breakdown).not.toContainEqual({ reason: 'economy_penalty', points: -6 });
  });

  it('carries partial overs instead of adding them as decimals', () => {
    // 1.4 + 0.4 is 14 balls (2.2), not the decimal 1.8 that misses the 2-over minimum.
    const combined = aggregateBowlingSpells([
      { wicketsTaken: 0, maidens: 0, oversBowled: '1.4', runsConceded: 10 },
      { wicketsTaken: 0, maidens: 0, oversBowled: '0.4', runsConceded: 4 },
    ]);

    expect(combined).toMatchObject({ oversBowled: '2.2', economyRate: '6.00' });

    const { breakdown } = calculatePlayerPoints(null, combined, null, rules);
    expect(breakdown).toContainEqual({ reason: 'economy_bonus', points: 6 });
  });
});
