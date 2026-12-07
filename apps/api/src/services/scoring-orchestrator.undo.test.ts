import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./cache', () => ({
  cacheSet: vi.fn(),
  cacheInvalidate: vi.fn(),
  invalidateMatchCache: vi.fn(),
}));

vi.mock('./realtime', () => ({
  broadcast: {
    status: vi.fn(),
    delivery: vi.fn(),
    milestone: vi.fn(),
  },
}));

vi.mock('../db/index', () => ({
  db: { query: {} },
}));

vi.mock('./notification-service', () => ({
  queueScoringEventFanout: vi.fn(),
}));

import { invalidateMatchCache } from './cache';
import { orchestrateDeliveryUndone } from './scoring-orchestrator';

describe('orchestrateDeliveryUndone', () => {
  beforeEach(() => {
    vi.mocked(invalidateMatchCache).mockClear();
  });

  it('drops the cached match detail so the undone innings is not still shown as over', async () => {
    // GET /matches/:id caches the full detail, including innings status, for
    // five minutes. Undo reopens the innings in the database. Leaving that
    // cache in place puts the scorer back on the innings-break screen.
    // The returned promise is what the route awaits before it responds.
    vi.mocked(invalidateMatchCache).mockResolvedValue(undefined);

    const pending = orchestrateDeliveryUndone('match-1', 'delivery-1');

    expect(pending).toBeInstanceOf(Promise);
    await pending;
    expect(invalidateMatchCache).toHaveBeenCalledWith('match-1');
  });
});
