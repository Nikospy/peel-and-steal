import { RARITY_VALUE, STARTING_RIBBONS, TOTAL_ROUNDS } from "../../shared/protocol";

/* Read while the table fills up: the three things a new player gets wrong.
   Who they play against, how long the ribbons must last, and what counts. */
const BASICS = [
  {
    title: "Everyone plays for their own shelf",
    body: `${TOTAL_ROUNDS} sealed boxes come up, one at a time. The most points at the end wins.`,
  },
  {
    title: `${STARTING_RIBBONS} ribbons for the whole game`,
    body: "Bid them on a box in secret. The top bid takes it and pays. Spent ribbons don't come back.",
  },
  {
    title: "Ribbons you keep are points",
    body: `Gifts count too: Common ${RARITY_VALUE.cozy}, Rare ${RARITY_VALUE.rare}, Secret chase ${RARITY_VALUE.chase}, a curse −${Math.abs(RARITY_VALUE.cursed)}.`,
  },
];

export function GameBasics() {
  return (
    <section className="paper-card how-to-card game-basics" aria-label="How this game works">
      <h2 className="how-to-title">How this game works</h2>
      <ol className="how-to-list">
        {BASICS.map((item, index) => (
          <li key={item.title} className="how-to-item">
            <span className="how-to-num" aria-hidden="true">
              {index + 1}
            </span>
            <div>
              <h3 className="how-to-step">{item.title}</h3>
              <p className="how-to-text">{item.body}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
