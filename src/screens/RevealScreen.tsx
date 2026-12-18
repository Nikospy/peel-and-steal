import { useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  RARITY_VALUE,
  type PlayerPublic,
  type RoomSnapshot,
} from "../../shared/protocol";
import { ArtImage } from "../art/AssetArt";
import { soundEngine } from "../audio/sound-engine";
import { CoachLine } from "../components/CoachLine";
import { BlindBox } from "../components/BlindBox";
import { BrandHeader } from "../components/BrandHeader";
import { Icon } from "../components/Icon";
import { PlayerAvatar } from "../components/PlayerAvatar";
import { ShakeDots } from "../components/ShakeDots";
import { isFirstGame } from "../lib/first-game";
import { nearMissFor } from "../lib/moments";
import { SeriesStrip } from "../components/SeriesStrip";
import { showdownTimes } from "../lib/showdown";

export interface RevealScreenProps {
  room: RoomSnapshot;
  youId: string;
  getServerNow: () => number;
  onSnatch: () => void;
  onPassCurse: (targetId: string) => void;
  onNext: () => void;
}

function ribbons(n: number): string {
  return `${n} ${n === 1 ? "ribbon" : "ribbons"}`;
}

function signed(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}

export function RevealScreen({
  room,
  youId,
  getServerNow,
  onSnatch,
  onPassCurse,
  onNext,
}: RevealScreenProps) {
  const [snatchRemainingMs, setSnatchRemainingMs] = useState<number>(() =>
    room.snatchDeadline ? Math.max(0, room.snatchDeadline - getServerNow()) : 0,
  );

  useEffect(() => {
    if (!room.snatchDeadline) {
      setSnatchRemainingMs(0);
      return;
    }
    const update = () => {
      setSnatchRemainingMs(Math.max(0, (room.snatchDeadline ?? 0) - getServerNow()));
    };
    update();
    const id = window.setInterval(update, 100);
    return () => window.clearInterval(id);
  }, [room.snatchDeadline, room.round, getServerNow]);

  // The reveal moves on by itself at room.deadline; everyone sees when.
  const [autoSec, setAutoSec] = useState<number | null>(null);
  useEffect(() => {
    if (!room.deadline) {
      setAutoSec(null);
      return;
    }
    const update = () =>
      setAutoSec(Math.max(0, Math.ceil(((room.deadline ?? 0) - getServerNow()) / 1000)));
    update();
    const id = window.setInterval(update, 250);
    return () => window.clearInterval(id);
  }, [room.deadline, getServerNow]);

  const reveal = room.reveal;
  const playerById = useMemo(() => {
    const map = new Map<string, PlayerPublic>();
    for (const p of room.players) map.set(p.id, p);
    return map;
  }, [room.players]);

  const youPlayer = playerById.get(youId) ?? null;
  const isHost = Boolean(youPlayer?.isHost);

  // Rows keep their seats, so the order gives no bid away before it turns over.
  const revealRound = reveal ? room.round : 0;
  const showdown = useMemo(
    () => showdownTimes(reveal?.bids ?? {}, room.players.map((p) => p.id)),
    // Timed once per box: a snatch later in the reveal must not replay it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [revealRound],
  );

  useEffect(() => {
    if (!revealRound) return;
    const times = [...new Set(Object.values(showdown.at))].sort((a, b) => a - b);
    const topAt = showdown.topIds.length > 0 ? showdown.endMs : -1;
    const timers = times.map((t) =>
      window.setTimeout(() => soundEngine.play(t === topAt ? "pop" : "tick"), t + 150),
    );
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [revealRound, showdown]);

  const roundPill = (
    <span className="round-pill">
      Box {room.round} of {room.totalRounds}
    </span>
  );

  if (!reveal) {
    return (
      <div className={`app-shell game-shell reveal-shell${isHost ? " reveal-shell--host" : ""}`}>
        <BrandHeader right={<span className="brand-header__tools-end">{roundPill}</span>} />
        <main className="screen-body reveal-body">
          <p className="reveal-wait" role="status">
            Opening the box…
          </p>
        </main>
      </div>
    );
  }

  const snatcherPlayer = reveal.snatchedBy ? playerById.get(reveal.snatchedBy) ?? null : null;
  const ownerPlayer = reveal.ownerId ? playerById.get(reveal.ownerId) ?? null : null;
  const origOwnerPlayer = reveal.originalOwnerId
    ? playerById.get(reveal.originalOwnerId) ?? null
    : null;

  const isCursed = reveal.gift.rarity === "cursed";
  const giftValue = RARITY_VALUE[reveal.gift.rarity];
  const snatchCost = reveal.price + 1;
  /** What a snatch would add to your score: the gift's worth minus the ribbons it costs. */
  const snatchGain = giftValue - snatchCost;
  const isSnatchWindowOpen =
    snatchRemainingMs > 0 && !reveal.snatchedBy && !reveal.cursePassedTo;
  const snatchSecStr = (snatchRemainingMs / 1000).toFixed(1);
  const snatchCeilSec = Math.max(1, Math.ceil(snatchRemainingMs / 1000));
  const hasStamp = (youPlayer?.snatchesLeft ?? 0) > 0;
  const [firstGame] = useState(isFirstGame);
  const youOwnIt = reveal.ownerId === youId;

  const canSnatch =
    isSnatchWindowOpen &&
    !isCursed &&
    reveal.ownerId !== null &&
    !youOwnIt &&
    hasStamp &&
    (youPlayer?.ribbons ?? 0) >= snatchCost;
  const canPassCurse = isSnatchWindowOpen && isCursed && youOwnIt && hasStamp;

  // One warm sentence that says what happened to the box.
  const ownerName = ownerPlayer?.name ?? "Someone";
  const origName = origOwnerPlayer?.name ?? "the owner";
  let outcome: string;
  let sneaking = false;
  if (reveal.snatchedBy) {
    outcome = `${snatcherPlayer?.name ?? "Someone"} snatched it from ${origName} for ${ribbons(reveal.snatchCost)}!`;
    sneaking = true;
  } else if (reveal.cursePassedTo) {
    outcome = `${origName} stamped the curse onto ${ownerName}!`;
    sneaking = true;
  } else if (reveal.ownerReason === "race") {
    outcome = `${ownerName} tore it first and pays ${ribbons(reveal.price)}.`;
  } else if (reveal.ownerReason === "won") {
    outcome = `${ownerName} won it for ${ribbons(reveal.price)}.`;
  } else if (reveal.ownerReason === "dumped") {
    outcome = `Nobody bid. It landed on ${ownerName}'s shelf for free.`;
  } else {
    outcome = isCursed
      ? "Nobody bid, and the raccoon ran off with a curse. Well read!"
      : "Nobody bid, so the raccoon ran off with it.";
    sneaking = true;
  }

  const handleSnatchClick = () => {
    soundEngine.haptic("snatch");
    onSnatch();
  };

  const handlePassCurse = (targetId: string) => {
    soundEngine.haptic("snatch");
    onPassCurse(targetId);
  };

  const isLastRound = room.round >= room.totalRounds;
  const nearMiss = youPlayer ? nearMissFor(reveal, youId, youPlayer.ribbons) : null;

  return (
    <div
      className={`app-shell game-shell reveal-shell${isHost ? " reveal-shell--host" : ""}${
        isSnatchWindowOpen ? " reveal-shell--locked" : ""
      }`}
    >
      <BrandHeader
        right={
          <span className="brand-header__tools-end">
            {roundPill}
            {isSnatchWindowOpen ? (
              <span className="chip-pill chip-pill--pine">
                Time to snatch · {snatchSecStr}s
              </span>
            ) : null}
          </span>
        }
      />

      <main className="screen-body reveal-body">
        <BlindBox
          mode="open"
          compact
          gift={reveal.gift}
          seriesColor={reveal.gift.seriesColor}
          seriesLabel={reveal.gift.seriesLabel}
          postmark={room.postmark}
          snatchedByName={snatcherPlayer?.name ?? null}
        />

        <p className={`gift-worth gift-worth--${reveal.gift.rarity} reveal-late`}>
          Worth {signed(giftValue)} on a shelf
        </p>

        <div
          className="reveal-outcome reveal-late"
          role="status"
          aria-live="polite"
          // Who won is told once the last bid has turned over.
          style={{ animationDelay: `${showdown.endMs + 250}ms` }}
        >
          {sneaking ? (
            <ArtImage kind="scene" id="mascot-sneak" alt="" className="reveal-sneak" />
          ) : null}
          <h2 className="reveal-outcome__text">{outcome}</h2>
        </div>

        {nearMiss ? (
          <p
            className={`reveal-nearmiss reveal-nearmiss--${nearMiss.tone} reveal-late`}
            style={{ animationDelay: `${showdown.endMs + 650}ms` }}
          >
            {nearMiss.text}
          </p>
        ) : null}

        <div className="reveal-actions reveal-late">
          {firstGame && canSnatch ? (
            <CoachLine>
              Once a game you can snatch a gift: pay its owner their price plus one, and it&rsquo;s yours.
            </CoachLine>
          ) : null}
          {canSnatch ? (
            snatchGain > 0 ? (
              <button
                type="button"
                className="btn-craft btn-craft--vermilion btn-craft--block anim-pulse-ring"
                onClick={handleSnatchClick}
              >
                <Icon name="bolt" size={22} />
                Snatch it for {ribbons(snatchCost)}, +{snatchGain} for you · {snatchSecStr}s
              </button>
            ) : (
              <button
                type="button"
                className="btn-craft btn-craft--paper btn-craft--block"
                onClick={handleSnatchClick}
              >
                Snatch it anyway: {ribbons(snatchCost)} for a gift worth {giftValue} · {snatchSecStr}s
              </button>
            )
          ) : canPassCurse ? (
            <section className="curse-pass" aria-label="Stamp the curse onto someone">
              <h3 className="curse-pass__title">
                Stamp the curse onto someone · {snatchSecStr}s
              </h3>
              <div className="curse-pass__grid">
                {room.players
                  .filter((p) => p.id !== youId)
                  .map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="player-pill tone-plum"
                      onClick={() => handlePassCurse(p.id)}
                    >
                      <PlayerAvatar id={p.avatar} name={p.name} size={32} />
                      <span className="player-pill__text">
                        <span className="player-pill__name">{p.name}</span>
                        <span className="player-pill__hint">
                          {p.score} {Math.abs(p.score) === 1 ? "point" : "points"}
                        </span>
                      </span>
                    </button>
                  ))}
              </div>
            </section>
          ) : isSnatchWindowOpen && youOwnIt && !isCursed ? (
            <span className="chip-pill chip-pill--soft">Others can snatch it now · {snatchSecStr}s</span>
          ) : isSnatchWindowOpen && isCursed ? (
            <span className="chip-pill chip-pill--soft">
              {ownerName} can stamp it onto someone · {snatchSecStr}s
            </span>
          ) : isSnatchWindowOpen && !hasStamp ? (
            <span className="chip-pill chip-pill--soft">You used your one stamp this game.</span>
          ) : isSnatchWindowOpen ? (
            <span className="chip-pill chip-pill--soft">
              Snatching costs {ribbons(snatchCost)}. You don&rsquo;t have enough.
            </span>
          ) : null}
        </div>

        <SeriesStrip room={room} />

        <section className="reveal-picks" aria-label="Bids on this box">
          <h2 className="section-title">Bids on this box</h2>
          <ul className="picks-list">
            {room.players.map((player, index) => {
              const bid = reveal.bids[player.id] ?? 0;
              const delta = reveal.points[player.id] ?? 0;
              const isTop = showdown.topIds.includes(player.id);
              return (
                <li
                  key={player.id}
                  className={`picks-row anim-row-in${isTop ? " is-top" : ""}`}
                  style={
                    {
                      "--stagger-i": index,
                      "--at": `${showdown.at[player.id] ?? 0}ms`,
                    } as CSSProperties
                  }
                >
                  <PlayerAvatar id={player.avatar} size={36} />
                  <span className="picks-row__main">
                    <span className="picks-row__name">
                      {player.name}
                      {player.id === youId && player.name.toLowerCase() !== "you" ? " (you)" : ""}
                      {reveal.shakes ? (
                        <ShakeDots count={reveal.shakes[player.id] ?? 0} className="shake-dots--still" />
                      ) : null}
                    </span>
                    <span className="picks-row__pick">
                      <span className="bid-flip">
                        <span className="bid-flip__back" aria-hidden="true">
                          ? ? ?
                        </span>
                        <span className="bid-flip__face">
                          {bid > 0 ? `Bid ${bid}` : "Passed"} · {ribbons(player.ribbons)} left
                        </span>
                      </span>
                    </span>
                  </span>
                  <span className="picks-row__scores">
                    <span
                      className={
                        "picks-row__delta" +
                        (delta > 0 ? " is-plus" : delta < 0 ? " is-minus" : "")
                      }
                    >
                      {signed(delta)}
                    </span>
                    <span className="picks-row__total">
                      {player.score} {Math.abs(player.score) === 1 ? "point" : "points"}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      </main>

      <footer className="screen-footer">
        {isHost ? (
          <button
            type="button"
            className="btn-craft btn-craft--pine btn-craft--block"
            disabled={isSnatchWindowOpen}
            onClick={() => {
              soundEngine.play("tap");
              onNext();
            }}
          >
            {isSnatchWindowOpen ? (
              `Time to snatch · ${snatchCeilSec}s`
            ) : (
              <>
                {isLastRound ? "Count the shelves" : "Open the next box"}
                {autoSec !== null ? ` · ${autoSec}s` : null}
                <Icon name="arrowRight" size={20} />
              </>
            )}
          </button>
        ) : (
          <button type="button" className="btn-craft btn-craft--paper btn-craft--block" disabled>
            {isSnatchWindowOpen
              ? `Time to snatch · ${snatchCeilSec}s`
              : autoSec !== null
                ? `${isLastRound ? "Shelves counted" : "Open the next box"} in ${autoSec}s`
                : "The host opens the next box"}
          </button>
        )}
      </footer>
    </div>
  );
}

export default RevealScreen;
