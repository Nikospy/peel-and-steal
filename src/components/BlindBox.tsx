import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { RARITY_LABEL } from "../../shared/protocol";
import { BOX_WEIGHT_MAX, BOX_WEIGHT_MIN } from "../../shared/box-tells";
import type { AvatarId, GiftClue, GiftItem, SeriesColor } from "../../shared/protocol";
import { ArtImage, artBounds } from "../art/AssetArt";
import { soundEngine } from "../audio/sound-engine";
import { Icon } from "./Icon";

/** The closed box of each series; the open one shares the name. */
const SERIES_BOX: Record<SeriesColor, string> = {
  vermilion: "box-vermilion-closed",
  pine: "box-pine-closed",
  cobalt: "box-cobalt-closed",
  plum: "box-plum-closed",
};

/** "COZY SERIES · 01" arrives in capitals; the tag is written by hand. */
/** Where a weight sits on the tag's light-to-heavy scale, 0 to 1. */
function weightShare(lb: number | undefined): number {
  if (typeof lb !== "number") return 0.5;
  return Math.min(1, Math.max(0, (lb - BOX_WEIGHT_MIN) / (BOX_WEIGHT_MAX - BOX_WEIGHT_MIN)));
}

function seriesName(label?: string): string {
  if (!label) return "Mystery series";
  const [name, number] = label.toLowerCase().split(" · ");
  const titled = name.charAt(0).toUpperCase() + name.slice(1);
  return number ? `${titled} · ${number}` : titled;
}


/*
 * Where things stand inside the printed boxes, as fractions of their square
 * image. The rim line is read off the renders; every colourway shares it.
 */
const OPEN_GIFT = { x: 0.345, y: 0.565, width: 0.5, maxHeight: 0.5 };
const HERO_FIGURE = { x: 0.434, y: 0.505, width: 0.46 };

/* Share of the band's width the finger drags before it tears off. */
const PEEL_TRAVEL = 0.56;
/* The seal gives easily up to here; the last stretch holds on and needs
   PEEL_HOLD times the pull per step before it lets go all at once. */
const PEEL_GIVE = 0.8;
const PEEL_HOLD = 2;

/* Sparks that leave the opened box: drift and rise in hundredths of the box's
   width, delay in ms, size in px. */
const SPARKS: ReadonlyArray<readonly [number, number, number, number]> = [
  [-30, 44, 0, 10],
  [-17, 62, 60, 7],
  [-4, 52, 140, 12],
  [8, 68, 30, 8],
  [20, 48, 110, 11],
  [31, 58, 190, 7],
  [-24, 36, 240, 8],
  [14, 38, 280, 9],
];

const PEEK_CLOSED_MS = 3400;
const PEEK_OPEN_MS = 2800;
const SHAKE_MS = 620;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Places a cut-out so that the bottom of its object lands on a point of the
 * box, whatever the object's proportions.
 */
function placeOn(
  bounds: readonly [number, number, number, number] | null,
  target: { x: number; y: number; width: number; maxHeight?: number },
): CSSProperties {
  if (!bounds) return { left: `${target.x * 100}%`, top: `${target.y * 100}%`, width: `${target.width * 100}%` };
  const [bx, by, bw, bh] = bounds;
  const scale = Math.min(target.width / bw, (target.maxHeight ?? Infinity) / bh);
  return {
    left: `${(target.x - scale * (bx + bw / 2)) * 100}%`,
    top: `${(target.y - scale * (by + bh)) * 100}%`,
    width: `${scale * 100}%`,
  };
}

