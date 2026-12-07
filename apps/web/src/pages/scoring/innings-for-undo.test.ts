import { describe, expect, it } from 'vitest';
import { inningsIdForUndo } from './innings-for-undo';

describe('inningsIdForUndo', () => {
  it('undoes the live innings while play is still going', () => {
    const id = inningsIdForUndo([
      { id: 'innings-1', status: 'completed', inningsNumber: 1 },
      { id: 'innings-2', status: 'in_progress', inningsNumber: 2 },
    ]);

    expect(id).toBe('innings-2');
  });

  it('undoes the innings that just ended once none are in progress', () => {
    // The completing ball moves the innings out of the in-progress lookup.
    // Falling back to the first completed innings would reverse innings 1
    // while the scorer is trying to take back the last ball of innings 2.
    const id = inningsIdForUndo([
      { id: 'innings-1', status: 'completed', inningsNumber: 1 },
      { id: 'innings-2', status: 'completed', inningsNumber: 2 },
    ]);

    expect(id).toBe('innings-2');
  });

  it('returns no id when there is nothing to reverse', () => {
    expect(inningsIdForUndo(undefined)).toBe('');
    expect(inningsIdForUndo([])).toBe('');
    expect(inningsIdForUndo([{ id: '', status: 'completed', inningsNumber: 1 }])).toBe('');
  });
});
