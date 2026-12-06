import { describe, expect, it } from 'vitest';
import { creaseAfterDelivery, creaseAfterUndo, PENDING_NEW_BATSMAN } from './crease';

const striker = '33333333-3333-4333-8333-333333333333';
const nonStriker = '44444444-4444-4444-8444-444444444444';
const bowler = '22222222-2222-4222-8222-222222222222';

describe('creaseAfterDelivery', () => {
  it('keeps a rotated pair when nobody is out', () => {
    const update = creaseAfterDelivery(
      { strikerId: striker, nonStrikerId: nonStriker },
      { newStrikerId: nonStriker, newNonStrikerId: striker },
    );

    expect(update.crease).toEqual({ strikerId: nonStriker, nonStrikerId: striker });
    expect(update.pendingEnd).toBeNull();
  });

  it('does not store the wicket sentinel as the striker', () => {
    const update = creaseAfterDelivery(
      { strikerId: striker, nonStrikerId: nonStriker },
      { newStrikerId: PENDING_NEW_BATSMAN, newNonStrikerId: nonStriker },
    );

    expect(update.crease.strikerId).toBeNull();
    expect(update.crease.strikerId).not.toBe(PENDING_NEW_BATSMAN);
    expect(update.crease.nonStrikerId).toBe(nonStriker);
    expect(update.pendingEnd).toBe('striker');
  });

  it('leaves the non-striker end empty when the striker is run out after crossing', () => {
    const update = creaseAfterDelivery(
      { strikerId: striker, nonStrikerId: nonStriker },
      { newStrikerId: nonStriker, newNonStrikerId: PENDING_NEW_BATSMAN },
    );

    expect(update.crease).toEqual({ strikerId: nonStriker, nonStrikerId: null });
    expect(update.pendingEnd).toBe('nonStriker');
  });
});

describe('creaseAfterUndo', () => {
  it('restores the batters and bowler who faced the undone ball', () => {
    expect(creaseAfterUndo({
      strikerId: striker,
      nonStrikerId: nonStriker,
      bowlerId: bowler,
    })).toEqual({
      strikerId: striker,
      nonStrikerId: nonStriker,
      bowlerId: bowler,
    });
  });
});
