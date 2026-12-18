import { describe, expect, it } from "vitest";
import { drawDeckGifts, GIFT_CATALOG, toGiftClue } from "../../server/catalog";
import type { GiftItem, RoundReveal } from "../../shared/protocol";
import {
  clampBid,
  computeEndgameAwards,
  resolveBids,
  resolveCursePass,
  resolveSnatch,
  scoreOf,
  settleRound,
} from "../../server/scoring";

const COZY_GIFT = GIFT_CATALOG.find((g) => g.rarity === "cozy")!;
const RARE_GIFT = GIFT_CATALOG.find((g) => g.rarity === "rare")!;
const CHASE_GIFT = GIFT_CATALOG.find((g) => g.rarity === "chase")!;
const CURSED_GIFT = GIFT_CATALOG.find((g) => g.rarity === "cursed")!;

describe("catalog", () => {
  it("draws 8 unique gifts with at least 1 chase and 1 cursed for every deck", () => {
    for (const deck of ["mix", "cozy", "chaos", "treats"] as const) {
      const drawn = drawDeckGifts(deck, 8);
      expect(drawn).toHaveLength(8);
      const uniqueIds = new Set(drawn.map((g) => g.id));
      expect(uniqueIds.size).toBe(8);
      expect(drawn.some((g) => g.rarity === "chase")).toBe(true);
      expect(drawn.some((g) => g.rarity === "cursed")).toBe(true);
    }
  });

  it("toGiftClue strips spoiler fields (id, name, rarity, tagLine, deck)", () => {
    const clue = toGiftClue(CHASE_GIFT, 3, 2.4);
    expect(clue).toEqual({
      seriesColor: CHASE_GIFT.seriesColor,
      seriesLabel: "COZY SERIES",
      weight: "2.4 lb",
      weightLb: 2.4,
      rattle: CHASE_GIFT.rattle,
      clue: CHASE_GIFT.clue,
      boxNumber: 3,
    });
    expect("id" in clue).toBe(false);
    expect("name" in clue).toBe(false);
    expect("rarity" in clue).toBe(false);
    expect("tagLine" in clue).toBe(false);
    expect("deck" in clue).toBe(false);
  });
});

const players = (shelves: number[] = [0, 0, 0]) =>
  shelves.map((shelfCount, i) => ({ id: `p${i + 1}`, shelfCount, ribbons: 10 }));

function reveal(over: Partial<RoundReveal> & { gift: GiftItem }): RoundReveal {
  return {
    round: 1,
    bids: {},
    contenders: [],
    price: 0,
    originalOwnerId: null,
    ownerId: null,
    ownerReason: "won",
    snatchedBy: null,
    snatchCost: 0,
    cursePassedTo: null,
    points: {},
    ...over,
  };
}

