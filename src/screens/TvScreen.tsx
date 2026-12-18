import { SeriesStrip } from "../components/SeriesStrip";
import { TvRevealList } from "../components/TvRevealList";
import { showdownTimes } from "../lib/showdown";
import { useEffect, useState, type CSSProperties } from "react";
import {
  DECK_LIST,
  type AwardId,
  type PlayerPublic,
  type RoomSnapshot,
} from "../../shared/protocol";
import { ArtImage, AssetArt } from "../art/AssetArt";
import { BlindBox } from "../components/BlindBox";
import { BrandLockup } from "../components/BrandHeader";
import { ConfettiCanvas } from "../components/ConfettiCanvas";
import { Icon } from "../components/Icon";
import { ShakeDots } from "../components/ShakeDots";
import { PlayerAvatar } from "../components/PlayerAvatar";
import { pointsText, rankOf, ribbonsText } from "../lib/haul";
import { QrCode } from "../components/QrCode";
import { SoundToggle } from "../components/SoundToggle";
import type { SocketStatus } from "../lib/ws-client";

export interface TvScreenProps {
  room: RoomSnapshot | null;
  code: string;
  status: SocketStatus;
  error: string | null;
  getServerNow: () => number;
  shakingLabel: string | null;
  /** Who is shaking right now, and which of their shakes it is. */
  shakeBeat: { playerId: string; nth: number } | null;
  snatchBanner: string | null;
  onGoHome: () => void;
}

/* One line each on the living-room sheet; the phones carry the long version. */
const RULES = [
  "Shake the box and read its tag.",
  "Bid ribbons. Highest bid takes it.",
  "Tear it open. One stamp to snatch.",
  "Richest shelf plus ribbons wins.",
];

const AWARD_TONE: Record<AwardId, string> = {
  bargain_hunter: "gold",
  big_spender: "pine",
  smooth_bandit: "cobalt",
  hot_potato: "plum",
  cursed_magnet: "vermilion",
};

/* The display is drawn on a 1280×720 sheet and zoomed to the real screen, so a
   1080p television shows the same picture, larger. A window narrower than a
   television is not zoomed: it scrolls like a page. */
const SHEET_WIDTH = 1280;
const SHEET_HEIGHT = 720;

function useSheetZoom(): CSSProperties {
  const [style, setStyle] = useState<CSSProperties>({});

  useEffect(() => {
    const apply = () => {
      const { innerWidth, innerHeight } = window;
      if (innerWidth < 900) {
        setStyle({});
        return;
      }
      const zoom = Math.min(innerWidth / SHEET_WIDTH, innerHeight / SHEET_HEIGHT);
      // Viewport units are not divided by zoom, so the sheet's height is set in
      // sheet pixels and the stylesheet's viewport-based minimum is lifted.
      setStyle({ zoom, height: `${Math.round(innerHeight / zoom)}px`, minHeight: 0 });
    };
    apply();
    window.addEventListener("resize", apply);
    return () => window.removeEventListener("resize", apply);
  }, []);

  return style;
}

function formatClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Seconds left until a server deadline, ticked against the server's clock. */
function useCountdownSec(deadline: number | null, getServerNow: () => number): number | null {
  const [sec, setSec] = useState<number | null>(() =>
    deadline ? Math.max(0, Math.ceil((deadline - getServerNow()) / 1000)) : null,
  );

  useEffect(() => {
    if (!deadline) {
      setSec(null);
      return;
    }
    const tick = () => setSec(Math.max(0, Math.ceil((deadline - getServerNow()) / 1000)));
    tick();
    const id = window.setInterval(tick, 200);
    return () => window.clearInterval(id);
  }, [deadline, getServerNow]);

  return sec;
}

