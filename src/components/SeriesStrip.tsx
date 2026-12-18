import { RARITY_LABEL, type RoomSnapshot } from "../../shared/protocol";
import { ArtImage } from "../art/AssetArt";

/**
 * Tonight's series, the way the back of a blind box shows it: one slot per
 * box. Opened boxes show what came out (a chase gets a gold ring, a curse a
 * plum one), the box on the table is marked, the rest are question marks.
 * It never tells more than the table already knows.
 */
export function SeriesStrip({
  room,
  size = "phone",
}: {
  room: RoomSnapshot;
  size?: "phone" | "tv";
}) {
  const total = room.totalRounds;
  const opened = room.history.slice(0, total);
  const chaseFound = opened.filter((r) => r.gift.rarity === "chase").length;
  const curseFound = opened.filter((r) => r.gift.rarity === "cursed").length;

  let caption: string;
  if (opened.length >= total) {
    caption = "Series complete";
  } else if (chaseFound === 0 && curseFound === 0) {
    caption = "A secret chase and a curse hide in here";
  } else if (chaseFound === 0) {
    caption = "The secret chase is still out there";
  } else if (curseFound === 0) {
    caption = "A curse is still hiding";
  } else {
    caption = "Chase and curse found. More may hide";
  }

  return (
    <section className={`series-strip series-strip--${size}`} aria-label="Tonight's series">
      <p className="series-strip__head">
        <span className="series-strip__title">Tonight&rsquo;s series</span>
        <span className="series-strip__count">
          {opened.length}/{total}
        </span>
        <span className="series-strip__caption">{caption}</span>
      </p>
      <ol className="series-strip__slots">
        {Array.from({ length: total }, (_, i) => {
          const round = opened[i];
          const isCurrent = !round && i + 1 === room.round && room.phase !== "end";
          if (round) {
            return (
              <li
                key={i}
                className={`series-slot is-open rarity-${round.gift.rarity}`}
                title={`${round.gift.name} · ${RARITY_LABEL[round.gift.rarity]}`}
              >
                <ArtImage kind="gift" id={round.gift.id} alt={round.gift.name} size={256} />
              </li>
            );
          }
          return (
            <li key={i} className={`series-slot ${isCurrent ? "is-current" : "is-sealed"}`}>
              <span aria-hidden="true">{isCurrent ? "•" : "?"}</span>
              <span className="sr-only">{isCurrent ? "On the table" : "Still sealed"}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
