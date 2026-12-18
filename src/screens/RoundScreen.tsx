import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MAX_BID, RARITY_VALUE, type RoomSnapshot, type ShakeSound } from "../../shared/protocol";
import { readLine, SHAKES_PER_BOX } from "../../shared/box-tells";
import { soundEngine, type SoundEffect } from "../audio/sound-engine";
import { isFirstGame } from "../lib/first-game";
import { requestMotionPermissionOnce } from "../lib/motion-permission";
import { CoachLine } from "../components/CoachLine";
import { BlindBox } from "../components/BlindBox";
import { BrandHeader } from "../components/BrandHeader";
import { PlayerAvatar } from "../components/PlayerAvatar";
import { ShakeDots } from "../components/ShakeDots";
import { pickTone, toneClass } from "../lib/tones";

export interface RoundScreenProps {
  room: RoomSnapshot;
  youId: string;
  getServerNow: () => number;
  shaking: boolean;
  shakeLabel: string | null;
  shakeBeat: { playerId: string; nth: number } | null;
  onShake: () => void;
  onBid: (amount: number) => void;
}

const BID_STEPS = Array.from({ length: MAX_BID + 1 }, (_, i) => i);
const SHAKE_SLOTS = Array.from({ length: SHAKES_PER_BOX }, (_, i) => i);

const SHAKE_WORD: Record<ShakeSound, string> = {
  rustle: "Rustle",
  clunk: "Clunk",
  thud: "Thud",
  rattle: "Rattle",
  sparkle: "Sparkle!",
  groan: "Groan…",
};

/** What each shake sounds like: the plain sounds have their own, the tells borrow
    the chase and curse reveal sounds, so the table learns what they mean. */
const SHAKE_SOUND: Record<ShakeSound, SoundEffect> = {
  rustle: "rustle",
  clunk: "clunk",
  thud: "thud",
  rattle: "clunk",
  sparkle: "star",
  groan: "cursed",
};

function signedWorth(n: number): string {
  return n > 0 ? `+${n}` : `−${Math.abs(n)}`;
}

/** What could be inside, and what each is worth at the end. */
const WORTH_STRIP = [
  { rarity: "cozy", label: "Common" },
  { rarity: "rare", label: "Rare" },
  { rarity: "chase", label: "Chase" },
  { rarity: "cursed", label: "Cursed" },
] as const;

