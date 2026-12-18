import { useState } from "react";
import type { AvatarId } from "../../shared/protocol";
import { soundEngine } from "../audio/sound-engine";
import { BlindBox } from "../components/BlindBox";
import { BrandHeader } from "../components/BrandHeader";

export interface HomeScreenProps {
  onPlay: () => void;
  onQuickSolo: () => void;
  quickSoloBusy: boolean;
  savedProfileName: string | null;
  /** The figurine this player picked last time. It is the one that looks out of the box. */
  savedProfileAvatar?: AvatarId | null;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
}

const STEPS = [
  {
    title: "Read the box",
    body: "Heavy boxes hide the best gifts, or a curse. Shake it three times and listen: a sparkle often means a chase, a groan a curse.",
  },
  {
    title: "Bid ribbons",
    body: "You get 10 for the game. Bid 0 to 5 in secret; the highest bid takes the box, ties race to tear it open. If nobody bids, the raccoon runs off with it.",
  },
  {
    title: "Snatch or pass the curse",
    body: "One stamp a game: buy a gift off its owner for their price plus one, or stamp a cursed gift onto someone else.",
  },
  {
    title: "Richest shelf wins",
    body: "Common 3, Rare 5, Secret chase 10, Cursed −5, and every ribbon you kept is a point. Pay less than a gift is worth and you're ahead.",
  },
];

export function HomeScreen({
  onPlay,
  onQuickSolo,
  quickSoloBusy,
  savedProfileName,
  savedProfileAvatar,
  canInstallPwa,
  onInstallPwa,
}: HomeScreenProps) {
  const [showRules, setShowRules] = useState(false);

  return (
    <div className="app-shell home-shell">
      <h1 className="sr-only">Peel &amp; Steal, the holiday blind-box party game</h1>
      <BrandHeader />

      <main className="screen-body home-body">
        <p className="home-subtitle">The holiday blind-box party game</p>

        {savedProfileName ? (
          <p className="chip-pill chip-pill--soft home-welcome">Welcome back, {savedProfileName}</p>
        ) : null}

        <BlindBox mode="hero" heroAvatarId={savedProfileAvatar ?? "mochi-cat"} />

        {showRules ? (
          <section className="paper-card how-to-card" aria-label="How to play">
            <h2 className="how-to-title">How to play</h2>
            <ol className="how-to-list">
              {STEPS.map((step, index) => (
                <li key={step.title} className="how-to-item">
                  <span className="how-to-num" aria-hidden="true">
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="how-to-step">{step.title}</h3>
                    <p className="how-to-text">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        ) : null}
      </main>

      <footer className="screen-footer">
        <button
          type="button"
          className="btn-craft btn-craft--vermilion btn-craft--block"
          onClick={() => {
            soundEngine.play("tap");
            onPlay();
          }}
          disabled={quickSoloBusy}
        >
          Play with friends
        </button>

        <button
          type="button"
          className="btn-craft btn-craft--pine btn-craft--block"
          onClick={() => {
            soundEngine.play("tap");
            onQuickSolo();
          }}
          disabled={quickSoloBusy}
        >
          {quickSoloBusy ? "Setting up the table…" : "Play solo with bots"}
        </button>

        <div className="home-links">
          <button
            type="button"
            className="text-link"
            onClick={() => {
              soundEngine.play("tap");
              setShowRules((open) => !open);
            }}
            aria-expanded={showRules}
          >
            {showRules ? "Hide the rules" : "How to play"}
          </button>
          {canInstallPwa ? (
            <>
              <span className="home-links__dot" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                className="text-link"
                onClick={() => {
                  soundEngine.play("tap");
                  onInstallPwa();
                }}
              >
                Install the game
              </button>
            </>
          ) : null}
        </div>

        <p className="home-foot">2 to 8 players, each on their phone. Put it on the TV for the room.</p>
      </footer>
    </div>
  );
}

export default HomeScreen;
