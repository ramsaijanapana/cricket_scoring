import { describe, expect, it } from 'vitest';
import { summarizeBatting } from './batting-record';

describe('batting records', () => {
  it('does not treat an unbeaten innings as a dismissal when isNotOut was never set', () => {
    const summary = summarizeBatting([
      { didNotBat: false, ballsFaced: 60, runsScored: 80, isOut: false },
      { didNotBat: false, ballsFaced: 15, runsScored: 20, isOut: true },
    ]);

    expect(summary.notOuts).toBe(1);
    expect(summary.dismissals).toBe(1);
    expect(summary.average).toBe(100);
  });

  it('drops did-not-bat squad rows from the average', () => {
    const didNotBat = { didNotBat: true, ballsFaced: 0, runsScored: 0, isOut: false };
    const summary = summarizeBatting([
      { didNotBat: false, ballsFaced: 30, runsScored: 40, isOut: true },
      ...Array.from({ length: 9 }, () => didNotBat),
    ]);

    expect(summary.innings).toBe(1);
    expect(summary.average).toBe(40);
  });

  it('keeps runs scored while the did-not-bat flag is still set', () => {
    const summary = summarizeBatting([
      { didNotBat: true, ballsFaced: 12, runsScored: 24, isOut: false },
    ]);

    expect(summary.innings).toBe(1);
    expect(summary.runs).toBe(24);
    expect(summary.dismissals).toBe(0);
    expect(summary.average).toBeNull();
  });

  it('counts a duck as a dismissal and an innings', () => {
    const summary = summarizeBatting([
      { didNotBat: true, ballsFaced: 1, runsScored: 0, isOut: true },
    ]);

    expect(summary.innings).toBe(1);
    expect(summary.dismissals).toBe(1);
    expect(summary.average).toBe(0);
  });
});