export interface BlindBoxProps {
  mode: "hero" | "sealed" | "peel" | "open";
  seriesColor?: SeriesColor;
  seriesLabel?: string;
  postmark?: string;
  clue?: GiftClue | null;
  gift?: GiftItem | null;
  heroAvatarId?: AvatarId;
  shaking?: boolean;
  shakeLabel?: string | null;
  /** Which shake of a seat this is (1 to 3): each one shakes the box harder. */
  shakeLevel?: number;
  /** The level your own next shake will have, for the local echo. */
  nextShakeLevel?: number;
  snatchedByName?: string | null;
  onShake?: () => void;
  onPeelComplete?: () => void;
  peeled?: boolean;
  compact?: boolean;
  /** "tv" sets the living-room sizes. */
  size?: "phone" | "tv";
  /** A box nobody can touch: the living-room display only shows it. */
  inert?: boolean;
}

/**
 * The gift box, printed on the same paper as everything else.
 *
 * - `hero`   the home box: its lid lifts and the player's figurine looks out.
 * - `sealed` a wrapped box with a swing tag carrying weight, rattle and clue.
 * - `peel`   the same box sealed with a paper band across the lid's edge; pulled
 *            off by hand, it lets the lid spring off and light rise from inside.
 * - `open`   the lid is off and the gift stands inside, behind the front wall.
 */
