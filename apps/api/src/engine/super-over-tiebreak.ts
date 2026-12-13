/**
 * Super-over tie break.
 *
 * A tied super over is decided from that super over only: more boundaries
 * (fours and sixes), then more sixes. Equal counts mean another super over.
 * Regulation-innings boundaries are not part of the tie break — using them
 * awards the match to the side that scored more in the first 20 overs even
 * when the other side hit the only boundaries in the super over.
 */

export interface SuperOverInningsRef {
  isSuperOver: boolean;
  status: string;
  totalRuns: number;
}

export interface SuperOverSideShots {
  battingTeamId: string;
  boundaries: number;
  sixes: number;
}

export interface SuperOverTieBreak {
  winnerId: string;
  reason: 'boundaries' | 'sixes';
  firstCount: number;
  secondCount: number;
}

/** Last completed super-over pair when those two innings finished level. */
export function tiedSuperOverPair<T extends SuperOverInningsRef>(
  inningsList: readonly T[],
): [T, T] | null {
  const completedSuperOvers = inningsList.filter((inn) => inn.isSuperOver && inn.status === 'completed');
  if (completedSuperOvers.length < 2 || completedSuperOvers.length % 2 !== 0) return null;

  const first = completedSuperOvers[completedSuperOvers.length - 2];
  const second = completedSuperOvers[completedSuperOvers.length - 1];
  if (first.totalRuns !== second.totalRuns) return null;
  return [first, second];
}

/** Fours and sixes off the bat. A six counts as one boundary and one six. */
export function countSuperOverScoringShots(
  deliveries: ReadonlyArray<{ runsBatsman: number }>,
): { boundaries: number; sixes: number } {
  let boundaries = 0;
  let sixes = 0;
  for (const ball of deliveries) {
    if (ball.runsBatsman === 4) boundaries += 1;
    if (ball.runsBatsman === 6) {
      boundaries += 1;
      sixes += 1;
    }
  }
  return { boundaries, sixes };
}

/**
 * @param first  side that batted first in the tied super over
 * @param second side that chased in the tied super over
 * @returns the winner, or null when another super over is required
 */
export function resolveSuperOverTieBreak(
  first: SuperOverSideShots,
  second: SuperOverSideShots,
): SuperOverTieBreak | null {
  if (first.boundaries !== second.boundaries) {
    const firstWins = first.boundaries > second.boundaries;
    return {
      winnerId: firstWins ? first.battingTeamId : second.battingTeamId,
      reason: 'boundaries',
      firstCount: first.boundaries,
      secondCount: second.boundaries,
    };
  }

  if (first.sixes !== second.sixes) {
    const firstWins = first.sixes > second.sixes;
    return {
      winnerId: firstWins ? first.battingTeamId : second.battingTeamId,
      reason: 'sixes',
      firstCount: first.sixes,
      secondCount: second.sixes,
    };
  }

  return null;
}
