export const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 4;
export const MAX_PLAYERS = 8;
export const MIN_PLAYERS = 2;
export const MAX_BOTS = 3;
export const MAX_NAME_LENGTH = 16;
export const TOTAL_ROUNDS = 8;
/** Each player's one stamp per game: snatch a good gift or pass on a cursed one. */
export const INITIAL_SNATCHES = 1;

/** Ribbons are the bidding money. Every ribbon still in hand is worth 1 point at the end. */
export const STARTING_RIBBONS = 10;
export const MAX_BID = 5;

/** What a gift is worth on a shelf at the end of the game. */
export const RARITY_VALUE: Record<GiftRarity, number> = {
  cozy: 3,
  rare: 5,
  chase: 10,
  cursed: -5,
};

/** What one shake of a sealed box sounds like to the player who shook it. */
/**
 * What one shake sounds like. A plain shake is a rustle (light, soft), a clunk
 * (hard, solid) or a thud (heavy, dull); a sparkle or a groan is the rare tell.
 * "rattle" is the plain shake of rooms saved before the three kinds existed.
 */
export type ShakeSound = "rustle" | "clunk" | "thud" | "sparkle" | "groan" | "rattle";

export const ROUND_DURATION_MS = 22_000;
export const ALL_PICKED_SHORTEN_MS = 3_000;
/** The tear race between tied top bidders, or the winner opening their box. */
export const PEEL_DURATION_MS = 3_500;
/** The stamp window; it opens with the box, and the first second belongs to the light. */
export const SNATCH_WINDOW_MS = 5_500;
/** After the stamp window, the reveal moves on by itself after this long. */
export const REVEAL_READ_MS = 12_000;
/** A host whose connection drops keeps the seat this long before it passes on. */
export const HOST_GRACE_MS = 20_000;
export const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
/** A seat left in the lobby by a closed socket is freed after this long. */
export const LOBBY_GHOST_MS = 60_000;

/**
 * WebSocket close codes the server sends on purpose. The client stops
 * reconnecting on every one of them.
 */
export const CLOSE_REMOVED = 4403;
export const CLOSE_ROOM_NOT_FOUND = 4404;
export const CLOSE_REPLACED = 4409;
export const CLOSE_EXPIRED = 4410;

export type RoomPhase = "lobby" | "round" | "peel" | "reveal" | "end";

export type DeckId = "mix" | "cozy" | "chaos" | "treats";

export type GiftRarity = "cozy" | "rare" | "chase" | "cursed";

export const RARITY_LABEL: Record<GiftRarity, string> = {
  cozy: "Common",
  rare: "Rare",
  chase: "Secret chase",
  cursed: "Cursed",
};

export type SeriesColor = "vermilion" | "pine" | "cobalt" | "plum";

export type AvatarId =
  | "mochi-cat"
  | "ceramic-frog"
  | "matcha-bear"
  | "tin-robot"
  | "puffer-fox"
  | "cloud-bunny"
  | "yuzu-duck"
  | "bonsai-ghost";

export const AVATAR_IDS: readonly AvatarId[] = [
  "mochi-cat",
  "ceramic-frog",
  "matcha-bear",
  "tin-robot",
  "puffer-fox",
  "cloud-bunny",
  "yuzu-duck",
  "bonsai-ghost",
] as const;

export interface AvatarMeta {
  id: AvatarId;
  label: string;
  accent: string;
  tagline: string;
}

export const AVATAR_LIST: readonly AvatarMeta[] = [
  { id: "mochi-cat", label: "Mochi Cat", accent: "#D6422F", tagline: "Soft but ruthless" },
  { id: "ceramic-frog", label: "Frog Bowl", accent: "#1E5641", tagline: "Cozy connoisseur" },
  { id: "matcha-bear", label: "Matcha Bear", accent: "#5C7A4A", tagline: "Warm vibes only" },
  { id: "tin-robot", label: "Tin Robot", accent: "#234B8E", tagline: "Gadget gremlin" },
  { id: "puffer-fox", label: "Puffer Fox", accent: "#C96A2B", tagline: "Born to snatch" },
  { id: "cloud-bunny", label: "Cloud Bunny", accent: "#6B2D5C", tagline: "Sweet poker face" },
  { id: "yuzu-duck", label: "Yuzu Duck", accent: "#D49424", tagline: "Bougie taste" },
  { id: "bonsai-ghost", label: "Bonsai Boo", accent: "#3B6B6B", tagline: "Mysterious aura" },
] as const;

export interface DeckMeta {
  id: DeckId;
  name: string;
  blurb: string;
  stampColor: SeriesColor;
}

export const DECK_LIST: readonly DeckMeta[] = [
  { id: "mix", name: "Everything Mix", blurb: "Best of all 36 collectibles", stampColor: "vermilion" },
  { id: "cozy", name: "Cozy & Craft", blurb: "Warm rituals & home charms", stampColor: "pine" },
  { id: "chaos", name: "Weird Tech", blurb: "Clicky gadgets & desk chaos", stampColor: "cobalt" },
  { id: "treats", name: "Treat Yourself", blurb: "Little luxuries & gourmet finds", stampColor: "plum" },
] as const;

export interface GiftClue {
  seriesColor: SeriesColor;
  seriesLabel: string;
  /** The sealed box's weight, e.g. "2.4 lb": heavier boxes hold better gifts (or a curse). */
  weight: string;
  weightLb: number;
  rattle: string;
  clue: string;
  boxNumber: number;
}

