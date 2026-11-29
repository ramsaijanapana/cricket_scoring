export type DeliveryExtra = 'wide' | 'noball' | 'bye' | 'legbye' | 'penalty' | null | undefined;

/**
 * Dismissals a delivery is allowed to record.
 *
 * A no-ball cannot dismiss a batter bowled, caught, lbw, stumped, or hit wicket.
 * A wide cannot dismiss a batter bowled, caught, or lbw. A free hit only allows a run-out.
 * Retired hurt is not a dismissal off the ball, except on a free hit where the
 * existing scorer path only accepts a run-out.
 */
const NO_BALL_WICKETS = new Set([
  'run_out',
  'obstructing',
  'handled_ball',
  'timed_out',
]);

const WIDE_WICKETS = new Set([
  'run_out',
  'stumped',
  'hit_wicket',
  'obstructing',
  'handled_ball',
  'timed_out',
]);

export function dismissalAllowed(
  extraType: DeliveryExtra,
  wicketType: string | null | undefined,
  options?: { isWicket?: boolean; isFreeHit?: boolean },
): boolean {
  if (options?.isWicket === false) return true;
  if (options?.isFreeHit) return wicketType === 'run_out';
  if (wicketType === 'retired_hurt') return true;
  if (extraType === 'noball') return !!wicketType && NO_BALL_WICKETS.has(wicketType);
  if (extraType === 'wide') return !!wicketType && WIDE_WICKETS.has(wicketType);
  return true;
}