function ribbons(n: number): string {
  return `${n} ${n === 1 ? "ribbon" : "ribbons"}`;
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function RoundScreen({
  room,
  youId,
  getServerNow,
  shaking,
  shakeBeat,
  shakeLabel,
  onShake,
  onBid,
}: RoundScreenProps) {
  const [remainingMs, setRemainingMs] = useState<number>(() =>
    room.deadline ? Math.max(0, room.deadline - getServerNow()) : 0,
  );
  const lastTickSecRef = useRef<number | null>(null);
  const heardRef = useRef<{ round: number; count: number }>({ round: room.round, count: room.youShakes.length });
  const lastAccelShakeRef = useRef<number>(0);

  // Sync live countdown with server clock; tick on the last three seconds.
  useEffect(() => {
    lastTickSecRef.current = null;
    if (!room.deadline) {
      setRemainingMs(0);
      return;
    }

    const update = () => {
      const rem = Math.max(0, (room.deadline ?? 0) - getServerNow());
      setRemainingMs(rem);
      const sec = Math.ceil(rem / 1000);
      if (sec >= 1 && sec <= 3 && lastTickSecRef.current !== sec) {
        lastTickSecRef.current = sec;
        soundEngine.play("tick");
      }
    };

    update();
    const id = window.setInterval(update, 100);
    return () => window.clearInterval(id);
  }, [room.deadline, room.round, getServerNow]);

  // A new shake result: what is inside answers just after the box moves.
  useEffect(() => {
    const heard = room.youShakes ?? [];
    const last = heardRef.current;
    if (last.round !== room.round) {
      heardRef.current = { round: room.round, count: heard.length };
      return;
    }
    if (heard.length > last.count) {
      const sound = heard[heard.length - 1];
      window.setTimeout(() => soundEngine.play(SHAKE_SOUND[sound]), 140);
    }
    heardRef.current = { round: room.round, count: heard.length };
  }, [room.round, room.youShakes]);

  const shakesLeft = SHAKES_PER_BOX - (room.youShakes?.length ?? 0);
  const shakesLeftRef = useRef(shakesLeft);
  shakesLeftRef.current = shakesLeft;

  // Optional phone accelerometer shake listener (guarded safely, 600ms debounce)
  useEffect(() => {
    if (typeof window === "undefined" || !("DeviceMotionEvent" in window)) return;
    const handleMotion = (event: DeviceMotionEvent) => {
      const acc = event.accelerationIncludingGravity ?? event.acceleration;
      if (!acc) return;
      const x = acc.x ?? 0;
      const y = acc.y ?? 0;
      const z = acc.z ?? 0;
      const mag = Math.sqrt(x * x + y * y + z * z);
      // Gravity is ~9.8; strong shake pushes magnitude past 27 (delta > 18)
      const delta = event.acceleration ? mag : Math.abs(mag - 9.8);
      if (delta > 18) {
        const now = Date.now();
        if (now - lastAccelShakeRef.current > 600 && shakesLeftRef.current > 0) {
          lastAccelShakeRef.current = now;
          // Your own shake rattles here and now; the table's echo of it stays quiet on your phone.
          soundEngine.shake(SHAKES_PER_BOX - shakesLeftRef.current + 1);
          onShake();
        }
      }
    };

    window.addEventListener("devicemotion", handleMotion);
    return () => window.removeEventListener("devicemotion", handleMotion);
  }, [onShake]);

  // The first tap on the box is the moment iOS allows asking for the motion
  // sensor, so later a real shake of the phone counts too.
  const handleBoxShake = useCallback(() => {
    requestMotionPermissionOnce();
    onShake();
  }, [onShake]);

  const orderedPlayers = useMemo(() => {
    const you = room.players.find((p) => p.id === youId);
    const others = room.players.filter((p) => p.id !== youId);
    return you ? [you, ...others] : room.players;
  }, [room.players, youId]);

  // You take the vermilion sheet; everyone else gets a stable table colour.
  const toneById = useMemo(() => {
    const map = new Map<string, string>();
    let otherIndex = 0;
    for (const player of orderedPlayers) {
      map.set(
        player.id,
        player.id === youId ? "tone-vermilion" : toneClass(pickTone(otherIndex++)),
      );
    }
    return map;
  }, [orderedPlayers, youId]);

  const lockedCount = room.lockedIds.length;
  const seatCount = room.players.length;
  const you = room.players.find((p) => p.id === youId) ?? null;
  const yourRibbons = you?.ribbons ?? 0;

  const isUrgent = remainingMs > 0 && remainingMs <= 5000;
  const hasBid = room.youBid !== null;
  // A first game explains each step once, in the place it happens.
  const [firstGame] = useState(isFirstGame);
  const coachRound = firstGame && room.round <= 2;
  // Ribbons last the whole game, not one box: say how many boxes they must cover.
  const boxesLeft = Math.max(1, room.totalRounds - room.round + 1);

  const handleBid = (amount: number) => {
    soundEngine.play("tap");
    soundEngine.haptic("tap");
    onBid(amount);
  };

  return (
    <div className="app-shell game-shell round-shell">
      <BrandHeader
        right={
          <span className="brand-header__tools-end">
            <span className="round-pill">
              Box {room.round} of {room.totalRounds}
            </span>
            <span
              className={"timer-pill" + (isUrgent ? " is-urgent" : "")}
              aria-label={`Time remaining ${formatCountdown(remainingMs)}`}
            >
              {formatCountdown(remainingMs)}
            </span>
          </span>
        }
      />

      <main className="screen-body round-body">
        <BlindBox
          mode="sealed"
          compact
          seriesColor={room.boxClue?.seriesColor}
          seriesLabel={room.boxClue?.seriesLabel}
          postmark={room.postmark}
          clue={room.boxClue}
          shaking={shaking}
          shakeLabel={shakeLabel}
          shakeLevel={shakeBeat?.nth ?? 1}
          nextShakeLevel={(room.youShakes?.length ?? 0) + 1}
          onShake={shakesLeft > 0 ? handleBoxShake : undefined}
        />

        <section className="box-read" aria-label="What your shakes heard">
          <ol className="box-read__shakes">
            {SHAKE_SLOTS.map((i) => {
              const sound = room.youShakes?.[i];
              return (
                <li key={i} className={`shake-slot ${sound ? `is-${sound}` : "is-empty"}`}>
                  {sound ? SHAKE_WORD[sound] : `Shake ${i + 1}`}
                </li>
              );
            })}
          </ol>
          {/* Every shake says something: one plain sentence on what it all adds up to. */}
          <p className="box-read__key" aria-live="polite">
            {room.boxClue
              ? readLine(
                  room.boxClue.weightLb,
                  room.youShakes ?? [],
                  shakesLeft,
                )
              : null}
          </p>
        </section>

        <section className="round-prompt">
          <h1 className="round-prompt__title">What&rsquo;s it worth to you?</h1>
          {coachRound ? (
            <CoachLine>Bids are secret. The top bid takes the box and pays; the rest keep their ribbons.</CoachLine>
          ) : null}
          <ul className="worth-strip" aria-label="What could be inside, in points">
            {WORTH_STRIP.map((item) => (
              <li key={item.rarity} className={`worth-chip worth-chip--${item.rarity}`}>
                {item.label} <b>{signedWorth(RARITY_VALUE[item.rarity])}</b>
              </li>
            ))}
          </ul>
        </section>

        <div className="bid-grid" role="group" aria-label="Your bid in ribbons">
          {BID_STEPS.map((amount) => {
            const isSelected = room.youBid === amount;
            const tooMuch = amount > yourRibbons;
            return (
              <button
                key={amount}
                type="button"
                className={`btn-craft bid-chip ${
                  isSelected ? "btn-craft--gold is-selected" : "btn-craft--paper"
                }`}
                disabled={tooMuch}
                aria-pressed={isSelected}
                aria-label={amount === 0 ? "Pass" : `Bid ${ribbons(amount)}`}
                onClick={() => handleBid(amount)}
              >
                <span className="bid-chip__num">{amount === 0 ? "–" : amount}</span>
                <span className="bid-chip__label">{amount === 0 ? "Pass" : "bid"}</span>
              </button>
            );
          })}
        </div>

        <p className="round-status" role="status" aria-live="polite">
          {hasBid
            ? `${
                room.youBid === 0
                  ? "You pass this box."
                  : `You bid ${room.youBid} of your ${ribbons(yourRibbons)}. You pay only if you take it.`
              }${coachRound ? " Tap another to change." : ""} ${lockedCount} of ${seatCount} have bid.`
            : `You have ${ribbons(yourRibbons)} left for ${boxesLeft === 1 ? "this last box" : `${boxesLeft} boxes`}. Each one you keep is a point.`}
        </p>

        <ul className="table-strip" aria-label="The table">
          {orderedPlayers.map((player) => {
            const locked = room.lockedIds.includes(player.id);
            return (
              <li
                key={player.id}
                className={`player-pill is-static ${toneById.get(player.id) ?? "tone-paper"}${
                  locked ? "" : " is-dimmed"
                }`}
              >
                <PlayerAvatar id={player.avatar} name={player.name} size={32} />
                <span className="player-pill__text">
                  <span className="player-pill__name">
                    {player.id === youId ? "You" : player.name}
                    <ShakeDots count={room.shakeCounts?.[player.id] ?? 0} />
                  </span>
                  <span className="player-pill__hint">
                    {ribbons(player.ribbons)} · {locked ? "has bid" : "thinking"}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      </main>
    </div>
  );
}

export default RoundScreen;
