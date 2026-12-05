import type { BallDisplay } from '../../stores/scoring-store';
import type { ExtrasMode } from './types';

export function toBallDisplay(runs: number, extras: ExtrasMode, isWicket: boolean): BallDisplay {
  if (isWicket) return { label: 'W', type: 'wicket' };
  if (extras === 'wide') return { label: `Wd${runs > 0 ? '+' + runs : ''}`, type: 'wide' };
  if (extras === 'noball') return { label: `Nb${runs > 0 ? '+' + runs : ''}`, type: 'noball' };
  if (extras === 'bye') return { label: `B${runs}`, type: 'bye' };
  if (extras === 'legbye') return { label: `Lb${runs}`, type: 'legbye' };
  if (runs === 0) return { label: '0', type: 'dot' };
  if (runs === 4) return { label: '4', type: 'four' };
  if (runs === 6) return { label: '6', type: 'six' };
  return { label: String(runs), type: 'run' };
}

export function getPlayerName(entry: any, fallback: string, allPlayerNames: Record<string, string>) {
  if (!entry) return fallback;
  return entry.playerName || entry.player_name || allPlayerNames[entry.playerId] || fallback;
}

export function getBatStats(entry: any) {
  return {
    runs: entry?.runs ?? entry?.runsScored ?? 0,
    balls: entry?.balls ?? entry?.ballsFaced ?? 0,
    fours: entry?.fours ?? 0,
    sixes: entry?.sixes ?? 0,
  };
}

export function calcSR(runs: number, balls: number) {
  return balls > 0 ? ((runs / balls) * 100).toFixed(1) : '0.0';
}

export function getBowlStats(entry: any) {
  return {
    overs: entry?.overs ?? entry?.oversBowled ?? '0.0',
    maidens: entry?.maidens ?? 0,
    runs: entry?.runsConceded ?? entry?.runs ?? 0,
    wickets: entry?.wickets ?? 0,
  };
}

export function calcEcon(runs: number, overs: string | number) {
  const o = typeof overs === 'string' ? parseFloat(overs) : overs;
  if (!o || o === 0) return '0.00';
  const completedOvers = Math.floor(o);
  const partialBalls = Math.round((o - completedOvers) * 10);
  const totalBalls = completedOvers * 6 + partialBalls;
  return totalBalls > 0 ? ((runs / totalBalls) * 6).toFixed(2) : '0.00';
}

export function buildDeliveryDescription(runs: number, extras: ExtrasMode, isWicket: boolean): string {
  if (isWicket) return 'Wicket!';
  const parts: string[] = [];
  if (extras !== 'normal') {
    const names: Record<ExtrasMode, string> = {
      normal: '', wide: 'Wide', noball: 'No Ball', bye: 'Bye', legbye: 'Leg Bye', penalty: 'Penalty',
    };
    parts.push(names[extras]);
  }
  if (runs === 0 && extras === 'normal') return 'Dot ball';
  if (runs > 0) parts.push(`${runs} run${runs > 1 ? 's' : ''}`);
  return parts.join(' + ') || 'Delivery recorded';
}

/** Legal balls already bowled in the current over, from a cricket overs string such as "12.4". */
export function legalBallsFromOvers(overs: string | number | null | undefined): number {
  const raw = String(overs ?? '0.0');
  const balls = parseInt(raw.split('.')[1] ?? '0', 10);
  return Number.isFinite(balls) ? balls : 0;
}

export interface OfflineCrease {
  strikerId: string;
  nonStrikerId: string;
  /** Legal balls already completed in the over before this delivery. */
  legalBallsInOver: number;
  /** True when the delivery about to be recorded is a free hit. */
  isFreeHit: boolean;
}

export interface OfflineDeliveryInput {
  runs_batsman: number;
  extra_type: string | null;
  is_wicket: boolean;
  dismissed_player_id?: string | null;
}

export interface OfflineDeliveryOutcome extends OfflineCrease {
  overCompleted: boolean;
  nextIsFreeHit: boolean;
}

/**
 * Crease after a ball that was queued offline, before the server sees it.
 *
 * The scorer keeps sending deliveries with whatever striker and bowler are
 * selected. If those ids are not advanced here, every queued ball names the
 * opening striker, and the first ball of the next over still names the bowler
 * who just finished — the API rejects that ball and the runs are dropped.
 *
 * Rotation matches `resolveStrikerRotation` in the scoring engine: odd
 * batsman runs, then the end of an over. `ballsPerOver` must match the
 * format the server will use when the queue is replayed.
 */
export function applyOfflineDeliveryOutcome(
  crease: OfflineCrease,
  input: OfflineDeliveryInput,
  ballsPerOver = 6,
): OfflineDeliveryOutcome {
  const extra = input.extra_type;
  const isLegal = extra !== 'wide' && extra !== 'noball';
  const newLegalBalls = isLegal ? crease.legalBallsInOver + 1 : crease.legalBallsInOver;
  const overCompleted = isLegal && newLegalBalls >= ballsPerOver;

  let newStriker = crease.strikerId;
  let newNonStriker = crease.nonStrikerId;

  if ((input.runs_batsman ?? 0) % 2 === 1) {
    [newStriker, newNonStriker] = [newNonStriker, newStriker];
  }
  if (overCompleted) {
    [newStriker, newNonStriker] = [newNonStriker, newStriker];
  }
  if (input.is_wicket && input.dismissed_player_id) {
    if (input.dismissed_player_id === newStriker) {
      newStriker = 'PENDING_NEW_BATSMAN';
    } else if (input.dismissed_player_id === newNonStriker) {
      newNonStriker = 'PENDING_NEW_BATSMAN';
    }
  }

  const nextIsFreeHit = extra === 'noball'
    || (crease.isFreeHit && (extra === 'wide' || extra === 'noball'));

  return {
    strikerId: newStriker,
    nonStrikerId: newNonStriker,
    legalBallsInOver: overCompleted ? 0 : newLegalBalls,
    isFreeHit: nextIsFreeHit,
    overCompleted,
    nextIsFreeHit,
  };
}

export function computeRunRate(totalRuns: number, oversStr: string) {
  const oversNum = parseFloat(String(oversStr));
  const completedOvers = Math.floor(oversNum);
  const partialBalls = Math.round((oversNum - completedOvers) * 10);
  const totalBalls = completedOvers * 6 + partialBalls;
  if (totalBalls === 0) return '0.00';
  return ((totalRuns / totalBalls) * 6).toFixed(2);
}
