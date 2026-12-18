import { useEffect, useRef } from "react";
import { artSrc } from "../art/AssetArt";

export interface ConfettiCanvasProps {
  /** Bump this value (or mount the component) to fire a burst. */
  burstKey?: number | string;
  /** Particles per burst. Defaults to 160. */
  count?: number;
}

type OrnamentId = (typeof ORNAMENTS)[number]["id"];

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  w: number;
  h: number;
  /** A cut-paper ornament from the art set, or null for a plain scrap of riso paper. */
  ornament: OrnamentId | null;
  color: string;
  phase: number;
  flutter: number;
  life: number;
  maxLife: number;
}

/* What falls when the table finds out who won: the paper ornaments the rest of
   the game is decorated with, and scraps of the same riso papers. */
const ORNAMENTS = [
  { id: "orn-star", share: 0.34 },
  { id: "orn-snowflake", share: 0.26 },
  { id: "orn-bell", share: 0.2 },
  { id: "orn-holly", share: 0.2 },
] as const;
const SCRAP_SHARE = 0.42;
const SCRAP_INKS = ["--vermilion-paper", "--pine", "--cobalt", "--gold", "--plum"];
const FALLBACK_INKS = ["#d65037", "#2b6449", "#3a5a94", "#eeb65a", "#764152"];

const TWO_PI = Math.PI * 2;

/* One picture per ornament, asked for once and kept for the life of the page. */
const pictures = new Map<string, HTMLImageElement>();

function ornamentPicture(id: OrnamentId): HTMLImageElement | null {
  const picture = pictures.get(id);
  if (picture) return picture.complete && picture.naturalWidth > 0 ? picture : null;
  const variant = artSrc("scene", id, 256);
  if (!variant) return null;
  const image = new Image();
  image.decoding = "async";
  image.src = variant.webp ?? variant.avif ?? "";
  pictures.set(id, image);
  return null;
}

function scrapInks(): string[] {
  const styles = getComputedStyle(document.documentElement);
  const inks = SCRAP_INKS.map((name) => styles.getPropertyValue(name).trim()).filter(Boolean);
  return inks.length ? inks : FALLBACK_INKS;
}

function pickOrnament(): OrnamentId {
  let roll = Math.random();
  for (const { id, share } of ORNAMENTS) {
    roll -= share;
    if (roll <= 0) return id;
  }
  return "orn-star";
}

/**
 * Full-viewport transparent canvas bursting paper confetti with gravity and
 * flutter: the ornaments tumble as they fall, the scraps flip. High-DPI aware,
 * auto-cleans itself up, and stays completely still when the visitor prefers
 * reduced motion.
 */
export function ConfettiCanvas({ burstKey = 0, count = 160 }: ConfettiCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    for (const { id } of ORNAMENTS) ornamentPicture(id);

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    let dpr = 1;
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const stopLoop = () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    const tick = (now: number) => {
      const dtMs = lastTimeRef.current ? now - lastTimeRef.current : 16.7;
      lastTimeRef.current = now;
      // Normalize physics to a 60fps step (clamped so tab switches never explode).
      const dt = Math.min(dtMs / 16.7, 2.5);

      const w = window.innerWidth;
      const h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);

      const alive: Particle[] = [];
      for (const p of particlesRef.current) {
        p.life += dtMs;
        p.vy += (p.ornament ? 0.07 : 0.115) * dt; // a cut-out weighs less than a scrap
        p.vx *= 0.985; // drag
        p.vy *= 0.992;
        p.x += p.vx * dt + Math.sin(p.life * 0.006 * p.flutter + p.phase) * (p.ornament ? 1.1 : 0.7);
        p.y += p.vy * dt;
        p.rot += p.vr * dt;

        const fade =
          p.life > p.maxLife ? Math.max(0, 1 - (p.life - p.maxLife) / 600) : 1;
        if (fade <= 0 || p.y > h + 80) continue;
        alive.push(p);

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = 0.92 * fade;

        const picture = p.ornament ? ornamentPicture(p.ornament) : null;
        if (p.ornament && picture) {
          // The piece tumbles about its own axis as paper does.
          const turn = p.life * 0.0035 * p.flutter + p.phase;
          const tall = picture.naturalHeight / picture.naturalWidth;
          const face = 0.3 + 0.7 * Math.abs(Math.sin(turn));
          ctx.scale(face, 1);
          ctx.drawImage(picture, -p.w / 2, (-p.w * tall) / 2, p.w, p.w * tall);
        } else if (!p.ornament) {
          // Squash rectangles along their rotation for a paper-flutter feel.
          const flutterSquash = 0.55 + 0.45 * Math.abs(Math.sin(p.life * 0.004 * p.flutter + p.phase));
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, (-p.h * flutterSquash) / 2, p.w, p.h * flutterSquash);
        }
        ctx.restore();
      }
      particlesRef.current = alive;

      if (alive.length > 0) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, w, h);
        rafRef.current = null;
        lastTimeRef.current = 0;
      }
    };

    const burst = () => {
      if (reducedMotion.matches) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const cx = w * 0.5;
      const cy = h * 0.32;
      const inks = scrapInks();
      const next: Particle[] = [];
      for (let i = 0; i < count; i++) {
        const fromTop = Math.random() < 0.4;
        const angle = Math.random() * TWO_PI;
        const speed = 2.5 + Math.random() * 6;
        const ornament = Math.random() > SCRAP_SHARE ? pickOrnament() : null;
        next.push({
          x: fromTop ? Math.random() * w : cx + (Math.random() - 0.5) * w * 0.5,
          y: fromTop ? -30 - Math.random() * 60 : cy + (Math.random() - 0.5) * h * 0.18,
          vx: fromTop ? (Math.random() - 0.5) * 2.4 : Math.cos(angle) * speed,
          vy: fromTop ? 1.5 + Math.random() * 2.5 : Math.sin(angle) * speed - 4,
          rot: Math.random() * TWO_PI,
          vr: (Math.random() - 0.5) * 0.3,
          w: ornament ? 16 + Math.random() * 14 : 7 + Math.random() * 8,
          h: 10 + Math.random() * 8,
          ornament,
          color: inks[Math.floor(Math.random() * inks.length)],
          phase: Math.random() * TWO_PI,
          flutter: 0.6 + Math.random() * 1.4,
          life: 0,
          maxLife: 3200 + Math.random() * 2600,
        });
      }
      particlesRef.current = particlesRef.current.concat(next);
      if (rafRef.current === null) {
        lastTimeRef.current = 0;
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    burst(); // celebrate on mount

    return () => {
      window.removeEventListener("resize", resize);
      stopLoop();
      particlesRef.current = [];
    };
    // Fire again whenever burstKey changes.
  }, [burstKey, count]);

  return <canvas className="confetti-canvas" ref={canvasRef} aria-hidden="true" />;
}

export default ConfettiCanvas;