function byStandings(players: PlayerPublic[]): PlayerPublic[] {
  return [...players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

export function TvScreen({
  room,
  code,
  status,
  error,
  getServerNow,
  shakingLabel,
  shakeBeat,
  snatchBanner,
  onGoHome,
}: TvScreenProps) {
  const deadline =
    room?.phase === "round" || room?.phase === "peel"
      ? room.deadline
      : room?.phase === "reveal"
        ? (room.snatchDeadline ?? room.deadline)
        : null;
  const secondsLeft = useCountdownSec(deadline, getServerNow);
  const sheet = useSheetZoom();

  /* ---- Joining, or a table that cannot be found ------------------------------ */

  if (!room) {
    const connecting = !error && status !== "closed";
    return (
      <div className="tv-root" style={sheet}>
        <div className="tv-status">
          <div className="paper-card tv-status__card">
            <BrandLockup size="tv" />
            <h1 className="tv-status__title">
              {connecting ? "Joining the table…" : "This table isn't here"}
            </h1>
            <p className="tv-status__text">
              {connecting
                ? `Looking for table ${code}.`
                : (error ?? "Check the code on the host's phone and try again.")}
            </p>
            {connecting ? null : (
              <button type="button" className="paper-button tone-pine" onClick={onGoHome}>
                <Icon name="back" size={22} />
                Back to the start
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const here = typeof window !== "undefined" ? window.location : null;
  const joinUrl = here ? `${here.protocol}//${here.host}/r/${code}` : `https://peel-and-steal.netlify.app/r/${code}`;
  const deck = DECK_LIST.find((d) => d.id === room.deck) ?? DECK_LIST[0];
  const byId = new Map(room.players.map((p) => [p.id, p]));
  const standings = byStandings(room.players);
  const reveal = room.reveal;
  const owner = reveal?.ownerId ? (byId.get(reveal.ownerId) ?? null) : null;
  const snatcher = reveal?.snatchedBy ? (byId.get(reveal.snatchedBy) ?? null) : null;
  const inPlay = room.phase !== "lobby" && room.round > 0;
  const crowded = room.players.length > 4;
  const face = crowded ? 44 : 60;
  const tileFace = crowded ? 96 : 128;

  const firstOwner = reveal?.originalOwnerId ? (byId.get(reveal.originalOwnerId) ?? null) : null;
  let outcome = "";
  if (reveal) {
    if (snatcher) {
      outcome = `${snatcher.name} snatched it from ${firstOwner?.name ?? "the owner"}!`;
    } else if (reveal.cursePassedTo && owner) {
      outcome = `${firstOwner?.name ?? "Someone"} stamped the curse onto ${owner.name}!`;
    } else if (!owner) {
      outcome = "Nobody bid, so the raccoon ran off with it.";
    } else if (reveal.ownerReason === "dumped") {
      outcome = `Nobody bid. It landed on ${owner.name}'s shelf for free.`;
    } else if (reveal.ownerReason === "race") {
      outcome = `${owner.name} tore it first and pays ${ribbonsText(reveal.price)}.`;
    } else {
      outcome = `${owner.name} won it for ${ribbonsText(reveal.price)}.`;
    }
  }

  const contenderNames = joinNames(room.contenders.map((id) => byId.get(id)?.name ?? "Someone"));
  const winners = standings.filter((p) => p.score === standings[0]?.score);
  const winnerLine =
    winners.length === 0
      ? "What a table!"
      : winners.length === 1
        ? `${winners[0].name} has the richest shelf!`
        : `${joinNames(winners.map((p) => p.name))} share the crown!`;

  return (
    <div className="tv-root" style={sheet}>
      {room.phase === "end" ? <ConfettiCanvas burstKey={`tv-end-${room.code}`} count={220} /> : null}

      <header className="tv-header">
        <BrandLockup size="tv" />
        <div className="tv-header__facts">
          <span className="chip-pill chip-pill--code">Table {room.code}</span>
          <span className="postmark-stamp">{room.postmark}</span>
          {inPlay ? (
            <span className="round-pill">
              Box {room.round} of {room.totalRounds}
            </span>
          ) : (
            <span className="chip-pill">Deck: {deck.name}</span>
          )}
          {secondsLeft !== null ? (
            <span className={`timer-pill${secondsLeft <= 5 ? " is-urgent" : ""}`}>
              {formatClock(secondsLeft)}
            </span>
          ) : null}
          <SoundToggle />
        </div>
      </header>

      {/* ============================ LOBBY ============================ */}
      {room.phase === "lobby" && (
        <main className="tv-shell">
          <section className="tv-column">
            <div className="paper-card tv-invite">
              <h1 className="tv-title">Join the table</h1>
              <div className="tv-invite__code">{room.code}</div>
              <QrCode value={joinUrl} size={228} />
              <p className="tv-text">Scan it, or type the code on your phone.</p>
            </div>
          </section>

          <section className="tv-column">
            <h2 className="tv-heading">At the table · {room.players.length} of 8</h2>
            <div className={`tv-roster${crowded ? " is-crowded" : ""}`}>
              {room.players.map((p) => (
                <div key={p.id} className="tv-tile">
                  <PlayerAvatar id={p.avatar} name={p.name} size={tileFace} />
                  <span className="tv-tile__name">{p.name}</span>
                  <span className="tv-tile__badges">
                    {p.isHost ? <span className="badge-tag badge-tag--gold">Host</span> : null}
                    {p.isBot ? <span className="badge-tag badge-tag--cobalt">Bot</span> : null}
                  </span>
                </div>
              ))}
            </div>

            {/* A full table takes the room; the rules are on every phone. */}
            {crowded ? null : (
              <div className="tv-rules">
                <ArtImage kind="scene" id="mascot-hello" alt="" className="tv-rules__mascot" />
                <div>
                  <h2 className="tv-heading">How to play</h2>
                  <ol className="tv-rules__list">
                    {RULES.map((rule) => (
                      <li key={rule}>{rule}</li>
                    ))}
                  </ol>
                </div>
              </div>
            )}
          </section>
        </main>
      )}

      {/* ============================ ROUND ============================ */}
      {room.phase === "round" && (
        <main className="tv-shell">
          <section className="tv-column">
            <BlindBox
              mode="sealed"
              size="tv"
              inert
              seriesColor={room.boxClue?.seriesColor ?? "vermilion"}
              seriesLabel={room.boxClue?.seriesLabel}
              postmark={room.postmark}
              clue={room.boxClue}
              shaking={Boolean(shakingLabel)}
              shakeLabel={shakingLabel}
              shakeLevel={shakeBeat?.nth ?? 1}
            />
          </section>

          <section className="tv-column">
            <h1 className="tv-headline">Shake it. Bid on your phone.</h1>
            <p className="tv-text">
              Heavy boxes hide the best gifts, or a curse. Each shake whispers a hint to the one
              who shook it. The dots show who listened, never what they heard.
              {" "}{room.lockedIds.length} of {room.players.length} bids locked.
            </p>
            <div className={`tv-roster${crowded ? " is-crowded" : ""}`}>
              {room.players.map((p) => {
                const picked = room.lockedIds.includes(p.id);
                const shakingNow = shakeBeat?.playerId === p.id;
                return (
                  <div
                    key={p.id}
                    className={`tv-tile${shakingNow ? ` is-shaking shake-lv-${Math.min(3, shakeBeat.nth)}` : ""}`}
                  >
                    <PlayerAvatar id={p.avatar} name={p.name} size={tileFace} />
                    <span className="tv-tile__name">{p.name}</span>
                    <ShakeDots count={room.shakeCounts?.[p.id] ?? 0} className="shake-dots--tv" />
                    <span className="tv-text">{ribbonsText(p.ribbons)}</span>
                    <span className={`badge-tag ${picked ? "badge-tag--pine" : "badge-tag--muted"}`}>
                      {picked ? "Locked" : "Thinking…"}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        </main>
      )}

      {/* ============================ PEEL ============================ */}
      {room.phase === "peel" && (
        <main className="tv-shell">
          <section className="tv-column">
            <BlindBox
              mode="sealed"
              size="tv"
              inert
              seriesColor={room.boxClue?.seriesColor ?? "vermilion"}
              seriesLabel={room.boxClue?.seriesLabel}
              postmark={room.postmark}
              clue={room.boxClue}
            />
          </section>
          <section className="tv-column">
            {room.contenders.length === 0 ? (
              <>
                <h1 className="tv-headline">Nobody bid</h1>
                <p className="tv-text">The raccoon is sneaking off with it…</p>
              </>
            ) : room.contenders.length > 1 ? (
              <>
                <h1 className="tv-headline">Tear race!</h1>
                <p className="tv-text">
                  {contenderNames} tied at {room.topBid}. First to tear it open keeps it.
                </p>
              </>
            ) : (
              <>
                {/* Who won stays secret until the bids turn over. */}
                <h1 className="tv-headline">The winner is tearing it open…</h1>
                <p className="tv-text">Who bid the most? Watch the bids turn over.</p>
              </>
            )}
          </section>
        </main>
      )}

      {/* ============================ REVEAL ============================ */}
      {room.phase === "reveal" && reveal && (
        <main className="tv-shell">
          <section className="tv-column">
            <BlindBox
              mode="open"
              size="tv"
              gift={reveal.gift}
              seriesColor={reveal.gift.seriesColor}
              seriesLabel={reveal.gift.seriesLabel}
              postmark={room.postmark}
              snatchedByName={snatcher?.name ?? null}
            />
          </section>

          <section className="tv-column">
            <div
              className="tv-outcome reveal-late"
              // Who won is told once the last bid has turned over.
              style={{ animationDelay: `${showdownTimes(reveal.bids, room.players.map((p) => p.id)).endMs + 250}ms` }}
            >
              {!crowded && (snatcher || snatchBanner) ? (
                <ArtImage kind="scene" id="mascot-sneak" alt="" className="tv-outcome__mascot" />
              ) : null}
              <h1 className="tv-headline">{outcome}</h1>
            </div>

            {/* A full table needs the room for its bids. */}
            {!crowded ? <SeriesStrip room={room} size="tv" /> : null}

            {/* One table says who bid what and what that did to the scores. */}
            <TvRevealList key={room.round} room={room} reveal={reveal} crowded={crowded} face={face} />
          </section>
        </main>
      )}

      {/* ============================ END ============================ */}
      {room.phase === "end" && (
        <main className="tv-shell">
          <section className="tv-column">
            <div className="paper-card tv-winner">
              <ArtImage kind="scene" id="mascot-cheer" alt="" className="tv-winner__mascot" />
              <div className="tv-winner__text">
                <h1 className="tv-headline">{winnerLine}</h1>
                <div className="tv-winner__figures">
                  {winners.length > 0 ? (
                    winners.map((p) => (
                      <div key={p.id} className="tv-winner__figure">
                        <PlayerAvatar id={p.avatar} name={p.name} size={96} />
                        <span className="tv-text">{pointsText(p.score)}</span>
                      </div>
                    ))
                  ) : (
                    <p className="tv-text">Nobody scored, everybody laughed.</p>
                  )}
                </div>
              </div>
            </div>

            {room.awards.length > 0 ? (
              <div className="tv-awards">
                {room.awards.map((award) => {
                  const names = joinNames(
                    award.playerIds.map((id) => byId.get(id)?.name ?? "").filter(Boolean),
                  );
                  return (
                    <div key={award.id} className={`paper-button tv-award tone-${AWARD_TONE[award.id]}`}>
                      <span className="tv-award__title">{award.title}</span>
                      <span className="tv-award__names">{names || "—"}</span>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </section>

          <section className="tv-column">
            <div className="paper-card tv-list">
              <h2 className="tv-heading">What everyone took home</h2>
              <ul className={`tv-shelves${crowded ? " is-crowded" : ""}`}>
                {standings.map((p) => (
                  <li key={p.id} className="tv-shelf">
                    <div className="tv-shelf__who">
                      <span className="tv-shelf__rank">{rankOf(standings, p)}</span>
                      <PlayerAvatar id={p.avatar} name={p.name} size={crowded ? 52 : 64} />
                      <span className="tv-shelf__name">
                        {p.name}
                        <span className="tv-shelf__points">
                          {pointsText(p.score)} · {ribbonsText(p.ribbons)} kept
                        </span>
                      </span>
                    </div>
                    <div className="tv-shelf__gifts">
                      {p.shelf.length === 0 ? (
                        <span className="tv-text">Nothing</span>
                      ) : (
                        p.shelf.map((gift) => (
                          <AssetArt key={gift.id} kind="gift" id={gift.id} alt={gift.name} />
                        ))
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </main>
      )}
    </div>
  );
}

export default TvScreen;