export function BlindBox(props: BlindBoxProps) {
  const {
    mode,
    seriesColor = "vermilion",
    seriesLabel,
    postmark,
    clue = null,
    gift = null,
    heroAvatarId = "mochi-cat",
    shaking = false,
    shakeLabel = null,
    shakeLevel = 1,
    nextShakeLevel = 1,
    snatchedByName = null,
    onShake,
    onPeelComplete,
    peeled,
    compact = false,
    size = "phone",
    inert = false,
  } = props;

  /* ---- shaking: local echo on top of the pulses other players send --------- */

  const [localShake, setLocalShake] = useState(false);
  const [localLevel, setLocalLevel] = useState(1);
  const shakeTimer = useRef<number | null>(null);
  const isShaking = shaking || localShake;
  const level = Math.max(1, Math.min(3, localShake ? localLevel : shakeLevel));

  useEffect(() => () => {
    if (shakeTimer.current !== null) window.clearTimeout(shakeTimer.current);
  }, []);

  const rattle = useCallback(() => {
    if (inert || mode === "peel" || mode === "open" || !onShake) return;
    soundEngine.shake(nextShakeLevel);
    soundEngine.haptic("shake");
    onShake();
    setLocalLevel(nextShakeLevel);
    setLocalShake(false);
    window.requestAnimationFrame(() => setLocalShake(true));
    if (shakeTimer.current !== null) window.clearTimeout(shakeTimer.current);
    shakeTimer.current = window.setTimeout(() => setLocalShake(false), SHAKE_MS);
  }, [inert, mode, onShake, nextShakeLevel]);

  /* ---- sealed: a quick sideways drag also shakes -------------------------- */

  const dragProbe = useRef<{ x: number; t: number } | null>(null);
  const suppressClick = useRef(false);

  const onShakePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    dragProbe.current = { x: e.clientX, t: performance.now() };
    suppressClick.current = false;
  };

  const onShakePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const probe = dragProbe.current;
    dragProbe.current = null;
    if (!probe) return;
    const dx = e.clientX - probe.x;
    const dt = performance.now() - probe.t;
    if (Math.abs(dx) > 28 && dt < 500) {
      suppressClick.current = true;
      rattle();
    }
  };

  const onShakeClick = () => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    rattle();
  };

  /* ---- hero: the lid lifts on its own now and then ------------------------ */

  const [peeking, setPeeking] = useState(() => prefersReducedMotion());
  const peekTimer = useRef<number | null>(null);
  const peekEpoch = useRef(0);

  useEffect(() => {
    if (mode !== "hero" || prefersReducedMotion()) return;
    const epoch = peekEpoch.current;
    let open = false;
    let timer = window.setTimeout(toggle, PEEK_CLOSED_MS);
    function toggle() {
      if (peekEpoch.current !== epoch) return;
      open = !open;
      setPeeking(open);
      timer = window.setTimeout(toggle, open ? PEEK_OPEN_MS : PEEK_CLOSED_MS);
    }
    peekTimer.current = timer;
    return () => {
      peekEpoch.current += 1;
      window.clearTimeout(timer);
    };
  }, [mode]);

  const onHeroActivate = useCallback(() => {
    rattle();
    if (prefersReducedMotion()) return;
    // Show who is inside right away, then let the quiet rhythm take over again.
    peekEpoch.current += 1;
    setPeeking(true);
    if (peekTimer.current !== null) window.clearTimeout(peekTimer.current);
    peekTimer.current = window.setTimeout(() => {
      peekEpoch.current += 1;
      setPeeking(false);
    }, PEEK_OPEN_MS + SHAKE_MS);
  }, [rattle]);

  /* ---- peel: pull the kraft band across the lid ---------------------------- */

  const bandRef = useRef<HTMLDivElement | null>(null);
  const peelDrag = useRef({ active: false, startX: 0, width: 260 });
  const done = useRef(false);
  const timers = useRef<number[]>([]);
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [straining, setStraining] = useState(false);
  const tearStep = useRef(0);
  const [localPeeled, setLocalPeeled] = useState(false);
  // The tear shows the moment it happens here; the screen confirms it later.
  const isPeeled = localPeeled || Boolean(peeled);

  useEffect(() => {
    if (peeled) done.current = true;
  }, [peeled]);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((t) => window.clearTimeout(t));
  }, []);

  const completePeel = useCallback(() => {
    if (done.current) return;
    done.current = true;
    setProgress(1);
    setDragging(false);
    setLocalPeeled(true);
    soundEngine.play("peel");
    soundEngine.haptic("peel");
    timers.current.push(window.setTimeout(() => soundEngine.play("pop"), 300));
    timers.current.push(window.setTimeout(() => onPeelComplete?.(), 900));
  }, [onPeelComplete]);

  const onPeelPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (done.current) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* capture is best-effort */
    }
    peelDrag.current = { active: true, startX: e.clientX, width: bandRef.current?.offsetWidth || 260 };
    tearStep.current = 0;
    setDragging(true);
  };

  const onPeelPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = peelDrag.current;
    if (!drag.active || done.current) return;
    // The band folds back on itself, so its free end travels twice as far as
    // the fold: PEEL_TRAVEL of the band's width under the finger tears it off.
    const raw = Math.max(0, (e.clientX - drag.startX) / (drag.width * PEEL_TRAVEL));
    const ratio = Math.min(1, raw <= PEEL_GIVE ? raw : PEEL_GIVE + (raw - PEEL_GIVE) / PEEL_HOLD);
    // Every tenth of the seal gives with a tick you hear and feel, higher each time.
    const step = Math.floor(ratio * 10);
    if (step > tearStep.current && ratio < 1) {
      tearStep.current = step;
      soundEngine.tear(ratio);
      soundEngine.haptic("tap");
    }
    setStraining(ratio >= PEEL_GIVE && ratio < 1);
    setProgress(ratio);
    if (ratio >= 1) {
      drag.active = false;
      setStraining(false);
      completePeel();
    }
  };

  const onPeelPointerUp = () => {
    peelDrag.current.active = false;
    setDragging(false);
    setStraining(false);
    if (!done.current) setProgress(0);
  };

  const onPeelKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      completePeel();
    }
  };

  /* ---- render -------------------------------------------------------------- */

  const boxId = SERIES_BOX[seriesColor];
  const layer = size === "tv" ? "blindbox--tv" : "";
  const rootClass = [
    "blindbox",
    `blindbox--${mode}`,
    compact ? "blindbox--compact" : "",
    layer,
    isPeeled ? "is-peeled" : "",
    dragging ? "is-dragging" : "",
    straining ? "is-straining" : "",
    isShaking ? `is-shaking shake-lv-${level}` : "",
    peeking ? "is-peeking" : "",
    mode === "open" && gift ? `rarity-${gift.rarity}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const chipText = shakeLabel ?? "Shake me!";

  const tag =
    mode === "sealed" ? (
      <div className="gb-tag" aria-hidden="true">
        <span className="gb-tag__thread" />
        <div className="gb-tag__head">
          <span className="gb-tag__series">{seriesName(seriesLabel)}</span>
          {postmark ? <span className="postmark-stamp">{postmark}</span> : null}
        </div>
        {clue ? (
          <>
            <div className="gb-tag__scale">
              <span className="gb-tag__scale-end">light</span>
              <span className="gb-tag__scale-bar">
                <span
                  className="gb-tag__scale-mark"
                  style={{ "--w": weightShare(clue.weightLb) } as CSSProperties}
                />
              </span>
              <span className="gb-tag__scale-end">heavy</span>
              <span className="gb-tag__scale-value">{clue.weight}</span>
            </div>
            <p className="gb-tag__facts">
              <span>{/^zero rattle/i.test(clue.rattle) ? "makes no rattle" : clue.rattle.toLowerCase()}</span>
            </p>
            <p className="gb-tag__clue">“{clue.clue}”</p>
          </>
        ) : null}
      </div>
    ) : null;

  const openBoxId = boxId.replace("-closed", "-open");

  return (
    <div className={rootClass}>
      {/* ============================ HERO ============================ */}
      {mode === "hero" && (
        <>
          <div
            className="gb-frame anim-box-drop"
            role="button"
            tabIndex={0}
            aria-label="Shake the gift box"
            onClick={onHeroActivate}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onHeroActivate();
              }
            }}
          >
            <ArtImage kind="layer" id="hero-base" alt="" className="gb-layer gb-back" size={1024} loading="eager" />
            {/* The well is cut at the box's bottom edge, so a tall figurine
                sunk inside the closed box never shows below the front wall. */}
            <div className="gb-peeker-well">
              <div className="gb-peeker" style={placeOn(artBounds("avatar", heroAvatarId), HERO_FIGURE)}>
                <ArtImage kind="avatar" id={heroAvatarId} alt="" size={512} loading="eager" />
              </div>
            </div>
            <ArtImage
              kind="layer"
              id="hero-base"
              alt=""
              className="gb-layer gb-front--hero"
              size={1024}
              loading="eager"
            />
            <ArtImage kind="layer" id="hero-lid" alt="" className="gb-layer gb-lid" size={1024} loading="eager" />
          </div>
          <p className="gb-hint">Tap the box to shake it</p>
        </>
      )}

      {/* =========================== SEALED =========================== */}
      {mode === "sealed" && (
        <>
          <div
            className="gb-frame anim-box-drop"
            role={inert ? undefined : "button"}
            tabIndex={inert ? undefined : 0}
            aria-label={inert ? `A wrapped box from the ${seriesLabel ?? "mystery series"}` : `Shake the box${seriesLabel ? ` from the ${seriesLabel}` : ""}`}
            onClick={inert ? undefined : onShakeClick}
            onPointerDown={inert ? undefined : onShakePointerDown}
            onPointerUp={inert ? undefined : onShakePointerUp}
            onKeyDown={
              inert
                ? undefined
                : (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      rattle();
                    }
                  }
            }
          >
            <ArtImage kind="scene" id={boxId} alt="" className="gb-layer" loading="eager" />
            {tag}
            {isShaking ? <span className="gb-chip">{chipText}</span> : null}
          </div>
          {inert ? null : (
            <p className="gb-hint">{onShake ? "Tap or drag the box to shake it" : "No shakes left"}</p>
          )}
        </>
      )}

      {/* ============================ PEEL ============================ */}
      {mode === "peel" && (
        <>
          <div
            className="gb-frame"
            style={{ "--peel": progress } as CSSProperties}
            onPointerDown={inert ? undefined : onPeelPointerDown}
            onPointerMove={inert ? undefined : onPeelPointerMove}
            onPointerUp={inert ? undefined : onPeelPointerUp}
            onPointerCancel={inert ? undefined : onPeelPointerUp}
          >
            {/* The box opens inside: an inner wall, then light rising from it. */}
            <div className="gb-inside" aria-hidden="true" />
            <div className="gb-glow" aria-hidden="true" />
            {/* One printed box cut along the lid's lower edge, so the lid can leave. */}
            <ArtImage kind="scene" id={boxId} alt="" className="gb-layer gb-cut-base" loading="eager" />
            <ArtImage kind="scene" id={boxId} alt="" className="gb-layer gb-cut-lid" loading="eager" />
            <div className="gb-rays" aria-hidden="true" />
            <div className="gb-sparks" aria-hidden="true">
              {SPARKS.map(([x, rise, delay, size], i) => (
                <span
                  key={i}
                  style={{ "--x": x, "--rise": rise, "--delay": `${delay}ms`, "--size": `${size}px` } as CSSProperties}
                />
              ))}
            </div>
            {/* The paper seal across the lid's edge. Its left end is lifted; pulled to the
                right it folds back over itself and shows its plain underside. */}
            <div
              ref={bandRef}
              className="gb-seal gb-strip"
              role={inert ? undefined : "button"}
              tabIndex={inert ? undefined : 0}
              aria-disabled={isPeeled}
              aria-label={inert ? "A paper seal across the lid" : "Pull the seal sideways to tear the box open"}
              onKeyDown={inert ? undefined : onPeelKeyDown}
            >
              <span className="gb-seal__residue" aria-hidden="true">
                <span className="gb-seal__glue" />
              </span>
              <span className="gb-seal__off">
                <span className="gb-seal__front">
                  <span className="gb-seal__perf" />
                  <span className="gb-seal__text">Pull to peel</span>
                  <Icon name="chevronRight" size={18} />
                </span>
                <span className="gb-seal__flap" aria-hidden="true" />
              </span>
            </div>
          </div>
          {inert ? null : (
            <button
              type="button"
              className="btn-craft btn-craft--vermilion btn-craft--block"
              onClick={completePeel}
              disabled={isPeeled}
            >
              <Icon name="gift" size={22} />
              Rip it open
            </button>
          )}
        </>
      )}

      {/* ============================ OPEN ============================ */}
      {mode === "open" && gift && (
        <>
          <div className={`gb-frame${compact ? " blindbox--open-frame-compact" : ""}`}>
            <ArtImage kind="scene" id={openBoxId} alt="" className="gb-layer gb-box--open" loading="eager" />
            {/* Before the gift shows, the light from inside says what kind it is:
                gold for the chase, silver for a rare, warm paper for a common,
                plum smoke for a curse. */}
            <div className="gb-aura" aria-hidden="true">
              <span className="gb-aura__light" />
              <span className="gb-aura__rays" />
              <span className="gb-aura__smoke" />
            </div>
            <div className="gb-gift" style={placeOn(artBounds("gift", gift.id), OPEN_GIFT)}>
              <ArtImage kind="gift" id={gift.id} alt={gift.name} size={512} loading="eager" />
            </div>
            <ArtImage kind="scene" id={openBoxId} alt="" className="gb-layer gb-box--open gb-front" loading="eager" />
            {gift.rarity === "chase" ? (
              <div className="gb-sparks gb-sparks--chase" aria-hidden="true">
                {SPARKS.map(([x, rise, delay, size], i) => (
                  <span
                    key={i}
                    style={{ "--x": x, "--rise": rise, "--delay": `${delay}ms`, "--size": `${size}px` } as CSSProperties}
                  />
                ))}
              </div>
            ) : null}
            {snatchedByName ? (
              <div className="gb-snatch">
                <span className="snatch-stamp">Snatched by {snatchedByName}!</span>
              </div>
            ) : null}
          </div>
          <div className="gb-reveal">
            <span className={`rarity-badge rarity-badge--${gift.rarity}`}>{RARITY_LABEL[gift.rarity]}</span>
            <h3 className="bb-reveal__name">{gift.name}</h3>
            <p className="bb-reveal__tag">{gift.tagLine}</p>
          </div>
        </>
      )}
    </div>
  );
}

export default BlindBox;
