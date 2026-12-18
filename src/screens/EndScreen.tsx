import { YourNight } from "../components/YourNight";
import { SeriesStrip } from "../components/SeriesStrip";
import { useMemo, useState } from "react";
import {
  RARITY_LABEL,
  type AwardId,
  type PlayerPublic,
  type RoomSnapshot,
} from "../../shared/protocol";
import { AssetArt, ArtImage } from "../art/AssetArt";
import { soundEngine } from "../audio/sound-engine";
import { BrandHeader } from "../components/BrandHeader";
import { ConfettiCanvas } from "../components/ConfettiCanvas";
import { Icon } from "../components/Icon";
import { PlayerAvatar } from "../components/PlayerAvatar";
import { haulOf, pointsText, rankOf, ribbonsText, signed } from "../lib/haul";
import { downloadHaulPdf, shareHaul } from "../lib/pdf-receipt";

export interface EndScreenProps {
  room: RoomSnapshot;
  youId: string;
  onPlayAgain: () => void;
  onLeave: () => void;
  onToast: (msg: string, tone?: "info" | "success" | "alert") => void;
}

const AWARD_TONE: Record<AwardId, string> = {
  bargain_hunter: "gold",
  big_spender: "pine",
  smooth_bandit: "cobalt",
  hot_potato: "plum",
  cursed_magnet: "fox",
};

