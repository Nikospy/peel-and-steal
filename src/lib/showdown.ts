/**
 * The order bids turn over at the reveal, the way a poker table shows its
 * hands: passes first, then each bid from the lowest up, and after a beat of
 * silence the top bid. Equal bids turn over together.
 */

/** When the first bid turns over: after the box has opened and the gift is out. */
export const SHOWDOWN_START_MS = 1400;
const STEP_MS = 520;
/** The beat of silence added before the top bid, on top of one step. */
const TOP_PAUSE_MS = 440;

export interface Showdown {
  /** Milliseconds after the reveal when each player's bid turns over. */
  at: Record<string, number>;
  /** Players who made the top bid, if anyone bid at all. */
  topIds: string[];
  /** When the last bid has turned over. */
  endMs: number;
}

export function showdownTimes(bids: Record<string, number>, ids: readonly string[]): Showdown {
  const bidOf = (id: string) => bids[id] ?? 0;
  const top = ids.reduce((max, id) => Math.max(max, bidOf(id)), 0);
  const at: Record<string, number> = {};
  let t = SHOWDOWN_START_MS;

  const passes = ids.filter((id) => bidOf(id) === 0);
  if (passes.length > 0) {
    for (const id of passes) at[id] = t;
    t += STEP_MS;
  }

  const lower = [...new Set(ids.map(bidOf).filter((b) => b > 0 && b < top))].sort((a, b) => a - b);
  for (const bid of lower) {
    for (const id of ids) if (bidOf(id) === bid) at[id] = t;
    t += STEP_MS;
  }

  const topIds = top > 0 ? ids.filter((id) => bidOf(id) === top) : [];
  if (topIds.length > 0) {
    // t already sits one step past the last bid shown; the pause makes it longer.
    if (passes.length > 0 || lower.length > 0) t += TOP_PAUSE_MS;
    for (const id of topIds) at[id] = t;
  } else {
    t -= STEP_MS;
  }
  return { at, topIds, endMs: t };
}
