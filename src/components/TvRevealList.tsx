import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { RoomSnapshot, RoundReveal } from "../../shared/protocol";
import { ArtImage } from "../art/AssetArt";
import { soundEngine } from "../audio/sound-engine";
import { pointsText, signed } from "../lib/haul";
import { showdownTimes } from "../lib/showdown";
import { PlayerAvatar } from "./PlayerAvatar";
import { ShakeDots } from "./ShakeDots";

/** How long a snatched gift takes to fly from one shelf to the other. */
const FLIGHT_MS = 950;

function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** Where an element sits inside a positioned ancestor, in layout pixels (zoom does not apply). */
function offsetWithin(el: HTMLElement, root: HTMLElement): { x: number; y: number } {
  let x = 0;
  let y = 0;
  let node: HTMLElement | null = el;
  while (node && node !== root) {
    x += node.offsetLeft;
    y += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return { x, y };
}

interface Flight {
  x: number;
  y: number;
  dx: number;
  dy: number;
  giftId: string;
  key: number;
}

/**
 * The bids on the living-room display. The rows hold still for the whole box;
 * the bids turn over from the lowest up, the top one last, and the gift sits
 * on its owner's row. When it is snatched or a curse is stamped on, the gift
 * flies across the table to its new row.
 */
export function TvRevealList({
  room,
  reveal,
  crowded,
  face,
}: {
  room: RoomSnapshot;
  reveal: RoundReveal;
  crowded: boolean;
  face: number;
}) {
  const round = room.round;
  const byId = useMemo(() => new Map(room.players.map((p) => [p.id, p])), [room.players]);

  // Fixed for the box: rows must not jump when a snatch changes the scores.
  const order = useMemo(
    () =>
      [...room.players]
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
        .map((p) => p.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [round],
  );
  const showdown = useMemo(
    () => showdownTimes(reveal.bids, order),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [round],
  );
  const startedAt = useMemo(
    () => performance.now(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [round],
  );

  const [holder, setHolder] = useState<string | null>(reveal.ownerId);
  const [landed, setLanded] = useState(false);
  const [flight, setFlight] = useState<Flight | null>(null);
  const [hitId, setHitId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const seen = useRef<{ round: number; mover: string | null }>({
    round,
    mover: reveal.snatchedBy ?? reveal.cursePassedTo ?? null,
  });

  // The flips you hear: a tick per bid, a pop for the top one.
  useEffect(() => {
    const times = [...new Set(Object.values(showdown.at))].sort((a, b) => a - b);
    const topAt = showdown.topIds.length > 0 ? showdown.endMs : -1;
    const timers = times.map((t) =>
      window.setTimeout(() => soundEngine.play(t === topAt ? "pop" : "tick"), t + 150),
    );
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [showdown]);

  const mover = reveal.snatchedBy ?? reveal.cursePassedTo ?? null;
  useEffect(() => {
    const prev = seen.current;
    seen.current = { round, mover };
    if (prev.round !== round) {
      setHolder(reveal.ownerId);
      setLanded(false);
      setFlight(null);
      setHitId(null);
      return;
    }
    if (prev.mover || !mover || !reveal.originalOwnerId || !reveal.ownerId) return;
    const from = reveal.originalOwnerId;
    const to = reveal.ownerId;
    // A snatch hurts the one robbed; a stamped curse hurts the one it lands on.
    const hurt = reveal.snatchedBy ? from : to;
    const timers: number[] = [];
    const land = () => {
      setFlight(null);
      setHolder(to);
      setLanded(true);
      setHitId(hurt);
      soundEngine.play("pop");
      timers.push(window.setTimeout(() => setHitId(null), 700));
    };
    const fly = () => {
      const root = listRef.current;
      const a = root?.querySelector<HTMLElement>(`[data-slot="${from}"]`);
      const b = root?.querySelector<HTMLElement>(`[data-slot="${to}"]`);
      if (!root || !a || !b || reducedMotion()) {
        land();
        return;
      }
      const p = offsetWithin(a, root);
      const q = offsetWithin(b, root);
      setHolder(null);
      setFlight({ x: p.x, y: p.y, dx: q.x - p.x, dy: q.y - p.y, giftId: reveal.gift.id, key: performance.now() });
      soundEngine.play("snatch");
      timers.push(window.setTimeout(land, FLIGHT_MS));
    };
    // Let the showdown finish first, so the gift is on its first shelf before it leaves.
    const wait = Math.max(0, startedAt + showdown.endMs + 500 - performance.now());
    timers.push(window.setTimeout(fly, wait));
    return () => timers.forEach((t) => window.clearTimeout(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round, mover]);

  return (
    <div className="paper-card tv-list" ref={listRef}>
      <h2 className="tv-heading">Bids on this box</h2>
      <ul className={`tv-rows${crowded ? " is-crowded" : order.length === 4 ? " is-four" : ""}`}>
        {order.map((id) => {
          const p = byId.get(id);
          if (!p) return null;
          const bid = reveal.bids[id] ?? 0;
          const points = reveal.points[id] ?? 0;
          const isTop = showdown.topIds.includes(id);
          return (
            <li
              key={id}
              className={`tv-row${isTop ? " is-top" : ""}${hitId === id ? " is-hit" : ""}`}
              style={{ "--at": `${showdown.at[id] ?? 0}ms` } as CSSProperties}
            >
              <PlayerAvatar id={p.avatar} name={p.name} size={order.length === 4 ? Math.min(face, 52) : face} />
              <span className="tv-row__name">
                <span className="tv-row__label">{p.name}</span>
                {reveal.shakes ? (
                  <ShakeDots count={reveal.shakes[id] ?? 0} className="shake-dots--tv shake-dots--still" />
                ) : null}
              </span>
              <span className="tv-row__slot" data-slot={id}>
                {holder === id ? (
                  <ArtImage
                    kind="gift"
                    id={reveal.gift.id}
                    alt=""
                    size={256}
                    className={landed ? "is-landed" : "is-first"}
                  />
                ) : null}
              </span>
              <span className="tv-row__detail">
                <span className="bid-flip">
                  <span className="bid-flip__back" aria-hidden="true">
                    ? ? ?
                  </span>
                  <span className="bid-flip__face">{bid > 0 ? `Bid ${bid}` : "Passed"}</span>
                </span>
              </span>
              <span className={`tv-row__points${points > 0 ? " is-plus" : ""}`}>{signed(points)}</span>
              <span className="tv-row__total">{pointsText(p.score)}</span>
            </li>
          );
        })}
      </ul>
      {flight ? (
        <span
          key={flight.key}
          className="tv-flight"
          style={{ left: flight.x, top: flight.y, "--dx": `${flight.dx}px`, "--dy": `${flight.dy}px` } as CSSProperties}
          aria-hidden="true"
        >
          <span className="tv-flight__arc">
            <ArtImage kind="gift" id={flight.giftId} alt="" size={256} />
          </span>
        </span>
      ) : null}
    </div>
  );
}