export function EndScreen({
  room,
  youId,
  onPlayAgain,
  onLeave,
  onToast,
}: EndScreenProps) {
  const [printingPdf, setPrintingPdf] = useState(false);
  const [sharing, setSharing] = useState(false);

  const playerById = useMemo(() => {
    const map = new Map<string, PlayerPublic>();
    for (const p of room.players) map.set(p.id, p);
    return map;
  }, [room.players]);

  const rankedPlayers = useMemo(
    () => [...room.players].sort((a, b) => b.score - a.score),
    [room.players],
  );

  const topScore = rankedPlayers[0]?.score ?? 0;
  const winners = useMemo(
    () => rankedPlayers.filter((p) => p.score === topScore),
    [rankedPlayers, topScore],
  );

  // The receipt is the humans' takeaway; bots never get one.
  const receiptPlayers = useMemo(() => room.players.filter((p) => !p.isBot), [room.players]);

  const youPlayer = playerById.get(youId) ?? null;
  const isHost = Boolean(youPlayer?.isHost);

  const winnerHeadline = useMemo(() => {
    if (winners.length === 0) return "What a table!";
    if (winners.length === 1) {
      return winners[0].id === youId
        ? "You have the richest shelf!"
        : `${winners[0].name} has the richest shelf!`;
    }
    const names = winners.map((w) => w.name);
    const joined =
      names.length === 2
        ? names.join(" and ")
        : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
    return `${joined} share the crown!`;
  }, [winners, youId]);

  const receiptDate = useMemo(
    () =>
      new Date().toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "2-digit",
      }),
    [],
  );

  const handleDownloadPdf = () => {
    if (printingPdf) return;
    setPrintingPdf(true);
    soundEngine.play("tap");
    void (async () => {
      try {
        await downloadHaulPdf(room);
        onToast("Saved peel-and-steal-receipt.pdf", "success");
      } catch {
        onToast("The receipt didn't print. Try Share the haul instead.", "alert");
      } finally {
        setPrintingPdf(false);
      }
    })();
  };

  const handleShare = async () => {
    if (sharing) return;
    setSharing(true);
    soundEngine.play("tap");
    try {
      const result = await shareHaul(room, window.location.origin);
      if (result === "shared") {
        onToast("Shared!", "success");
      } else if (result === "copied") {
        onToast("Copied. Paste it into the group chat.", "success");
      } else if (result === "failed") {
        onToast("Sharing didn't work on this phone.", "alert");
      }
    } finally {
      setSharing(false);
    }
  };

  return (
    <div className="app-shell game-shell end-shell">
      <ConfettiCanvas burstKey={`${room.code}-${room.history.length}`} />

      <BrandHeader
        right={
          <span className="brand-header__tools-end">
            <span className="badge-tag badge-tag--gold">Game over</span>
          </span>
        }
      />

      <main className="screen-body end-body">
        {/* Winner */}
        <section className="paper-card winner-card" aria-label="Winner">
          <ArtImage kind="scene" id="mascot-cheer" alt="" className="winner-mascot" />
          <h1 className="winner-card__title">{winnerHeadline}</h1>
          {winners.length > 0 ? (
            <div className="winner-figures">
              {winners.map((p) => (
                <div key={p.id} className="winner-fig">
                  <PlayerAvatar id={p.avatar} name={p.name} size={winners.length > 1 ? 72 : 104} />
                  <span className="winner-fig__points">{pointsText(p.score)}</span>
                </div>
              ))}
            </div>
          ) : null}
        </section>

        <YourNight room={room} youId={youId} />

        {/* Final standings */}
        <section className="end-section" aria-label="Final standings">
          <h2 className="section-title">Final standings</h2>
          <ol className="standings-list">
            {rankedPlayers.map((player) => {
              const rank = rankOf(rankedPlayers, player);
              const isFirst = rank === 1;
              return (
                <li key={player.id} className={`standings-row${isFirst ? " is-first" : ""}`}>
                  <span className="standings-row__rank">
                    {isFirst ? <Icon name="crown" size={20} /> : rank}
                  </span>
                  <PlayerAvatar id={player.avatar} name={player.name} size={40} />
                  <span className="standings-row__name">
                    {player.name}
                    {player.id === youId && player.name.toLowerCase() !== "you" ? " (you)" : ""}
                  </span>
                  <span className="standings-row__boxes">
                    {player.shelf.length} {player.shelf.length === 1 ? "box" : "boxes"} ·{" "}
                    {ribbonsText(player.ribbons)}
                  </span>
                  <span className="standings-row__points">{pointsText(player.score)}</span>
                </li>
              );
            })}
          </ol>
        </section>

        {/* Table awards */}
        {room.awards.length > 0 ? (
          <section className="end-section" aria-label="Table awards">
            <h2 className="section-title">Table awards</h2>
            <div className="awards-grid">
              {room.awards.map((award) => {
                const tone = AWARD_TONE[award.id] ?? "gold";
                const names = award.playerIds
                  .map((id) => playerById.get(id)?.name)
                  .filter(Boolean)
                  .join(" & ");
                return (
                  <div key={award.id} className={`paper-button tone-${tone} award-strip`}>
                    <span className="award-strip__title">{award.title}</span>
                    <span className="award-strip__names">{names || "The whole table"}</span>
                    <span className="award-strip__sub">{award.subtitle}</span>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        <SeriesStrip room={room} />

        {/* Shelves */}
        <section className="end-section" aria-label="What everyone took home">
          <h2 className="section-title">What everyone took home</h2>
          <div className="shelf-rows">
            {rankedPlayers.map((player) => (
              <div key={player.id} className="shelf-row">
                <div className="shelf-row__who">
                  <PlayerAvatar id={player.avatar} name={player.name} size={40} />
                  <span className="shelf-row__name">{player.name}</span>
                </div>
                {player.shelf.length === 0 ? (
                  <p className="shelf-row__empty">Nothing on the shelf</p>
                ) : (
                  <ul className="shelf-gifts">
                    {player.shelf.map((gift, idx) => (
                      <li key={`${gift.id}-${idx}`} className="shelf-gift">
                        <span className="shelf-gift__thumb">
                          <AssetArt kind="gift" id={gift.id} alt={gift.name} />
                        </span>
                        <span className={`rarity-badge rarity-badge--${gift.rarity}`}>
                          {RARITY_LABEL[gift.rarity]}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* The haul receipt */}
        <section className="end-section" aria-label="Haul receipt">
          <h2 className="section-title">Haul receipt</h2>
          <div className="receipt-paper">
            <div className="receipt-head">
              <p className="receipt-title">PEEL &amp; STEAL · Haul receipt</p>
              <p className="receipt-sub">
                {room.postmark} · {receiptDate} · No. {room.code}
              </p>
            </div>

            <div className="receipt-players">
              {receiptPlayers.map((player) => {
                const haul = haulOf(room, player);
                return (
                  <div key={player.id} className="receipt-player">
                    <p className="receipt-player__name">{player.name}</p>
                    {haul.lines.length === 0 ? (
                      <p className="receipt-secret">Went home with ribbons only.</p>
                    ) : (
                      <ul className="receipt-wishes">
                        {haul.lines.map((line) => (
                          <li key={line.gift.id} className="receipt-wish receipt-line">
                            <span className="receipt-wish__thumb">
                              <AssetArt kind="gift" id={line.gift.id} alt="" />
                            </span>
                            <span className="receipt-wish__name">
                              {line.gift.name}
                              <span className="receipt-line__how">
                                {line.how} · paid {line.paid}
                              </span>
                            </span>
                            <span
                              className={`receipt-line__value${line.value < 0 ? " is-minus" : ""}`}
                            >
                              {signed(line.value)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="receipt-till">
                      <span>Ribbons kept</span>
                      <span>{signed(haul.ribbons)}</span>
                    </p>
                    <p className="receipt-till receipt-till--total">
                      <span>Total</span>
                      <span>{haul.total}</span>
                    </p>
                  </div>
                );
              })}
            </div>

            <hr className="divider-dash" />

            <div className="receipt-barcode" aria-hidden="true" />
            <p className="receipt-foot">Hand-packed on the Netlify server</p>
          </div>

          <div className="btn-row">
            <button
              type="button"
              className="btn-craft btn-craft--pine"
              disabled={printingPdf}
              onClick={handleDownloadPdf}
            >
              <Icon name="download" size={20} />
              {printingPdf ? "Printing…" : "Download the receipt"}
            </button>
            <button
              type="button"
              className="btn-craft btn-craft--gold"
              disabled={sharing}
              onClick={() => void handleShare()}
            >
              <Icon name="share" size={20} />
              {sharing ? "Sharing…" : "Share the haul"}
            </button>
          </div>
        </section>
      </main>

      <footer className="screen-footer">
        {isHost ? (
          <button
            type="button"
            className="btn-craft btn-craft--vermilion btn-craft--block"
            onClick={() => {
              soundEngine.play("tap");
              onPlayAgain();
            }}
          >
            New game, same table
          </button>
        ) : (
          <button type="button" className="btn-craft btn-craft--paper btn-craft--block" disabled>
            The host starts the next game
          </button>
        )}
        <div className="footer-secondary">
          <button type="button" className="text-link" onClick={onLeave}>
            Leave the table
          </button>
        </div>
      </footer>
    </div>
  );
}

export default EndScreen;