export interface GiftItem {
  id: string;
  name: string;
  deck: Exclude<DeckId, "mix">;
  rarity: GiftRarity;
  seriesColor: SeriesColor;
  seriesLabel: string;
  weight: string;
  rattle: string;
  clue: string;
  tagLine: string;
}

export interface PlayerPublic {
  id: string;
  name: string;
  avatar: AvatarId;
  connected: boolean;
  isHost: boolean;
  isBot: boolean;
  /** Shelf value plus ribbons in hand: the number that wins the game. */
  score: number;
  ribbons: number;
  snatchesLeft: number;
  shelf: GiftItem[];
}

/**
 * How the box found its owner: one top bid ("won"), the first to tear among
 * tied top bids ("race"), or nobody bid and the raccoon ran off with it
 * ("unclaimed", no owner). "dumped" (onto the emptiest shelf) only appears in
 * games saved by an older build.
 */
export type OwnerReason = "won" | "race" | "dumped" | "unclaimed";

export interface RoundReveal {
  round: number;
  gift: GiftItem;
  /** Every seat's bid this round; 0 is a pass. */
  bids: Record<string, number>;
  /** The seats that shared the top bid (or the dump target). */
  contenders: string[];
  /** Ribbons the first owner paid. */
  price: number;
  originalOwnerId: string | null;
  ownerId: string | null;
  ownerReason: OwnerReason;
  snatchedBy: string | null;
  /** Ribbons the snatcher paid to the owner. */
  snatchCost: number;
  /** A cursed gift its owner stamped onto someone else. */
  cursePassedTo: string | null;
  /** Change in score this round, per seat. */
  points: Record<string, number>;
  /** How many times each seat shook the box (never what it heard). Missing in older games. */
  shakes?: Record<string, number>;
}

export type AwardId =
  | "bargain_hunter"
  | "big_spender"
  | "smooth_bandit"
  | "hot_potato"
  | "cursed_magnet";

export interface AwardEntry {
  id: AwardId;
  title: string;
  subtitle: string;
  playerIds: string[];
}

export interface RoomSnapshot {
  code: string;
  phase: RoomPhase;
  deck: DeckId;
  postmark: string;
  players: PlayerPublic[];
  round: number;
  totalRounds: number;
  boxClue: GiftClue | null;
  /** Strictly NULL during "round" phase (anti-cheat). Populated in "peel" and "reveal". */
  gift: GiftItem | null;
  deadline: number | null;
  snatchDeadline: number | null;
  /** Seats whose bid is locked in this round (amounts stay secret until the reveal). */
  lockedIds: string[];
  /** In "peel": the seats who may tear the box (more than one is a race). */
  contenders: string[];
  /** In "peel": the top bid the owner will pay. */
  topBid: number;
  peeledIds: string[];
  /** Private to the receiving player only (null for TV). */
  youBid: number | null;
  /** In "round": what this player heard when shaking the box. Private; empty for TV. */
  youShakes: ShakeSound[];
  /** In "round": how many times each seat has shaken the box. Public; what they heard is not. */
  shakeCounts: Record<string, number>;
  reveal: RoundReveal | null;
  history: RoundReveal[];
  awards: AwardEntry[];
}

export type ServerPulse =
  /** `nth`: which of the seat's shakes of this box it was (1 to SHAKES_PER_BOX). */
  | { kind: "shake"; playerId: string; playerName: string; nth: number; ts: number }
  | {
      kind: "snatch";
      byId: string;
      byName: string;
      fromId: string | null;
      fromName: string | null;
      giftName: string;
      ts: number;
    }
  | {
      kind: "curse_passed";
      byId: string;
      byName: string;
      toId: string;
      toName: string;
      giftName: string;
      ts: number;
    }
  | { kind: "host_changed"; newHostId: string; newHostName: string; ts: number };

export type ErrorCode =
  | "room_not_found"
  | "room_full"
  | "started"
  | "removed"
  | "name_taken"
  | "bad_name"
  | "avatar_taken"
  | "not_host"
  | "bad_message"
  | "rate_limited"
  | "invalid_phase"
  | "snatch_unavailable"
  | "bad_bid";

export type ClientMessage =
  | { t: "hello"; name?: string; avatar?: AvatarId; hostKey?: string; token?: string }
  | { t: "watch" }
  | { t: "profile"; name: string; avatar: AvatarId }
  | { t: "deck"; deck: DeckId }
  | { t: "add_bot" }
  | { t: "remove_bot"; player?: string }
  | { t: "remove"; player: string }
  | { t: "start" }
  | { t: "shake" }
  | { t: "bid"; amount: number }
  | { t: "peeled" }
  | { t: "snatch" }
  | { t: "pass_curse"; target: string }
  | { t: "next" }
  | { t: "again" }
  | { t: "leave" }
  | { t: "ping" };

export type ServerMessage =
  | { t: "welcome"; you: string; token: string; room: RoomSnapshot; now: number }
  | { t: "room"; room: RoomSnapshot; now: number }
  | { t: "pulse"; pulse: ServerPulse; now: number }
  | { t: "error"; code: ErrorCode; message: string }
  | { t: "pong"; now: number };

export interface CreateRoomResponse {
  code: string;
  hostKey: string;
  postmark: string;
}

export interface RoomPeekResponse {
  code: string;
  exists: boolean;
  phase: RoomPhase | null;
  players: number;
  botCount: number;
  takenAvatars: AvatarId[];
}

export interface HealthResponse {
  ok: true;
  service: "peel-and-steal";
  runtime: string;
  region: string;
  activeRooms: number;
  activeSockets: number;
  storageMode: "netlify-blobs" | "memory";
  uptimeSec: number;
}
