import { getStore } from "@netlify/blobs";
import {
  ROOM_TTL_MS,
  type AvatarId,
  type DeckId,
  type GiftItem,
  type OwnerReason,
  type ShakeSound,
  type RoomPhase,
  type RoundReveal,
} from "../shared/protocol";

export interface SerializedPlayer {
  id: string;
  token: string;
  name: string;
  avatar: AvatarId;
  isHost: boolean;
  isBot: boolean;
  botPersonaIndex: number | null;
  /** Absent in rooms saved before ribbon bidding; read as a full purse. */
  ribbons?: number;
  snatchesLeft: number;
  shelfIds: string[];
}

export interface SerializedRoom {
  code: string;
  hostKey: string;
  postmark: string;
  phase: RoomPhase;
  deck: DeckId;
  createdAt: number;
  updatedAt: number;
  round: number;
  deckGiftIds: string[];
  players: SerializedPlayer[];
  bids?: Record<string, number>;
  outcome?: {
    contenders: string[];
    topBid: number;
    reason: OwnerReason;
  } | null;
  /** The drawn weight of the box on the table; absent in rooms saved before tells existed. */
  boxWeight?: number | null;
  /** What each seat heard when shaking this round's box. */
  shakes?: Record<string, ShakeSound[]>;
  shakesShown?: Record<string, number>;
  peeledIds: string[];
  reveal: RoundReveal | null;
  history: RoundReveal[];
  deadline: number | null;
  snatchDeadline: number | null;
  /** Tokens of players the host removed; absent in rooms saved before it existed. */
  removedTokens?: string[];
}

export interface RoomStorage {
  mode: "netlify-blobs" | "memory";
  load(code: string): Promise<SerializedRoom | null>;
  save(code: string, data: SerializedRoom): Promise<void>;
  delete(code: string): Promise<void>;
}

interface MemoryRecord {
  data: SerializedRoom;
  expiresAt: number;
}

export function createMemoryStorage(nowFn: () => number = Date.now): RoomStorage {
  const map = new Map<string, MemoryRecord>();
  return {
    mode: "memory",
    async load(code: string): Promise<SerializedRoom | null> {
      const rec = map.get(code);
      if (!rec) return null;
      if (rec.expiresAt <= nowFn()) {
        map.delete(code);
        return null;
      }
      return structuredClone(rec.data);
    },
    async save(code: string, data: SerializedRoom): Promise<void> {
      map.set(code, {
        data: structuredClone(data),
        expiresAt: nowFn() + ROOM_TTL_MS,
      });
    },
    async delete(code: string): Promise<void> {
      map.delete(code);
    },
  };
}

export function createBlobsStorage(nowFn: () => number = Date.now): RoomStorage {
  const store = getStore({
    name: "peel-and-steal-rooms",
    consistency: "strong",
  });

  return {
    mode: "netlify-blobs",
    async load(code: string): Promise<SerializedRoom | null> {
      try {
        const result = await store.getWithMetadata(code, { type: "json" });
        if (!result || !result.data) return null;
        const expiresAt =
          typeof result.metadata?.expiresAt === "number"
            ? result.metadata.expiresAt
            : null;
        if (expiresAt !== null && expiresAt <= nowFn()) {
          await store.delete(code).catch(() => {});
          return null;
        }
        return result.data as SerializedRoom;
      } catch {
        return null;
      }
    },
    async save(code: string, data: SerializedRoom): Promise<void> {
      try {
        await store.setJSON(code, data, {
          metadata: { expiresAt: nowFn() + ROOM_TTL_MS },
        });
      } catch {
        // Best-effort persistence; never crash live game loop
      }
    },
    async delete(code: string): Promise<void> {
      try {
        await store.delete(code);
      } catch {
        // Ignore delete failures
      }
    },
  };
}

export function createDefaultStorage(nowFn: () => number = Date.now): RoomStorage {
  const hasBlobsEnv = Boolean(
    process.env.NETLIFY_BLOBS_CONTEXT ||
      (process.env.NETLIFY_SITE_ID && process.env.NETLIFY_AUTH_TOKEN),
  );
  if (!hasBlobsEnv) {
    return createMemoryStorage(nowFn);
  }
  try {
    return createBlobsStorage(nowFn);
  } catch {
    return createMemoryStorage(nowFn);
  }
}

export type { GiftItem };
