import { useState } from "react";
import {
  DECK_LIST,
  MAX_BOTS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  type DeckId,
  type RoomSnapshot,
} from "../../shared/protocol";
import { GameBasics } from "../components/GameBasics";
import { soundEngine } from "../audio/sound-engine";
import { BrandHeader } from "../components/BrandHeader";
import { Icon } from "../components/Icon";
import { PlayerAvatar } from "../components/PlayerAvatar";
import { QrCode } from "../components/QrCode";

export interface LobbyScreenProps {
  room: RoomSnapshot;
  youId: string;
  onSelectDeck: (deck: DeckId) => void;
  onAddBot: () => void;
  onRemoveBot: (botId?: string) => void;
  onRemovePlayer: (playerId: string) => void;
  onEditProfile: () => void;
  onStart: () => void;
  onLeave: () => void;
  onCopyLink: (url: string) => void;
  onOpenTv: (code: string) => void;
}

export function LobbyScreen({
  room,
  youId,
  onSelectDeck,
  onAddBot,
  onRemoveBot,
  onRemovePlayer,
  onEditProfile,
  onStart,
  onLeave,
  onCopyLink,
  onOpenTv,
}: LobbyScreenProps) {
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [tvOpen, setTvOpen] = useState(false);

  const me = room.players.find((p) => p.id === youId) ?? null;
  const isHost = Boolean(me?.isHost);
  const botCount = room.players.filter((p) => p.isBot).length;
  const canAddBot = isHost && botCount < MAX_BOTS && room.players.length < MAX_PLAYERS;
  const canStart = isHost && room.players.length >= MIN_PLAYERS;

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://peel-and-steal.netlify.app";
  const joinUrl = `${origin}/r/${room.code}`;
  const tvUrl = `${origin}/tv/${room.code}`;

  return (
    <div className="app-shell lobby-shell">
      <BrandHeader />

      <main className="screen-body lobby-body">
        {/* Invite: code, QR, link */}
        <section className="paper-card invite-card" aria-label="Invite your table">
          <div className="invite-card__top">
            <h2 className="section-title">Invite your table</h2>
            <span className="postmark-stamp">{room.postmark}</span>
          </div>
          <div className="invite-card__row">
            <span className="invite-card__code">{room.code}</span>
            <div className="invite-card__qr">
              <QrCode value={joinUrl} size={132} />
            </div>
          </div>
          <button
            type="button"
            className="paper-button tone-paper invite-card__copy"
            onClick={() => {
              soundEngine.play("tap");
              onCopyLink(joinUrl);
            }}
          >
            <Icon name="copy" size={18} />
            Copy invite link
          </button>
        </section>

        {/* Players */}
        <section className="paper-card roster-card" aria-label="Players at the table">
          <h2 className="section-title">
            Players · {room.players.length} of {MAX_PLAYERS}
          </h2>
          <ul className="roster-list">
            {room.players.map((p) => {
              const isSelf = p.id === youId;
              const confirming = confirmRemoveId === p.id;
              return (
                <li key={p.id} className="roster-row">
                  <PlayerAvatar id={p.avatar} name={p.name} size={72} />
                  <div className="roster-row__meta">
                    <span className="roster-row__name">
                      {p.name}
                      {isSelf && p.name.toLowerCase() !== "you" ? " (you)" : ""}
                    </span>
                    <div className="roster-row__badges">
                      {p.isHost && <span className="badge-tag badge-tag--gold">Host</span>}
                      {p.isBot && <span className="badge-tag badge-tag--cobalt">Bot</span>}
                      {!p.connected && !p.isBot && (
                        <span className="badge-tag badge-tag--muted">Offline</span>
                      )}
                    </div>
                  </div>

                  <div className="roster-row__actions">
                    {isSelf && (
                      <button
                        type="button"
                        className="icon-remove-btn"
                        aria-label="Edit your name and figurine"
                        onClick={() => {
                          soundEngine.play("tap");
                          onEditProfile();
                        }}
                      >
                        <Icon name="edit" size={15} />
                      </button>
                    )}

                    {isHost && !isSelf && p.isBot && (
                      <button
                        type="button"
                        className="icon-remove-btn"
                        aria-label={`Remove ${p.name}`}
                        onClick={() => {
                          soundEngine.play("tap");
                          onRemoveBot(p.id);
                        }}
                      >
                        <Icon name="close" size={15} />
                      </button>
                    )}

                    {isHost && !isSelf && !p.isBot && (
                      <button
                        type="button"
                        className={confirming ? "chip-btn chip-btn--danger" : "icon-remove-btn"}
                        aria-label={
                          confirming ? `Tap again to remove ${p.name}` : `Remove ${p.name}`
                        }
                        onClick={() => {
                          soundEngine.play("tap");
                          if (confirming) {
                            setConfirmRemoveId(null);
                            onRemovePlayer(p.id);
                          } else {
                            setConfirmRemoveId(p.id);
                          }
                        }}
                      >
                        {confirming ? (
                          <span className="roster-confirm-text">Remove?</span>
                        ) : (
                          <Icon name="close" size={15} />
                        )}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {isHost && room.players.length < MAX_PLAYERS && (
            <div className="roster-add">
              <button
                type="button"
                className="paper-button tone-paper roster-add__btn"
                disabled={!canAddBot}
                onClick={() => {
                  soundEngine.play("tap");
                  onAddBot();
                }}
              >
                <Icon name="plus" size={18} />
                Add a bot
              </button>
              <p className="roster-add__note">Playing alone? Bots fill the table.</p>
            </div>
          )}
        </section>

        <GameBasics />

        {/* Deck picker */}
        <section className="lobby-decks" aria-label="Blind-box deck">
          <div className="section-row">
            <h2 className="section-title">Blind-box deck</h2>
            {!isHost && <span className="badge-tag">Host picks</span>}
          </div>
          <div className="deck-grid">
            {DECK_LIST.map((deck) => {
              const active = room.deck === deck.id;
              return (
                <button
                  key={deck.id}
                  type="button"
                  disabled={!isHost}
                  className={`deck-card${active ? " is-active" : ""}`}
                  aria-pressed={active}
                  onClick={() => {
                    if (!isHost) return;
                    soundEngine.play("tap");
                    onSelectDeck(deck.id);
                  }}
                >
                  <span className="deck-card__name">{deck.name}</span>
                  <span className="deck-card__blurb">{deck.blurb}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* The living-room screen */}
        <section className="paper-card tv-card">
          <button
            type="button"
            className="tv-card__toggle"
            aria-expanded={tvOpen}
            onClick={() => {
              soundEngine.play("tap");
              setTvOpen((v) => !v);
            }}
          >
            <span className="tv-card__icon">
              <Icon name="tv" size={19} />
            </span>
            <span className="tv-card__title">Put the table on a big screen</span>
            <Icon
              name="chevronRight"
              size={18}
              className={`tv-card__chevron${tvOpen ? " is-open" : ""}`}
            />
          </button>
          {tvOpen && (
            <div className="tv-card__body">
              <p className="tv-card__text">
                Open this address on the TV:
                <br />
                <code className="inline-code">{tvUrl}</code>
              </p>
              <button
                type="button"
                className="paper-button tone-pine tv-card__open"
                onClick={() => {
                  soundEngine.play("tap");
                  onOpenTv(room.code);
                }}
              >
                Open the TV screen
              </button>
            </div>
          )}
        </section>
      </main>

      <footer className="screen-footer">
        {isHost ? (
          <>
            <button
              type="button"
              className="btn-craft btn-craft--vermilion btn-craft--block"
              disabled={!canStart}
              onClick={() => {
                soundEngine.play("tap");
                onStart();
              }}
            >
              Start unboxing
            </button>
            {!canStart && (
              <p className="lobby-foot-note">You need one more player, or a bot.</p>
            )}
          </>
        ) : (
          <button type="button" className="btn-craft btn-craft--paper btn-craft--block" disabled>
            Waiting for the host…
          </button>
        )}

        <div className="footer-secondary">
          <button
            type="button"
            className="text-link"
            onClick={() => {
              soundEngine.play("tap");
              onLeave();
            }}
          >
            Leave the table
          </button>
        </div>
      </footer>
    </div>
  );
}

export default LobbyScreen;
