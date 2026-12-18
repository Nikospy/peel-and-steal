import {
  RARITY_VALUE,
  type GiftItem,
  type PlayerPublic,
  type RoomSnapshot,
} from "../../shared/protocol";

export interface HaulLine {
  gift: GiftItem;
  value: number;
  /** Ribbons this player paid for it. */
  paid: number;
  /** How it reached the shelf, in a few words for the receipt. */
  how: string;
}

export interface Haul {
  lines: HaulLine[];
  ribbons: number;
  total: number;
}

/** One player's receipt: every gift with its worth and what it cost them. */
export function haulOf(room: RoomSnapshot, player: PlayerPublic): Haul {
  const lines = player.shelf.map((gift): HaulLine => {
    const round = room.history.find((r) => r.gift.id === gift.id);
    let paid = 0;
    let how = "kept";
    if (round) {
      if (round.snatchedBy === player.id) {
        paid = round.snatchCost;
        how = "snatched";
      } else if (round.cursePassedTo === player.id) {
        how = "stamped on you";
      } else if (round.originalOwnerId === player.id) {
        paid = round.price;
        how =
          round.ownerReason === "dumped"
            ? "landed for free"
            : round.ownerReason === "race"
              ? "won the tear race"
              : "won the bid";
      }
    }
    return { gift, value: RARITY_VALUE[gift.rarity], paid, how };
  });
  return { lines, ribbons: player.ribbons, total: player.score };
}

export function signed(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}

export function ribbonsText(n: number): string {
  return `${n} ${n === 1 ? "ribbon" : "ribbons"}`;
}

export function pointsText(n: number): string {
  return `${n} ${Math.abs(n) === 1 ? "point" : "points"}`;
}

/** Standard competition ranking: equal scores share a place (1, 1, 3). */
export function rankOf(players: readonly PlayerPublic[], player: PlayerPublic): number {
  return 1 + players.filter((p) => p.score > player.score).length;
}
