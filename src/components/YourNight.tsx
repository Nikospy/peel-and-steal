import { STARTING_RIBBONS, type RoomSnapshot } from "../../shared/protocol";
import { ArtImage } from "../art/AssetArt";
import { closestCallCard, collectorCard, momentCard, type StoryCard } from "../lib/moments";
import { PlayerAvatar } from "./PlayerAvatar";

/**
 * Three story cards about your night, in the swipeable format everyone knows
 * from December's year-in-review recaps: what kind of collector you were, the
 * moment the table will retell, and your closest call.
 */
export function YourNight({ room, youId }: { room: RoomSnapshot; youId: string }) {
  const you = room.players.find((p) => p.id === youId);
  if (!you) return null;
  const night = { players: room.players, history: room.history };
  const collector = collectorCard(night, youId);
  const cards: StoryCard[] = [collector];
  const moment = momentCard(night, youId, collector.giftId);
  if (moment) cards.push(moment);
  const close = closestCallCard(night, youId, STARTING_RIBBONS);
  if (close) cards.push(close);

  return (
    <section className="your-night" aria-label="Your night">
      <h2 className="section-title">Your night</h2>
      <ol className="your-night__cards">
        {cards.map((card, i) => (
          <li key={card.kicker} className={`story-card story-card--${card.tone}`}>
            <span className="story-card__count" aria-hidden="true">
              {i + 1}/{cards.length}
            </span>
            <p className="story-card__kicker">{card.kicker}</p>
            <h3 className="story-card__title">{card.title}</h3>
            <div className="story-card__art">
              {card.giftId ? (
                <ArtImage kind="gift" id={card.giftId} alt="" size={256} />
              ) : (
                <PlayerAvatar id={you.avatar} name={you.name} size={96} />
              )}
            </div>
            <p className="story-card__body">{card.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
