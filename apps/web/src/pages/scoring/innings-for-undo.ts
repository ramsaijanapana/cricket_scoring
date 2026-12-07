export interface UndoInningsRef {
  id: string;
  status: string;
  inningsNumber?: number | null;
}

/**
 * Which innings an undo should reverse.
 *
 * The scoring page treats "current" as the innings still in progress. Once the
 * ball that ends an innings is stored, that innings is completed and drops out
 * of the live lookup. Undo still has to target it, or the last wicket / winning
 * runs can never be taken back.
 */
export function inningsIdForUndo(
  innings: readonly UndoInningsRef[] | null | undefined,
): string {
  if (!innings || innings.length === 0) return '';

  const live = innings.find((item) => item.status === 'in_progress' && item.id);
  if (live) return live.id;

  let latest: UndoInningsRef | null = null;
  let latestNumber = -1;
  for (const item of innings) {
    if (item.status !== 'completed' || !item.id) continue;
    const number = typeof item.inningsNumber === 'number' ? item.inningsNumber : -1;
    if (!latest || number >= latestNumber) {
      latest = item;
      latestNumber = number;
    }
  }
  return latest?.id ?? '';
}
