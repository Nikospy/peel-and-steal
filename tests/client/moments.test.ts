import { describe, expect, it } from "vitest";
import { GIFT_CATALOG } from "../../shared/catalog-data";
import type { GiftRarity, RoundReveal } from "../../shared/protocol";
import { nearMissFor } from "../../src/lib/moments";

const giftOf = (rarity: GiftRarity) => GIFT_CATALOG.find((g) => g.rarity === rarity)!;

function reveal(over: Partial<RoundReveal>): RoundReveal {
  return {
    round: 1,
    gift: giftOf("chase"),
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

describe("nearMissFor", () => {
  it("counts the ribbons you were short of a chase that would have paid", () => {
    const r = reveal({ bids: { a: 3, me: 2 }, price: 3, originalOwnerId: "a", ownerId: "a", contenders: ["a"] });
    expect(nearMissFor(r, "me", 10)).toEqual({ text: "2 more ribbons and the secret chase was yours (+6).", tone: "almost" });
  });

  it("says nothing when winning would not have paid or you could not afford it", () => {
    const common = reveal({ gift: giftOf("cozy"), bids: { a: 3, me: 2 }, price: 3, originalOwnerId: "a", ownerId: "a" });
    expect(nearMissFor(common, "me", 10)).toBeNull();
    const chase = reveal({ bids: { a: 3, me: 2 }, price: 3, originalOwnerId: "a", ownerId: "a" });
    expect(nearMissFor(chase, "me", 3)).toBeNull();
    const top = reveal({ bids: { a: 5, me: 4 }, price: 5, originalOwnerId: "a", ownerId: "a" });
    expect(nearMissFor(top, "me", 10)).toBeNull();
  });

  it("names a lost tear race and a curse you bid on and missed", () => {
    const race = reveal({ bids: { a: 3, me: 3 }, price: 3, originalOwnerId: "a", ownerId: "a", ownerReason: "race", contenders: ["a", "me"] });
    expect(nearMissFor(race, "me", 10)?.text).toMatch(/tear race/);
    const curse = reveal({ gift: giftOf("cursed"), bids: { a: 3, me: 2 }, price: 3, originalOwnerId: "a", ownerId: "a" });
    expect(nearMissFor(curse, "me", 10)).toEqual({ text: "Phew! You bid 2 on the curse. Someone bid 3.", tone: "phew" });
  });

  it("points out a good gift nobody bid on, and stays quiet for the owner", () => {
    const free = reveal({ gift: giftOf("rare"), ownerReason: "unclaimed" });
    expect(nearMissFor(free, "me", 4)?.text).toMatch(/^Nobody bid\. 1 ribbon would have won/);
    const mine = reveal({ bids: { me: 3 }, price: 3, originalOwnerId: "me", ownerId: "me" });
    expect(nearMissFor(mine, "me", 7)).toBeNull();
  });
});

describe("your night", () => {
  const players = [
    { id: "me", name: "Ala", ribbons: 2, score: 15, shelf: [{ ...giftOf("chase") }] },
    { id: "b", name: "Bo", ribbons: 8, score: 8, shelf: [] },
  ];
  const chaseRound = reveal({ round: 3, bids: { me: 5, b: 3 }, price: 5, originalOwnerId: "me", ownerId: "me" });
  const curseRound = reveal({ round: 5, gift: giftOf("cursed"), bids: { me: 0, b: 2 }, price: 2, originalOwnerId: "b", ownerId: "me", cursePassedTo: "me" });

  it("names the collector by the best thing they did", async () => {
    const { collectorCard } = await import("../../src/lib/moments");
    expect(collectorCard({ players, history: [chaseRound] }, "me").title).toBe("The Chase Hunter");
    expect(collectorCard({ players, history: [curseRound] }, "b").title).toBe("The Hot Potato");
    const quiet = { players: [{ ...players[1]!, id: "q", ribbons: 10, score: 10 }], history: [{ ...curseRound, ownerId: "b", cursePassedTo: null }] };
    expect(collectorCard(quiet, "q").title).toBe("The Curse Whisperer");
  });

  it("picks the round the table will retell and your closest call", async () => {
    const { momentCard, closestCallCard } = await import("../../src/lib/moments");
    const moment = momentCard({ players, history: [curseRound, chaseRound] }, "b");
    expect(moment?.title).toBe("Box 3: the chase");
    expect(moment?.body).toBe(`Ala pulled the secret chase, the ${giftOf("chase").name}, for 5 ribbons.`);
    const close = reveal({ round: 2, bids: { b: 2, me: 1 }, price: 2, originalOwnerId: "b", ownerId: "b" });
    expect(closestCallCard({ players, history: [close] }, "me", 10)?.title).toBe("So close");
    expect(closestCallCard({ players, history: [chaseRound] }, "me", 10)?.title).toBe("+5 on one box");
  });
});

describe("your night, told once", () => {
  it("calls a snatched chase a robbery and never retells the collector's story as the moment", async () => {
    const { collectorCard, momentCard } = await import("../../src/lib/moments");
    const players = [
      { id: "me", name: "Ala", ribbons: 5, score: 5, shelf: [] },
      { id: "b", name: "Bo", ribbons: 4, score: 14, shelf: [{ ...giftOf("chase") }] },
    ];
    const heist = reveal({ round: 1, bids: { me: 5 }, price: 5, originalOwnerId: "me", ownerId: "b", snatchedBy: "b", snatchCost: 6 });
    const card = collectorCard({ players, history: [heist] }, "me");
    expect(card.title).toBe("Robbed!");
    expect(momentCard({ players, history: [heist] }, "me", card.giftId)).toBeNull();
  });
});
