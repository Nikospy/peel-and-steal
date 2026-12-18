import { SHAKES_PER_BOX } from "../../shared/box-tells";

/**
 * How many times a seat shook the box, as filled dots: the table may see who
 * has been listening, never what they heard. A dot that fills pops once.
 */
export function ShakeDots({ count, className = "" }: { count: number; className?: string }) {
  const shown = Math.min(count, SHAKES_PER_BOX);
  const label = shown === 0 ? "Not shaken" : `Shook ${shown} ${shown === 1 ? "time" : "times"}`;
  return (
    <span className={`shake-dots ${className}`.trim()} role="img" aria-label={label} title={label}>
      {Array.from({ length: SHAKES_PER_BOX }, (_, i) => (
        <i key={i} className={i < shown ? "is-on" : undefined} aria-hidden="true" />
      ))}
    </span>
  );
}

/** What the table reads when a seat shakes (null: you did): it says which shake it was. */
export function shakeLine(name: string | null, nth: number): string {
  const who = name ?? "You";
  if (nth <= 1) return `${who} shook the box`;
  if (nth >= SHAKES_PER_BOX) return name ? `${name}'s last shake!` : "Your last shake!";
  return `${who} shook it again`;
}
