import { describe, expect, it } from 'vitest';
import {
  applyOfflineDeliveryOutcome,
  legalBallsFromOvers,
  type OfflineCrease,
} from './utils';

const openers: OfflineCrease = {
  strikerId: 'striker',
  nonStrikerId: 'non-striker',
  legalBallsInOver: 0,
  isFreeHit: false,
};

describe('legalBallsFromOvers', () => {
  it('reads the ball count from cricket notation', () => {
    expect(legalBallsFromOvers('12.4')).toBe(4);
    expect(legalBallsFromOvers('3.0')).toBe(0);
    expect(legalBallsFromOvers(null)).toBe(0);
  });
});

describe('applyOfflineDeliveryOutcome', () => {
  it('swaps strike after an odd number of batsman runs so the next queued ball names the other batter', () => {
    const afterSingle = applyOfflineDeliveryOutcome(openers, {
      runs_batsman: 1,
      extra_type: null,
      is_wicket: false,
    });

    expect(afterSingle.strikerId).toBe('non-striker');
    expect(afterSingle.nonStrikerId).toBe('striker');
    expect(afterSingle.legalBallsInOver).toBe(1);
    expect(afterSingle.overCompleted).toBe(false);
  });

  it('keeps strike after an even score', () => {
    const afterFour = applyOfflineDeliveryOutcome(openers, {
      runs_batsman: 4,
      extra_type: null,
      is_wicket: false,
    });

    expect(afterFour.strikerId).toBe('striker');
    expect(afterFour.legalBallsInOver).toBe(1);
  });

  it('does not count a wide toward the over, and carries a free hit across that wide', () => {
    const afterWide = applyOfflineDeliveryOutcome(
      { ...openers, legalBallsInOver: 5, isFreeHit: true },
      { runs_batsman: 0, extra_type: 'wide', is_wicket: false },
    );

    expect(afterWide.legalBallsInOver).toBe(5);
    expect(afterWide.overCompleted).toBe(false);
    expect(afterWide.nextIsFreeHit).toBe(true);
  });

  it('completes the over on the sixth legal ball and resets the count so the next over can start', () => {
    let crease = { ...openers };
    for (let ball = 0; ball < 5; ball++) {
      const next = applyOfflineDeliveryOutcome(crease, {
        runs_batsman: 0,
        extra_type: null,
        is_wicket: false,
      });
      crease = next;
      expect(next.overCompleted).toBe(false);
    }

    const endOfOver = applyOfflineDeliveryOutcome(crease, {
      runs_batsman: 1,
      extra_type: null,
      is_wicket: false,
    });

    expect(endOfOver.overCompleted).toBe(true);
    expect(endOfOver.legalBallsInOver).toBe(0);
    // Five dots leave the original striker facing the sixth ball.
    // A single crosses, then the over ends and crosses back.
    expect(endOfOver.strikerId).toBe('striker');
    expect(endOfOver.nonStrikerId).toBe('non-striker');
  });

  it('marks the dismissed batter pending so the next ball is not queued against them', () => {
    const afterWicket = applyOfflineDeliveryOutcome(openers, {
      runs_batsman: 0,
      extra_type: null,
      is_wicket: true,
      dismissed_player_id: 'striker',
    });

    expect(afterWicket.strikerId).toBe('PENDING_NEW_BATSMAN');
    expect(afterWicket.nonStrikerId).toBe('non-striker');
  });

  it('arms a free hit after a no-ball and clears it on the next legal ball', () => {
    const afterNoBall = applyOfflineDeliveryOutcome(openers, {
      runs_batsman: 0,
      extra_type: 'noball',
      is_wicket: false,
    });
    expect(afterNoBall.nextIsFreeHit).toBe(true);
    expect(afterNoBall.legalBallsInOver).toBe(0);

    const afterFreeHit = applyOfflineDeliveryOutcome(afterNoBall, {
      runs_batsman: 0,
      extra_type: null,
      is_wicket: false,
    });
    expect(afterFreeHit.nextIsFreeHit).toBe(false);
    expect(afterFreeHit.legalBallsInOver).toBe(1);
  });
});
