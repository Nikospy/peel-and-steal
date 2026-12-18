import {
  BOT_PERSONAS,
  GIFT_BY_ID,
  GIFT_CATALOG,
  type BotPersona,
} from "../shared/catalog-data";
import { formatWeight } from "../shared/box-tells";
import {
  TOTAL_ROUNDS,
  type DeckId,
  type GiftClue,
  type GiftItem,
} from "../shared/protocol";

export { BOT_PERSONAS, GIFT_BY_ID, GIFT_CATALOG, type BotPersona };

function shuffleInPlace<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = items[i]!;
    items[i] = items[j]!;
    items[j] = tmp;
  }
  return items;
}

export function drawDeckGifts(
  deck: DeckId,
  count: number = TOTAL_ROUNDS,
  rng: () => number = Math.random,
): GiftItem[] {
  const targetCount = Math.max(0, Math.min(count, GIFT_CATALOG.length));
  if (targetCount === 0) return [];

  const primaryPool =
    deck === "mix"
      ? [...GIFT_CATALOG]
      : GIFT_CATALOG.filter((gift) => gift.deck === deck);

  const selected: GiftItem[] = [];
  const selectedIds = new Set<string>();

  const pickOne = (pool: GiftItem[]): GiftItem | null => {
    const available = pool.filter((g) => !selectedIds.has(g.id));
    if (available.length === 0) return null;
    const idx = Math.floor(rng() * available.length);
    const chosen = available[idx]!;
    selected.push(chosen);
    selectedIds.add(chosen.id);
    return chosen;
  };

  // Guarantee at least 1 chase and 1 cursed when drawing >= 2 cards
  if (targetCount >= 2) {
    const chasePool = primaryPool.filter((g) => g.rarity === "chase");
    if (!pickOne(chasePool)) {
      pickOne(GIFT_CATALOG.filter((g) => g.rarity === "chase"));
    }

    const cursedPool = primaryPool.filter((g) => g.rarity === "cursed");
    if (!pickOne(cursedPool)) {
      pickOne(GIFT_CATALOG.filter((g) => g.rarity === "cursed"));
    }
  }

  // Fill remaining from primary pool, then supplement from full catalog if needed
  const remainingPrimary = shuffleInPlace(
    primaryPool.filter((g) => !selectedIds.has(g.id)),
    rng,
  );
  for (const gift of remainingPrimary) {
    if (selected.length >= targetCount) break;
    selected.push(gift);
    selectedIds.add(gift.id);
  }

  if (selected.length < targetCount) {
    const fallbackPool = shuffleInPlace(
      GIFT_CATALOG.filter((g) => !selectedIds.has(g.id)),
      rng,
    );
    for (const gift of fallbackPool) {
      if (selected.length >= targetCount) break;
      selected.push(gift);
      selectedIds.add(gift.id);
    }
  }

  return shuffleInPlace(selected, rng);
}

/** The series a sealed box shows: only its line, never its number (a number would give the chase away). */
const SEALED_SERIES: Record<GiftItem["deck"], string> = {
  cozy: "COZY SERIES",
  chaos: "TECH SERIES",
  treats: "TREAT SERIES",
};

/** What the table may know about a sealed box: its tag and its drawn weight, never the gift. */
export function toGiftClue(gift: GiftItem, boxNumber: number, weightLb: number): GiftClue {
  return {
    seriesColor: gift.seriesColor,
    seriesLabel: SEALED_SERIES[gift.deck],
    weight: formatWeight(weightLb),
    weightLb,
    rattle: gift.rattle,
    clue: gift.clue,
    boxNumber,
  };
}
