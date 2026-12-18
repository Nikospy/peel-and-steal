import {
  MAX_BID,
  RARITY_VALUE,
  type AwardEntry,
  type GiftItem,
  type OwnerReason,
  type RoundReveal,
} from "../shared/protocol";

/**
 * Ribbon bidding. Every round a sealed box comes up with clues; each seat
 * secretly bids 0–5 ribbons. The top bid takes the box and pays; tied top bids
 * race to tear it open; when nobody bids, the raccoon runs off with the box
 * and nobody gets it. The score is the shelf's value plus the ribbons still in hand.
 */

export interface BidPlayer {
  id: string;
  shelfCount: number;
  ribbons: number;
}

export interface BidOutcome {
  contenders: string[];
  topBid: number;
  reason: OwnerReason;
}

/** A bid the server accepts: a whole number from 0 to the cap and the ribbons in hand. */
export function clampBid(amount: unknown, ribbons: number): number | null {
  if (typeof amount !== "number" || !Number.isInteger(amount)) return null;
  if (amount < 0 || amount > MAX_BID || amount > ribbons) return null;
  return amount;
}

export function shelfValue(shelf: readonly GiftItem[]): number {
  return shelf.reduce((sum, gift) => sum + RARITY_VALUE[gift.rarity], 0);
}

export function scoreOf(shelf: readonly GiftItem[], ribbons: number): number {
  return shelfValue(shelf) + ribbons;
}

/** The snatcher pays the owner what the owner paid, plus one. */
export function snatchCostOf(reveal: RoundReveal): number {
  return reveal.price + 1;
}

/** Who may tear the box when the bidding closes. */
export function resolveBids(params: {
  players: BidPlayer[];
  bids: Record<string, number>;
  rng: () => number;
}): BidOutcome {
  const { players, bids, rng } = params;
  let topBid = 0;
  for (const p of players) topBid = Math.max(topBid, bids[p.id] ?? 0);

  if (topBid > 0) {
    const contenders = players.filter((p) => (bids[p.id] ?? 0) === topBid).map((p) => p.id);
    return { contenders, topBid, reason: contenders.length > 1 ? "race" : "won" };
  }

  // Nobody bid: the raccoon runs off with it. A careful player is never
  // handed a gift (or a curse) they turned down.
  void rng;
  return { contenders: [], topBid: 0, reason: "unclaimed" };
}

/** The settled round: who owns the box, what they paid, how every score moved. */
export function settleRound(params: {
  round: number;
  gift: GiftItem;
  players: BidPlayer[];
  bids: Record<string, number>;
  outcome: BidOutcome;
  ownerId: string | null;
}): RoundReveal {
  const { round, gift, players, bids, outcome, ownerId } = params;
  const points: Record<string, number> = {};
  const allBids: Record<string, number> = {};
  for (const p of players) {
    points[p.id] = 0;
    allBids[p.id] = bids[p.id] ?? 0;
  }
  const price = ownerId === null || outcome.reason === "dumped" ? 0 : outcome.topBid;
  if (ownerId !== null) points[ownerId] = RARITY_VALUE[gift.rarity] - price;

  return {
    round,
    gift,
    bids: allBids,
    contenders: [...outcome.contenders],
    price,
    originalOwnerId: ownerId,
    ownerId,
    ownerReason: outcome.reason,
    snatchedBy: null,
    snatchCost: 0,
    cursePassedTo: null,
    points,
  };
}

export function resolveSnatch(params: {
  reveal: RoundReveal;
  snatcherId: string;
}): { updatedReveal: RoundReveal; cost: number } {
  const { reveal, snatcherId } = params;
  const cost = snatchCostOf(reveal);
  const value = RARITY_VALUE[reveal.gift.rarity];
  const points = { ...reveal.points };
  if (reveal.ownerId) points[reveal.ownerId] = (points[reveal.ownerId] ?? 0) - value + cost;
  points[snatcherId] = (points[snatcherId] ?? 0) + value - cost;
  return {
    updatedReveal: { ...reveal, ownerId: snatcherId, snatchedBy: snatcherId, snatchCost: cost, points },
    cost,
  };
}

export function resolveCursePass(params: {
  reveal: RoundReveal;
  targetId: string;
}): RoundReveal {
  const { reveal, targetId } = params;
  const value = RARITY_VALUE[reveal.gift.rarity];
  const points = { ...reveal.points };
  if (reveal.ownerId) points[reveal.ownerId] = (points[reveal.ownerId] ?? 0) - value;
  points[targetId] = (points[targetId] ?? 0) + value;
  return { ...reveal, ownerId: targetId, cursePassedTo: targetId, points };
}

