/** Sentinel returned by the scoring engine when a wicket opened an end. Never send it as a player id. */
export const PENDING_NEW_BATSMAN = 'PENDING_NEW_BATSMAN';

export type CreaseEnd = 'striker' | 'nonStriker';

export interface CreaseIds {
  strikerId: string | null;
  nonStrikerId: string | null;
}

export interface CreaseUpdate {
  crease: CreaseIds;
  /** Which end is empty until the scorer picks the next batter. */
  pendingEnd: CreaseEnd | null;
}

/**
 * Apply the server's strike rotation without storing the wicket sentinel.
 * The open end stays empty so the next delivery cannot be charged to
 * PENDING_NEW_BATSMAN or to the batter who was just dismissed.
 */
export function creaseAfterDelivery(
  current: CreaseIds,
  next: { newStrikerId?: string | null; newNonStrikerId?: string | null },
): CreaseUpdate {
  const pendingStriker = next.newStrikerId === PENDING_NEW_BATSMAN;
  const pendingNonStriker = next.newNonStrikerId === PENDING_NEW_BATSMAN;

  return {
    crease: {
      strikerId: pendingStriker ? null : (next.newStrikerId || current.strikerId),
      nonStrikerId: pendingNonStriker ? null : (next.newNonStrikerId || current.nonStrikerId),
    },
    pendingEnd: pendingStriker ? 'striker' : pendingNonStriker ? 'nonStriker' : null,
  };
}

/** Crease that faced the ball being undone. That pair faces the next ball. */
export function creaseAfterUndo(delivery: {
  strikerId?: string | null;
  nonStrikerId?: string | null;
  bowlerId?: string | null;
}): { strikerId: string | null; nonStrikerId: string | null; bowlerId: string | null } {
  return {
    strikerId: delivery.strikerId ?? null,
    nonStrikerId: delivery.nonStrikerId ?? null,
    bowlerId: delivery.bowlerId ?? null,
  };
}
