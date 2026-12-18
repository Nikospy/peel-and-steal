import { RARITY_VALUE, type GiftRarity, type ShakeSound } from "./protocol";

/**
 * How a sealed box gives itself away. A box's weight and the sounds it makes
 * when shaken depend on what is inside, with enough noise that one clue never
 * settles it:
 *
 * - Heavier boxes hold better gifts: commons are light, rares heavier, the
 *   secret chase heaviest. A cursed gift is heavy too, which is the trap.
 * - Each shake (up to SHAKES_PER_BOX, privately for each player) makes a plain
 *   sound or a rare tell. Plain sounds lean on what is inside: a rustle is
 *   usually a common, a clunk a rare, a thud something heavy (the chase or a
 *   curse). The tells split those two: a sparkle is usually the chase, a
 *   groan usually a curse.
 *
 * The server draws every weight and shake; the client only ever sees the draws,
 * never the gift.
 */

export const SHAKES_PER_BOX = 3;

/** The weights a box can show, for the scale on its tag. */
export const BOX_WEIGHT_MIN = 0.3;
export const BOX_WEIGHT_MAX = 3.9;

const WEIGHT_MODEL: Record<GiftRarity, { mean: number; spread: number }> = {
  cozy: { mean: 1.0, spread: 0.35 },
  rare: { mean: 1.8, spread: 0.35 },
  chase: { mean: 2.6, spread: 0.35 },
  cursed: { mean: 2.2, spread: 0.5 },
};

const SHAKE_MODEL: Record<GiftRarity, { sparkle: number; groan: number }> = {
  cozy: { sparkle: 0.03, groan: 0.07 },
  rare: { sparkle: 0.12, groan: 0.05 },
  chase: { sparkle: 0.5, groan: 0.03 },
  cursed: { sparkle: 0.03, groan: 0.5 },
};

/** How the plain shakes of each kind of gift split between the three sounds. */
const TEXTURE_MODEL: Record<GiftRarity, { rustle: number; clunk: number; thud: number }> = {
  cozy: { rustle: 0.65, clunk: 0.25, thud: 0.1 },
  rare: { rustle: 0.2, clunk: 0.6, thud: 0.2 },
  chase: { rustle: 0.1, clunk: 0.3, thud: 0.6 },
  cursed: { rustle: 0.1, clunk: 0.3, thud: 0.6 },
};

/** How often each kind of gift turns up in a game of eight boxes. */
const PRIOR: Record<GiftRarity, number> = { cozy: 0.36, rare: 0.28, chase: 0.17, cursed: 0.19 };

const RARITIES: readonly GiftRarity[] = ["cozy", "rare", "chase", "cursed"];

function normal(rng: () => number): number {
  const u = Math.max(rng(), 1e-9);
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** The box's weight in pounds, one decimal. */
export function drawBoxWeight(rarity: GiftRarity, rng: () => number): number {
  const { mean, spread } = WEIGHT_MODEL[rarity];
  const raw = mean + normal(rng) * spread;
  const clamped = Math.min(BOX_WEIGHT_MAX, Math.max(BOX_WEIGHT_MIN, raw));
  return Math.round(clamped * 10) / 10;
}

export function drawShake(rarity: GiftRarity, rng: () => number): ShakeSound {
  const { sparkle, groan } = SHAKE_MODEL[rarity];
  const roll = rng();
  if (roll < sparkle) return "sparkle";
  if (roll < sparkle + groan) return "groan";
  const { rustle, clunk } = TEXTURE_MODEL[rarity];
  const plain = rng();
  if (plain < rustle) return "rustle";
  if (plain < rustle + clunk) return "clunk";
  return "thud";
}

/** How likely one shake's sound is, for a given gift. */
function shakeLikelihood(rarity: GiftRarity, sound: ShakeSound): number {
  const { sparkle, groan } = SHAKE_MODEL[rarity];
  if (sound === "sparkle") return sparkle;
  if (sound === "groan") return groan;
  const plain = 1 - sparkle - groan;
  if (sound === "rattle") return plain;
  return plain * TEXTURE_MODEL[rarity][sound];
}

export function formatWeight(lb: number): string {
  return `${lb.toFixed(1)} lb`;
}

/** How likely each gift is, given what a player saw and heard. */
export function readBox(weight: number, shakes: readonly ShakeSound[]): Record<GiftRarity, number> {
  const odds = {} as Record<GiftRarity, number>;
  let total = 0;
  for (const rarity of RARITIES) {
    const { mean, spread } = WEIGHT_MODEL[rarity];
    let likelihood = (PRIOR[rarity] * Math.exp(-((weight - mean) ** 2) / (2 * spread * spread))) / spread;
    for (const sound of shakes) likelihood *= shakeLikelihood(rarity, sound);
    odds[rarity] = likelihood;
    total += likelihood;
  }
  for (const rarity of RARITIES) odds[rarity] = total > 0 ? odds[rarity] / total : PRIOR[rarity];
  return odds;
}

/** What a box is worth on average, given what a player saw and heard. */
export function expectedWorth(weight: number, shakes: readonly ShakeSound[]): number {
  const odds = readBox(weight, shakes);
  return RARITIES.reduce((sum, rarity) => sum + odds[rarity] * RARITY_VALUE[rarity], 0);
}

/**
 * One plain sentence about what a player has seen and heard so far, so a
 * shake always says something. It reads the same odds the bots bid on.
 */
export function readLine(weight: number, shakes: readonly ShakeSound[], shakesLeft: number): string {
  const odds = readBox(weight, shakes);
  const again = shakesLeft > 0 ? " Shake again?" : "";
  if (shakes.length === 0) {
    if (odds.cozy >= 0.8) return "A light box is nearly always a common. Shaking won't tell you much.";
    if (odds.chase + odds.cursed >= 0.6) return "Heavy: the chase, or a curse? Shake it and listen.";
    return "Shake it and listen: a rustle, a clunk or a thud.";
  }
  // Name what the hunch rests on: a tell if one was heard, otherwise weight and sound together.
  if (odds.cursed >= 0.6) {
    return shakes.includes("groan") ? "That groan… sounds like a curse." : "Heavy and dull. A curse is likely.";
  }
  if (odds.chase >= 0.6) {
    return shakes.includes("sparkle")
      ? "That sparkle! Could be the secret chase."
      : `Weight and sound add up: could be the secret chase.${again}`;
  }
  if (odds.cozy >= 0.7) return "Soft and light. Probably a common.";
  if (odds.rare >= 0.55) return "Hard and solid. Probably a rare, and probably not a curse.";
  if (odds.chase + odds.cursed >= 0.6) return `Heavy and dull: the chase, or a curse.${again}`;
  return `Hard to tell yet.${again}`;
}