describe("ribbon bidding", () => {
  it("accepts only whole bids from 0 to 5 that fit the ribbons in hand", () => {
    expect(clampBid(3, 10)).toBe(3);
    expect(clampBid(0, 0)).toBe(0);
    expect(clampBid(6, 10)).toBeNull();
    expect(clampBid(4, 3)).toBeNull();
    expect(clampBid(-1, 10)).toBeNull();
    expect(clampBid(2.5, 10)).toBeNull();
    expect(clampBid("2", 10)).toBeNull();
  });

  it("gives the box to the one top bid", () => {
    const out = resolveBids({ players: players(), bids: { p1: 2, p2: 4, p3: 1 }, rng: () => 0 });
    expect(out).toEqual({ contenders: ["p2"], topBid: 4, reason: "won" });
  });

  it("sends tied top bids to a tear race", () => {
    const out = resolveBids({ players: players(), bids: { p1: 3, p2: 3, p3: 1 }, rng: () => 0 });
    expect(out).toEqual({ contenders: ["p1", "p2"], topBid: 3, reason: "race" });
  });

  it("lets the raccoon run off with a box nobody bid on", () => {
    const out = resolveBids({ players: players([2, 0, 1]), bids: { p1: 0 }, rng: () => 0.99 });
    expect(out).toEqual({ contenders: [], topBid: 0, reason: "unclaimed" });
  });

  it("charges the owner the top bid and scores the gift's worth", () => {
    const out = resolveBids({ players: players(), bids: { p1: 3 }, rng: () => 0 });
    const r = settleRound({ round: 1, gift: CHASE_GIFT, players: players(), bids: { p1: 3 }, outcome: out, ownerId: "p1" });
    expect(r.price).toBe(3);
    expect(r.points).toEqual({ p1: 10 - 3, p2: 0, p3: 0 });
    expect(r.bids).toEqual({ p1: 3, p2: 0, p3: 0 });
  });

  it("an unclaimed box has no owner, costs nothing and moves no score", () => {
    const out = resolveBids({ players: players(), bids: {}, rng: () => 0 });
    const r = settleRound({ round: 1, gift: CURSED_GIFT, players: players(), bids: {}, outcome: out, ownerId: null });
    expect(r.price).toBe(0);
    expect(r.ownerId).toBeNull();
    expect(r.ownerReason).toBe("unclaimed");
    expect(r.points).toEqual({ p1: 0, p2: 0, p3: 0 });
  });

  it("a snatch pays the owner the price plus one", () => {
    const base = reveal({ gift: RARE_GIFT, price: 2, ownerId: "p1", originalOwnerId: "p1", points: { p1: 2, p2: 0 } });
    const { updatedReveal, cost } = resolveSnatch({ reveal: base, snatcherId: "p2" });
    expect(cost).toBe(3);
    expect(updatedReveal.ownerId).toBe("p2");
    expect(updatedReveal.snatchCost).toBe(3);
    // p1 lost the rare (5) but got 3 ribbons: 2 - 5 + 3 = 0. p2: 5 - 3 = 2.
    expect(updatedReveal.points).toEqual({ p1: 0, p2: 2 });
  });

  it("passing on a curse moves its -5 to the target", () => {
    const base = reveal({ gift: CURSED_GIFT, price: 1, ownerId: "p1", originalOwnerId: "p1", points: { p1: -6, p2: 0 } });
    const r = resolveCursePass({ reveal: base, targetId: "p2" });
    expect(r.ownerId).toBe("p2");
    expect(r.cursePassedTo).toBe("p2");
    expect(r.points).toEqual({ p1: -1, p2: -5 });
  });

  it("scores the shelf's worth plus ribbons in hand", () => {
    expect(scoreOf([COZY_GIFT, RARE_GIFT, CHASE_GIFT, CURSED_GIFT], 3)).toBe(3 + 5 + 10 - 5 + 3);
  });
});

describe("computeEndgameAwards", () => {
  it("finds the bargain, the spender, the bandit, the hot potato and the magnet", () => {
    const history: RoundReveal[] = [
      reveal({ round: 1, gift: CHASE_GIFT, price: 1, originalOwnerId: "p1", ownerId: "p1" }),
      reveal({ round: 2, gift: RARE_GIFT, price: 5, originalOwnerId: "p2", ownerId: "p3", snatchedBy: "p3", snatchCost: 6 }),
      reveal({ round: 3, gift: COZY_GIFT, price: 2, originalOwnerId: "p2", ownerId: "p2" }),
      reveal({ round: 4, gift: CURSED_GIFT, price: 0, originalOwnerId: "p1", ownerId: "p2", cursePassedTo: "p2", ownerReason: "dumped" }),
    ];
    const awards = computeEndgameAwards(
      [
        { id: "p1", shelf: [CHASE_GIFT] },
        { id: "p2", shelf: [COZY_GIFT, CURSED_GIFT] },
        { id: "p3", shelf: [RARE_GIFT] },
      ],
      history,
    );
    const byId = Object.fromEntries(awards.map((a) => [a.id, a]));
    expect(byId.bargain_hunter?.playerIds).toEqual(["p1"]);
    expect(byId.bargain_hunter?.subtitle).toContain("for 1 ribbon");
    expect(byId.big_spender?.playerIds).toEqual(["p2"]);
    expect(byId.big_spender?.subtitle).toBe("7 ribbons gone");
    expect(byId.smooth_bandit?.playerIds).toEqual(["p3"]);
    expect(byId.hot_potato?.playerIds).toEqual(["p1"]);
    expect(byId.cursed_magnet?.playerIds).toEqual(["p2"]);
  });

  it("leaves out awards nobody earned", () => {
    const awards = computeEndgameAwards(
      [{ id: "p1", shelf: [COZY_GIFT] }, { id: "p2", shelf: [] }],
      [reveal({ gift: COZY_GIFT, price: 1, originalOwnerId: "p1", ownerId: "p1" })],
    );
    expect(awards).toEqual([]);
  });
});
