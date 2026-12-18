import type { CSSProperties } from "react";
import { ArtImage } from "../art/AssetArt";

/*
 * A cord sags along the top edge between five hooks; paper ornaments hang
 * from it on threads. The cord is drawn in a 1000 x 60 box stretched to the
 * screen, so every ornament knows how far the cord sags at its spot.
 */
const HOOKS = [0, 180, 360, 640, 820, 1000];
const HOOK_Y = 6;
const SAG = 20; // depth at the middle of each span, in box units

function cordPath(): string {
  let d = `M ${HOOKS[0]} ${HOOK_Y}`;
  for (let i = 1; i < HOOKS.length; i++) {
    const mid = (HOOKS[i - 1] + HOOKS[i]) / 2;
    d += ` Q ${mid} ${HOOK_Y + 2 * SAG} ${HOOKS[i]} ${HOOK_Y}`;
  }
  return d;
}

/** Where the cord hangs at x, in box units (a quadratic sag between hooks). */
function cordY(x: number): number {
  const i = HOOKS.findIndex((h) => h > x);
  const a = HOOKS[i - 1];
  const b = HOOKS[i];
  const t = (x - a) / (b - a);
  return HOOK_Y + 2 * t * (1 - t) * 2 * SAG;
}

const ORNAMENTS = [
  { id: "orn-snowflake", x: 90, thread: 0.7, tilt: -6, inner: false },
  { id: "orn-bell", x: 270, thread: 1.25, tilt: 4, inner: true },
  { id: "orn-star", x: 730, thread: 0.55, tilt: -8, inner: true },
  { id: "orn-bell", x: 910, thread: 1, tilt: 7, inner: false },
] as const;

/**
 * A paper garland across the top of every screen. It sits behind the content
 * and never takes a click.
 */
export function Garland() {
  return (
    <div className="garland" aria-hidden="true">
      <svg className="garland__cord" viewBox="0 0 1000 60" preserveAspectRatio="none">
        <path d={cordPath()} />
      </svg>
      {ORNAMENTS.map((o, i) => (
        <div
          key={i}
          className={`garland__drop garland__drop--${o.id}${o.inner ? " garland__drop--inner" : ""}`}
          style={
            {
              left: `${o.x / 10}%`,
              top: `calc(var(--garland-h) * ${(cordY(o.x) / 60).toFixed(3)})`,
              "--thread": o.thread,
              rotate: `${o.tilt}deg`,
            } as CSSProperties
          }
        >
          <i className="garland__thread" />
          <ArtImage kind="scene" id={o.id} alt="" className="garland__ornament" />
        </div>
      ))}
    </div>
  );
}
