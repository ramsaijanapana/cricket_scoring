/**
 * Batting-record rules shared by career stats and the records leaderboard.
 *
 * A squad row is created for every player in the batting order. `didNotBat`
 * marks the ones who have not come in, but a later batter can still score
 * while that flag stays set. Dismissal is stored on `isOut`. `isNotOut`
 * stays false for a normal unbeaten innings — it is only set when a
 * retired-hurt batter returns — so averages must not read it.
 */

export interface BattingInningsRow {
  didNotBat: boolean;
  ballsFaced: number;
  runsScored: number;
  isOut: boolean;
}

export function countsAsBattingInnings(row: BattingInningsRow): boolean {
  return !row.didNotBat || row.ballsFaced > 0 || row.runsScored > 0 || row.isOut;
}

export function isUnbeatenInnings(row: { isOut: boolean }): boolean {
  return !row.isOut;
}

/** Runs per dismissal. Null when the player has not been dismissed. */
export function battingAverage(totalRuns: number, dismissals: number): number | null {
  if (dismissals <= 0) return null;
  return Math.round((totalRuns / dismissals) * 100) / 100;
}

export function summarizeBatting(rows: readonly BattingInningsRow[]): {
  innings: number;
  runs: number;
  notOuts: number;
  dismissals: number;
  average: number | null;
} {
  const played = rows.filter(countsAsBattingInnings);
  const runs = played.reduce((sum, row) => sum + row.runsScored, 0);
  const notOuts = played.filter(isUnbeatenInnings).length;
  const dismissals = played.length - notOuts;
  return {
    innings: played.length,
    runs,
    notOuts,
    dismissals,
    average: battingAverage(runs, dismissals),
  };
}