export interface AwardPlayerInput {
  id: string;
  shelf: GiftItem[];
}

function winnersOf(scores: Map<string, number>, min: number): { best: number; ids: string[] } {
  let best = -Infinity;
  for (const v of scores.values()) best = Math.max(best, v);
  if (best < min) return { best, ids: [] };
  return { best, ids: [...scores.entries()].filter(([, v]) => v === best).map(([id]) => id) };
}

export function computeEndgameAwards(
  players: AwardPlayerInput[],
  history: RoundReveal[],
): AwardEntry[] {
  const awards: AwardEntry[] = [];
  const ids = new Set(players.map((p) => p.id));

  // Bargain Hunter: the best deal on one box (worth minus price), at least 3.
  const deals = new Map<string, number>();
  const dealGift = new Map<string, RoundReveal>();
  for (const r of history) {
    const owner = r.originalOwnerId;
    if (!owner || !ids.has(owner) || r.gift.rarity === "cursed") continue;
    const deal = RARITY_VALUE[r.gift.rarity] - r.price;
    if (deal > (deals.get(owner) ?? -Infinity)) {
      deals.set(owner, deal);
      dealGift.set(owner, r);
    }
  }
  const bargain = winnersOf(deals, 3);
  if (bargain.ids.length > 0) {
    const r = dealGift.get(bargain.ids[0]!)!;
    awards.push({
      id: "bargain_hunter",
      title: "Bargain Hunter",
      subtitle:
        r.price === 0
          ? `${r.gift.name} for free`
          : `${r.gift.name} for ${r.price} ${r.price === 1 ? "ribbon" : "ribbons"}`,
      playerIds: bargain.ids,
    });
  }

  // Big Spender: the most ribbons spent on bids and snatches, at least 6.
  const spent = new Map<string, number>();
  for (const r of history) {
    if (r.originalOwnerId && ids.has(r.originalOwnerId)) {
      spent.set(r.originalOwnerId, (spent.get(r.originalOwnerId) ?? 0) + r.price);
    }
    if (r.snatchedBy && ids.has(r.snatchedBy)) {
      spent.set(r.snatchedBy, (spent.get(r.snatchedBy) ?? 0) + r.snatchCost);
    }
  }
  const spender = winnersOf(spent, 6);
  if (spender.ids.length > 0) {
    awards.push({
      id: "big_spender",
      title: "Big Spender",
      subtitle: `${spender.best} ribbons gone`,
      playerIds: spender.ids,
    });
  }

  // Smooth Bandit: the most valuable snatch.
  const heists = new Map<string, number>();
  const heistGift = new Map<string, string>();
  for (const r of history) {
    if (!r.snatchedBy || !ids.has(r.snatchedBy)) continue;
    const value = RARITY_VALUE[r.gift.rarity];
    if (value > (heists.get(r.snatchedBy) ?? -Infinity)) {
      heists.set(r.snatchedBy, value);
      heistGift.set(r.snatchedBy, r.gift.name);
    }
  }
  const bandit = winnersOf(heists, -Infinity);
  if (bandit.ids.length > 0) {
    awards.push({
      id: "smooth_bandit",
      title: "Smooth Bandit",
      subtitle: `Lifted the ${heistGift.get(bandit.ids[0]!)}`,
      playerIds: bandit.ids,
    });
  }

  // Hot Potato: stamped a cursed gift onto someone else.
  const passers: string[] = [];
  let passedName = "";
  for (const r of history) {
    if (r.cursePassedTo && r.originalOwnerId && ids.has(r.originalOwnerId)) {
      if (!passers.includes(r.originalOwnerId)) passers.push(r.originalOwnerId);
      passedName = r.gift.name;
    }
  }
  if (passers.length > 0) {
    awards.push({
      id: "hot_potato",
      title: "Hot Potato",
      subtitle: passers.length === 1 ? `Got rid of the ${passedName}` : "Got rid of a curse",
      playerIds: passers,
    });
  }

  // Cursed Magnet: still holds a cursed gift at the end.
  const cursedHolders = players.filter((p) => p.shelf.some((g) => g.rarity === "cursed")).map((p) => p.id);
  if (cursedHolders.length > 0) {
    awards.push({
      id: "cursed_magnet",
      title: "Cursed Magnet",
      subtitle: "Went home with the curse",
      playerIds: cursedHolders,
    });
  }

  return awards;
}
