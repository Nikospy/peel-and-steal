/** Colour families for inked paper. A table reads best when its players differ. */
export const TONES = ["pine", "gold", "cobalt", "plum", "moss", "fox", "teal"] as const;

export type Tone = (typeof TONES)[number] | "vermilion" | "paper";

/** A stable, distinct colour for the nth other player at the table. */
export function pickTone(index: number): Tone {
  return TONES[((index % TONES.length) + TONES.length) % TONES.length];
}

export function toneClass(tone: Tone): string {
  return `tone-${tone}`;
}
