import { describe, expect, it } from 'vitest';
import { buildWicketDelivery } from './utils';

describe('buildWicketDelivery', () => {
  it('keeps a stumping off a wide as a wide, so the over does not lose a ball', () => {
    const result = buildWicketDelivery('stumped', 'wide', 0);

    expect(result).toEqual({
      ok: true,
      delivery: { runs_batsman: 0, runs_extras: 1, extra_type: 'wide', total_runs: 1 },
    });
  });

  it('keeps a no-ball on a run-out and credits only the completed runs to the batter', () => {
    const result = buildWicketDelivery('run_out', 'noball', 1);

    expect(result).toEqual({
      ok: true,
      delivery: { runs_batsman: 1, runs_extras: 1, extra_type: 'noball', total_runs: 2 },
    });
  });

  it('records runs completed off a bye as byes, not batter runs', () => {
    const result = buildWicketDelivery('run_out', 'bye', 2);

    expect(result).toEqual({
      ok: true,
      delivery: { runs_batsman: 0, runs_extras: 2, extra_type: 'bye', total_runs: 2 },
    });
  });

  it('records a legal-ball wicket with no extra', () => {
    const result = buildWicketDelivery('bowled', 'normal', 0);

    expect(result).toEqual({
      ok: true,
      delivery: { runs_batsman: 0, runs_extras: 0, extra_type: null, total_runs: 0 },
    });
  });

  it('refuses a bowled dismissal while wide is selected', () => {
    const result = buildWicketDelivery('bowled', 'wide', 0);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/wide/i);
  });

  it('refuses a stumping off a no-ball', () => {
    const result = buildWicketDelivery('stumped', 'noball', 0);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/no-ball/i);
  });
});
