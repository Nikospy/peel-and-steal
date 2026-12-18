import {
  MAX_BID,
  RARITY_LABEL,
  RARITY_VALUE,
  type RoundReveal,
} from "../../shared/protocol";

/**
 * The small human moments a round leaves behind, read from the settled reveal.
 * Pure functions, so the screens and the tests share them.
 */

export interface NearMiss {
  text: string;
  /** "almost": you nearly had a good gift. "phew": you nearly had the curse. */
  tone: "almost" | "phew";
}

function ribbonWord(n: number): string {
  return n === 1 ? "ribbon" : "ribbons";
}

/**
 * How close this player came: one or two ribbons short of a gift that would
 * have paid, a lost tear race, or a curse they bid on and missed.
 * `ribbonsHeld` is what the player holds at the reveal (they paid nothing this round).
 */
export function nearMissFor(reveal: RoundReveal, youId: string, ribbonsHeld: number): NearMiss | null {
  const firstOwner = reveal.originalOwnerId;
  if (firstOwner === youId) return null;
  const bid = reveal.bids[youId] ?? 0;
  const value = RARITY_VALUE[reveal.gift.rarity];
  const name = reveal.gift.name;

  if (reveal.gift.rarity === "cursed") {
    if (firstOwner !== null && bid > 0) {
      return { text: `Phew! You bid ${bid} on the curse. Someone bid ${reveal.price}.`, tone: "phew" };
    }
    return null;
  }

  if (firstOwner === null) {
    return ribbonsHeld >= 1
      ? { text: `Nobody bid. 1 ribbon would have won the ${name}.`, tone: "almost" }
      : null;
  }

  if (reveal.ownerReason === "race" && reveal.contenders.includes(youId)) {
    return { text: `You tied at ${reveal.price} and lost the tear race by a hair.`, tone: "almost" };
  }

  const toWin = reveal.price + 1;
  const short = toWin - bid;
  const gain = value - toWin;
  if (gain > 0 && short >= 1 && short <= 2 && toWin <= MAX_BID && ribbonsHeld >= toWin) {
    const label = RARITY_LABEL[reveal.gift.rarity].toLowerCase();
    return {
      text: `${short} more ${ribbonWord(short)} and the ${label} was yours (+${gain}).`,
      tone: "almost",
    };
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Your night: the end-of-game story cards.                                    */
/* -------------------------------------------------------------------------- */

export interface StoryCard {
  kicker: string;
  title: string;
  body: string;
  tone: "gold" | "plum" | "pine" | "vermilion" | "cobalt" | "paper";
  /** A gift to show on the card, if the story has one. */
  giftId?: string;
}

interface NightPlayer {
  id: string;
  name: string;
  ribbons: number;
  score: number;
  shelf: { id: string; name: string; rarity: string }[];
}

interface Night {
  players: NightPlayer[];
  history: RoundReveal[];
}

function nameOf(night: Night, id: string | null | undefined, youId: string): string {
  if (!id) return "Someone";
  if (id === youId) return "you";
  return night.players.find((p) => p.id === id)?.name ?? "Someone";
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Which kind of collector this player was tonight. */
export function collectorCard(night: Night, youId: string): StoryCard {
  const me = night.players.find((p) => p.id === youId);
  const rounds = night.history;
  const snatches = rounds.filter((r) => r.snatchedBy === youId);
  const chasePull = rounds.find((r) => r.originalOwnerId === youId && r.gift.rarity === "chase" && !r.snatchedBy);
  const chaseLost = rounds.find((r) => r.originalOwnerId === youId && r.gift.rarity === "chase" && r.snatchedBy && r.snatchedBy !== youId);
  const passed = rounds.find((r) => r.cursePassedTo && r.originalOwnerId === youId);
  const curses = rounds.filter((r) => r.gift.rarity === "cursed");
  const touchedCurse = curses.some((r) => (r.bids[youId] ?? 0) > 0 || r.originalOwnerId === youId || r.ownerId === youId);
  const heldCurse = me?.shelf.find((g) => g.rarity === "cursed");
  let spent = 0;
  for (const r of rounds) {
    if (r.originalOwnerId === youId) spent += r.price;
    if (r.snatchedBy === youId) spent += r.snatchCost;
  }
  const kept = me?.ribbons ?? 0;
  const kicker = "Tonight you were";

  const chaseSnatch = snatches.find((r) => r.gift.rarity === "chase") ?? snatches[0];
  if (chaseSnatch && chaseSnatch.gift.rarity === "chase") {
    return {
      kicker,
      title: "The Bandit",
      body: `You lifted the ${chaseSnatch.gift.name} right off ${nameOf(night, chaseSnatch.originalOwnerId, youId)}'s shelf.`,
      tone: "vermilion",
      giftId: chaseSnatch.gift.id,
    };
  }
  if (chaseLost) {
    return {
      kicker,
      title: "Robbed!",
      body: `You pulled the secret chase, the ${chaseLost.gift.name}. Then ${nameOf(night, chaseLost.snatchedBy, youId)} snatched it.`,
      tone: "vermilion",
      giftId: chaseLost.gift.id,
    };
  }
  if (chasePull) {
    return {
      kicker,
      title: "The Chase Hunter",
      body: `You pulled the secret chase: the ${chasePull.gift.name}, for ${chasePull.price} ${ribbonWord(chasePull.price)}.`,
      tone: "gold",
      giftId: chasePull.gift.id,
    };
  }
  if (passed) {
    return {
      kicker,
      title: "The Hot Potato",
      body: `Stuck with the ${passed.gift.name}? Not for long. You stamped it onto ${nameOf(night, passed.cursePassedTo, youId)}.`,
      tone: "plum",
      giftId: passed.gift.id,
    };
  }
  if (chaseSnatch) {
    return {
      kicker,
      title: "The Bandit",
      body: `You lifted the ${chaseSnatch.gift.name} right off ${nameOf(night, chaseSnatch.originalOwnerId, youId)}'s shelf.`,
      tone: "vermilion",
      giftId: chaseSnatch.gift.id,
    };
  }
  if (curses.length > 0 && !touchedCurse && !heldCurse) {
    return {
      kicker,
      title: "The Curse Whisperer",
      body:
        curses.length === 1
          ? "A curse went round the table. You heard it coming and never touched it."
          : `${curses.length} curses went round the table. You never touched one.`,
      tone: "plum",
    };
  }
  if (heldCurse) {
    return {
      kicker,
      title: "The Cursed Magnet",
      body: `You took the ${heldCurse.name} home. Display it proudly.`,
      tone: "plum",
      giftId: heldCurse.id,
    };
  }
  if (kept >= 7) {
    return {
      kicker,
      title: "The Penny Pincher",
      body: `You kept ${kept} ribbons in your pocket. Every one of them is a point.`,
      tone: "pine",
    };
  }
  if (spent >= 8) {
    return {
      kicker,
      title: "The Big Spender",
      body: `${spent} ribbons out the door. The shelf looks great, though.`,
      tone: "cobalt",
    };
  }
  const boxes = me?.shelf.length ?? 0;
  return {
    kicker,
    title: "The Collector",
    body: `${boxes} ${boxes === 1 ? "box" : "boxes"} on your shelf, ${me?.score ?? 0} points to show for it.`,
    tone: "paper",
  };
}

/** The one round the table will retell. */
export function momentCard(night: Night, youId: string, skipGiftId?: string): StoryCard | null {
  let best: { score: number; card: StoryCard } | null = null;
  const consider = (score: number, card: StoryCard) => {
    // A story the collector card already tells is not told twice.
    if (skipGiftId && card.giftId === skipGiftId) return;
    if (!best || score >= best.score) best = { score, card };
  };
  const kicker = "Moment of the night";
  for (const r of night.history) {
    const value = RARITY_VALUE[r.gift.rarity];
    const owner = capital(nameOf(night, r.originalOwnerId, youId));
    if (r.snatchedBy) {
      consider(10 + value, {
        kicker,
        title: `Box ${r.round}: a heist`,
        body: `${capital(nameOf(night, r.snatchedBy, youId))} snatched the ${r.gift.name} from ${nameOf(night, r.originalOwnerId, youId)}.`,
        tone: "vermilion",
        giftId: r.gift.id,
      });
    } else if (r.gift.rarity === "chase" && r.originalOwnerId) {
      consider(8 + (value - r.price), {
        kicker,
        title: `Box ${r.round}: the chase`,
        body: `${owner} pulled the secret chase, the ${r.gift.name}, for ${r.price} ${ribbonWord(r.price)}.`,
        tone: "gold",
        giftId: r.gift.id,
      });
    } else if (r.gift.rarity === "chase") {
      consider(9, {
        kicker,
        title: `Box ${r.round}: the one that got away`,
        body: `Nobody bid on the secret chase. The raccoon ran off with the ${r.gift.name}.`,
        tone: "gold",
        giftId: r.gift.id,
      });
    } else if (r.cursePassedTo) {
      consider(7, {
        kicker,
        title: `Box ${r.round}: hot potato`,
        body: `${owner} stamped the ${r.gift.name} onto ${nameOf(night, r.cursePassedTo, youId)}.`,
        tone: "plum",
        giftId: r.gift.id,
      });
    } else if (r.gift.rarity === "cursed" && r.originalOwnerId && r.price > 0) {
      consider(5 + r.price, {
        kicker,
        title: `Box ${r.round}: oops`,
        body: `${owner} paid ${r.price} ${ribbonWord(r.price)} for the ${r.gift.name}. It was cursed.`,
        tone: "plum",
        giftId: r.gift.id,
      });
    } else if (r.ownerReason === "race") {
      consider(4, {
        kicker,
        title: `Box ${r.round}: the tear race`,
        body: `${owner} tore the ${r.gift.name} open first.`,
        tone: "pine",
        giftId: r.gift.id,
      });
    }
  }
  return best ? (best as { card: StoryCard }).card : null;
}

/** Your closest call, or failing that your best pull. */
export function closestCallCard(night: Night, youId: string, startingRibbons: number): StoryCard | null {
  // Replay your ribbons, so each round is judged by what you held then.
  let held = startingRibbons;
  let almost: { gain: number; miss: NearMiss; giftId: string } | null = null;
  let phew: { miss: NearMiss; giftId: string } | null = null;
  let bestPull: { deal: number; r: RoundReveal } | null = null;
  for (const r of night.history) {
    const miss = nearMissFor(r, youId, held);
    if (miss?.tone === "almost") {
      const gain = RARITY_VALUE[r.gift.rarity] - (r.price + 1);
      if (!almost || gain > almost.gain) almost = { gain, miss, giftId: r.gift.id };
    } else if (miss?.tone === "phew" && !phew) {
      phew = { miss, giftId: r.gift.id };
    }
    if (r.originalOwnerId === youId && r.gift.rarity !== "cursed" && !r.snatchedBy) {
      const deal = RARITY_VALUE[r.gift.rarity] - r.price;
      if (!bestPull || deal > bestPull.deal) bestPull = { deal, r };
    }
    if (r.originalOwnerId === youId) held -= r.price;
    if (r.snatchedBy === youId) held -= r.snatchCost;
    if (r.snatchedBy && r.originalOwnerId === youId) held += r.snatchCost;
  }
  if (almost) {
    return { kicker: "Your closest call", title: "So close", body: almost.miss.text, tone: "gold", giftId: almost.giftId };
  }
  if (phew) {
    return { kicker: "Your closest call", title: "Phew", body: phew.miss.text, tone: "paper", giftId: phew.giftId };
  }
  if (bestPull && bestPull.deal > 0) {
    const { r } = bestPull;
    return {
      kicker: "Your best pull",
      title: `+${bestPull.deal} on one box`,
      body: `The ${r.gift.name}, worth ${RARITY_VALUE[r.gift.rarity]}, for ${r.price} ${ribbonWord(r.price)}.`,
      tone: "pine",
      giftId: r.gift.id,
    };
  }
  return null;
}
