import { randomBytes } from "node:crypto";
import {
  ALL_PICKED_SHORTEN_MS,
  AVATAR_IDS,
  CLOSE_REMOVED,
  CLOSE_REPLACED,
  CLOSE_ROOM_NOT_FOUND,
  INITIAL_SNATCHES,
  HOST_GRACE_MS,
  LOBBY_GHOST_MS,
  MAX_BID,
  MAX_BOTS,
  MAX_NAME_LENGTH,
  MAX_PLAYERS,
  MIN_PLAYERS,
  PEEL_DURATION_MS,
  RARITY_VALUE,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  REVEAL_READ_MS,
  ROUND_DURATION_MS,
  SNATCH_WINDOW_MS,
  STARTING_RIBBONS,
  TOTAL_ROUNDS,
  type AvatarId,
  type ClientMessage,
  type CreateRoomResponse,
  type DeckId,
  type ErrorCode,
  type GiftItem,
  type PlayerPublic,
  type RoomPeekResponse,
  type RoomPhase,
  type RoomSnapshot,
  type RoundReveal,
  type ServerMessage,
  type ServerPulse,
  type ShakeSound,
} from "../shared/protocol";
import { SHAKES_PER_BOX, drawBoxWeight, drawShake, expectedWorth } from "../shared/box-tells";
import {
  BOT_PERSONAS,
  GIFT_BY_ID,
  drawDeckGifts,
  toGiftClue,
} from "./catalog";
import {
  clampBid,
  computeEndgameAwards,
  resolveBids,
  resolveCursePass,
  resolveSnatch,
  scoreOf,
  settleRound,
  snatchCostOf,
  type BidOutcome,
} from "./scoring";
import {
  createMemoryStorage,
  type RoomStorage,
  type SerializedRoom,
} from "./storage";

export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onMessage(handler: (raw: string) => void): void;
  onClose(handler: () => void): void;
}

export class RoomManagerError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "RoomManagerError";
    this.code = code;
  }
}

export interface RoomManagerOptions {
  storage?: RoomStorage;
  nowFn?: () => number;
  rng?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /** Rooms one address may open per hour. Only a development server raises this. */
  createRateLimit?: number;
}

interface InternalPlayer {
  id: string;
  token: string;
  name: string;
  avatar: AvatarId;
  connected: boolean;
  isHost: boolean;
  isBot: boolean;
  botPersonaIndex: number | null;
  ribbons: number;
  snatchesLeft: number;
  shelf: GiftItem[];
  socket: SocketLike | null;
  /** When a human's socket closed; null while connected. Not persisted. */
  disconnectedAt: number | null;
}

interface InternalRoom {
  code: string;
  hostKey: string;
  postmark: string;
  phase: RoomPhase;
  deck: DeckId;
  createdAt: number;
  updatedAt: number;
  round: number;
  deckGifts: GiftItem[];
  players: InternalPlayer[];
  /** Locked bids this round, by seat. */
  bids: Record<string, number>;
  /** Set when the bidding closes; who may tear the box and at what price. */
  outcome: BidOutcome | null;
  /** The drawn weight of this round's box (a noisy tell of what is inside). */
  boxWeight: number | null;
  /** What each seat heard when shaking this round's box, in order. */
  shakes: Record<string, ShakeSound[]>;
  /** How many shakes the table has seen from each seat (a bot's land a moment after it hears them). */
  shakesShown: Record<string, number>;
  /** In tear order: the first contender here owns the box. */
  peeledIds: Set<string>;
  reveal: RoundReveal | null;
  history: RoundReveal[];
  deadline: number | null;
  snatchDeadline: number | null;
  /** Tokens of players the host removed, so a removed device cannot rejoin. */
  removedTokens: Set<string>;
  tvSockets: Set<SocketLike>;
  phaseTimer: unknown | null;
  snatchTimer: unknown | null;
  botTimers: Set<unknown>;
  /** Hands the host seat on when a dropped host does not come back in time. */
  hostTimer: unknown | null;
}

interface SocketSession {
  socket: SocketLike;
  roomCode: string;
  role: "unregistered" | "player" | "tv";
  playerId: string | null;
  msgTimestamps: number[];
  shakeTimestamps: number[];
  waitUntil?: (p: Promise<unknown>) => void;
}

const VALID_DECKS = new Set<DeckId>(["mix", "cozy", "chaos", "treats"]);
const VALID_AVATARS = new Set<AvatarId>(AVATAR_IDS);
const MAX_FRAME_BYTES = 2048;
const CREATE_RATE_LIMIT = 25;
const CREATE_RATE_WINDOW_MS = 60 * 60 * 1000;
const SOCKET_MSG_LIMIT = 30;
const SOCKET_MSG_WINDOW_MS = 1000;
const SHAKE_LIMIT = 3;
const SHAKE_WINDOW_MS = 1000;
const WS_OPEN = 1;
const IDLE_EVICT_MS = 2 * 60 * 60 * 1000;

function randomId(bytes = 8): string {
  return randomBytes(bytes).toString("hex");
}

function sanitizeName(raw: string): string | null {
  // NFKC folds look-alike forms; then drop control characters (Cc) and every
  // invisible format character (Cf: zero-width spaces and joiners, BOM, bidi
  // marks and overrides), so an empty-looking or impersonating name cannot pass.
  const stripped = raw
    .normalize("NFKC")
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  // Count characters as people see them, not UTF-16 units, so an emoji is one.
  const length = [...stripped].length;
  if (length < 1 || length > MAX_NAME_LENGTH) {
    return null;
  }
  return stripped;
}

/** The form two names are compared in when checking that a name is free. */
function nameKey(name: string): string {
  return name.toLocaleLowerCase("en-US");
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

export class RoomManager {
  private readonly rooms = new Map<string, InternalRoom>();
  /** Loads in flight, so two first connections to a cold room share one object. */
  private readonly hydrating = new Map<string, Promise<InternalRoom | null>>();
  private readonly sockets = new Map<SocketLike, SocketSession>();
  private readonly createHistory = new Map<string, number[]>();
  private readonly storage: RoomStorage;
  private readonly nowFn: () => number;
  private readonly rng: () => number;
  private readonly createRateLimit: number;
  private readonly setTimerFn: (fn: () => void, ms: number) => unknown;
  private readonly clearTimerFn: (handle: unknown) => void;

  constructor(options: RoomManagerOptions = {}) {
    this.storage = options.storage ?? createMemoryStorage(options.nowFn);
    this.nowFn = options.nowFn ?? Date.now;
    this.rng = options.rng ?? Math.random;
    this.createRateLimit = options.createRateLimit ?? CREATE_RATE_LIMIT;
    this.setTimerFn = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimerFn =
      options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  }

  getStats(): {
    activeRooms: number;
    activeSockets: number;
    storageMode: "netlify-blobs" | "memory";
  } {
    return {
      activeRooms: this.rooms.size,
      activeSockets: this.sockets.size,
      storageMode: this.storage.mode,
    };
  }

  createRoom(ip: string, postmark = "NORTH POLE HUB"): CreateRoomResponse {
    const now = this.nowFn();
    this.sweepIdle(now);
    const key = ip || "unknown";
    const recent = (this.createHistory.get(key) ?? []).filter(
      (ts) => now - ts < CREATE_RATE_WINDOW_MS,
    );
    if (recent.length >= this.createRateLimit) {
      this.createHistory.set(key, recent);
      throw new RoomManagerError(
        "rate_limited",
        "Too many rooms created recently. Please wait a bit.",
      );
    }
    recent.push(now);
    this.createHistory.set(key, recent);

    let code = "";
    for (let attempt = 0; attempt < 30; attempt += 1) {
      let candidate = "";
      for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
        const idx = Math.floor(this.rng() * ROOM_CODE_ALPHABET.length);
        candidate += ROOM_CODE_ALPHABET[idx]!;
      }
      if (!this.rooms.has(candidate)) {
        code = candidate;
        break;
      }
    }
    if (!code) {
      throw new RoomManagerError("rate_limited", "Unable to allocate room code.");
    }

    const hostKey = randomId(16);
    const cleanPostmark = postmark.trim() || "NORTH POLE HUB";
    const room: InternalRoom = {
      code,
      hostKey,
      postmark: cleanPostmark,
      phase: "lobby",
      deck: "mix",
      createdAt: now,
      updatedAt: now,
      round: 0,
      deckGifts: [],
      players: [],
      bids: {},
      outcome: null,
      boxWeight: null,
      shakes: {},
      shakesShown: {},
      peeledIds: new Set<string>(),
      reveal: null,
      history: [],
      deadline: null,
      snatchDeadline: null,
      removedTokens: new Set<string>(),
      tvSockets: new Set<SocketLike>(),
      phaseTimer: null,
      snatchTimer: null,
      botTimers: new Set<unknown>(),
      hostTimer: null,
    };

    this.rooms.set(code, room);
    void this.persistRoom(room);

    return { code, hostKey, postmark: cleanPostmark };
  }

  /**
   * Drops rooms nobody is connected to and that have been quiet for a while
   * from memory (Blobs keeps them for the 24 h TTL, so they can come back),
   * and forgets old room-creation timestamps.
   */
  private sweepIdle(now: number): void {
    for (const [code, room] of this.rooms) {
      const live =
        room.tvSockets.size > 0 || room.players.some((p) => !p.isBot && p.socket !== null);
      if (!live && now - room.updatedAt > IDLE_EVICT_MS) {
        this.clearRoomTimers(room);
        this.clearHostTimer(room);
        this.rooms.delete(code);
      }
    }
    for (const [key, stamps] of this.createHistory) {
      const recent = stamps.filter((ts) => now - ts < CREATE_RATE_WINDOW_MS);
      if (recent.length === 0) this.createHistory.delete(key);
      else this.createHistory.set(key, recent);
    }
  }

  /** Frees lobby seats whose socket closed more than LOBBY_GHOST_MS ago. */
  private pruneLobbyGhosts(room: InternalRoom): boolean {
    if (room.phase !== "lobby") return false;
    const now = this.nowFn();
    const before = room.players.length;
    room.players = room.players.filter(
      (p) =>
        p.isBot ||
        p.connected ||
        (p.disconnectedAt !== null && now - p.disconnectedAt < LOBBY_GHOST_MS),
    );
    return room.players.length !== before;
  }

  async peekRoom(rawCode: string): Promise<RoomPeekResponse> {
    const code = normalizeCode(rawCode);
    const room = await this.getOrHydrateRoom(code);
    if (room) this.pruneLobbyGhosts(room);
    if (!room) {
      return {
        code,
        exists: false,
        phase: null,
        players: 0,
        botCount: 0,
        takenAvatars: [],
      };
    }

    return {
      code: room.code,
      exists: true,
      phase: room.phase,
      players: room.players.length,
      botCount: room.players.filter((p) => p.isBot).length,
      takenAvatars: room.players.map((p) => p.avatar),
    };
  }

  attachSocket(
    rawCode: string,
    socket: SocketLike,
    waitUntil?: (p: Promise<unknown>) => void,
  ): void {
    const code = normalizeCode(rawCode);

    const session: SocketSession = {
      socket,
      roomCode: code,
      role: "unregistered",
      playerId: null,
      msgTimestamps: [],
      shakeTimestamps: [],
      waitUntil,
    };
    this.sockets.set(socket, session);

    socket.onMessage((raw: string) => {
      void this.handleRawMessage(session, raw);
    });

    socket.onClose(() => {
      this.handleSocketClose(session);
    });
  }

  async flushAll(): Promise<void> {
    const tasks: Promise<void>[] = [];
    for (const room of this.rooms.values()) {
      tasks.push(this.storage.save(room.code, this.serializeRoom(room)));
    }
    await Promise.all(tasks);
  }

  projectRoomForPlayer(room: InternalRoom, playerId: string): RoomSnapshot {
    const player = room.players.find((p) => p.id === playerId) ?? null;
    const base = this.buildBaseSnapshot(room);
    if (!player) return base;

    const youBid = room.phase === "round" ? (room.bids[player.id] ?? null) : null;
    const youShakes = room.phase === "round" ? [...(room.shakes[player.id] ?? [])] : [];
    return { ...base, youBid, youShakes };
  }

  projectRoomForTV(room: InternalRoom): RoomSnapshot {
    return this.buildBaseSnapshot(room);
  }

  private buildBaseSnapshot(room: InternalRoom): RoomSnapshot {
    const currentGift = this.getCurrentGift(room);
    const boxClue =
      currentGift && room.round >= 1 && room.phase !== "lobby" && room.phase !== "end"
        ? toGiftClue(currentGift, room.round, this.boxWeightOf(room, currentGift))
        : null;

    // The gift travels only once the box is open, so no client can read it early.
    const gift = room.phase === "reveal" ? currentGift : null;

    const reveal = room.phase === "reveal" ? room.reveal : null;

    const awards =
      room.phase === "end"
        ? computeEndgameAwards(
            room.players.map((p) => ({ id: p.id, shelf: p.shelf })),
            room.history,
          )
        : [];

    const players: PlayerPublic[] = room.players.map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      connected: p.isBot ? true : p.connected,
      isHost: p.isHost,
      isBot: p.isBot,
      score: scoreOf(p.shelf, p.ribbons),
      ribbons: p.ribbons,
      snatchesLeft: p.snatchesLeft,
      shelf: [...p.shelf],
    }));

    const inPeel = room.phase === "peel" && room.outcome !== null;

    return {
      code: room.code,
      phase: room.phase,
      deck: room.deck,
      postmark: room.postmark,
      players,
      round: room.round,
      totalRounds: TOTAL_ROUNDS,
      boxClue,
      gift,
      deadline: room.deadline,
      snatchDeadline: room.snatchDeadline,
      lockedIds: room.phase === "round" ? Object.keys(room.bids) : [],
      contenders: inPeel ? [...room.outcome!.contenders] : [],
      topBid: inPeel ? room.outcome!.topBid : 0,
      peeledIds: [...room.peeledIds],
      youBid: null,
      youShakes: [],
      shakeCounts: room.phase === "round" ? { ...room.shakesShown } : {},
      reveal,
      history: room.history,
      awards,
    };
  }

  /** The box's weight, drawn once per round (and again for a room saved before weights existed). */
  private boxWeightOf(room: InternalRoom, gift: GiftItem): number {
    if (room.boxWeight === null) room.boxWeight = drawBoxWeight(gift.rarity, this.rng);
    return room.boxWeight;
  }

  /** One more shake of this round's box for a seat: a new sound until the shakes run out. */
  private recordShake(room: InternalRoom, playerId: string): boolean {
    const gift = this.getCurrentGift(room);
    if (!gift) return false;
    const heard = room.shakes[playerId] ?? [];
    if (heard.length >= SHAKES_PER_BOX) return false;
    room.shakes[playerId] = [...heard, drawShake(gift.rarity, this.rng)];
    return true;
  }

  private getCurrentGift(room: InternalRoom): GiftItem | null {
    if (room.round < 1 || room.round > room.deckGifts.length) return null;
    return room.deckGifts[room.round - 1] ?? null;
  }

  private async getOrHydrateRoom(code: string): Promise<InternalRoom | null> {
    const existing = this.rooms.get(code);
    if (existing) return existing;

    // Every client reconnects at the same moment after a restart: share one
    // load, or a later one replaces the room object an earlier hello joined.
    const pending = this.hydrating.get(code);
    if (pending) return pending;

    const load = (async () => {
      try {
        const stored = await this.storage.load(code);
        const raced = this.rooms.get(code);
        if (raced) return raced;
        if (!stored) return null;
        const hydrated = this.deserializeRoom(stored);
        this.rooms.set(code, hydrated);
        this.resumeTimers(hydrated);
        return hydrated;
      } finally {
        this.hydrating.delete(code);
      }
    })();
    this.hydrating.set(code, load);
    return load;
  }

  /**
   * Timers do not survive a restart. A room loaded from storage gets the timer
   * its phase needs for the time that is left, or moves on at once when its
   * deadline already passed, so a game never freezes after a deploy.
   */
  private resumeTimers(room: InternalRoom): void {
    const now = this.nowFn();
    const remaining = (deadline: number | null) => Math.max(0, (deadline ?? now) - now);

    if (room.phase === "round") {
      room.phaseTimer = this.setTimerFn(() => this.transitionToPeel(room), remaining(room.deadline));
    } else if (room.phase === "peel") {
      room.phaseTimer = this.setTimerFn(
        () => this.transitionToReveal(room),
        remaining(room.deadline),
      );
    } else if (room.phase === "reveal") {
      if (room.snatchDeadline !== null && room.snatchDeadline <= now) {
        room.snatchDeadline = null;
      } else if (room.snatchDeadline !== null) {
        room.snatchTimer = this.setTimerFn(
          () => this.closeSnatchWindow(room),
          room.snatchDeadline - now,
        );
      }
      // A room saved before reveals moved on by themselves gets its timer now.
      this.armRevealTimer(room, room.deadline === null ? REVEAL_READ_MS : remaining(room.deadline));
    }
  }

  /** The reveal moves on to the next box by itself, so no table waits forever on its host. */
  private armRevealTimer(room: InternalRoom, delayMs: number): void {
    if (room.phaseTimer !== null) this.clearTimerFn(room.phaseTimer);
    room.deadline = this.nowFn() + delayMs;
    room.phaseTimer = this.setTimerFn(() => {
      room.phaseTimer = null;
      if (room.phase !== "reveal") return;
      if (!room.players.some((p) => !p.isBot && p.connected)) {
        // Nobody is watching: wait, and start the clock again when someone is back.
        room.deadline = null;
        this.broadcastRoom(room);
        this.persistRoom(room);
        return;
      }
      this.advanceFromReveal(room);
    }, delayMs);
  }

  private closeSnatchWindow(room: InternalRoom): void {
    room.snatchTimer = null;
    if (room.phase === "reveal" && room.snatchDeadline !== null) {
      room.snatchDeadline = null;
      this.broadcastRoom(room);
    }
  }

  private serializeRoom(room: InternalRoom): SerializedRoom {
    return {
      code: room.code,
      hostKey: room.hostKey,
      postmark: room.postmark,
      phase: room.phase,
      deck: room.deck,
      createdAt: room.createdAt,
      updatedAt: room.updatedAt,
      round: room.round,
      deckGiftIds: room.deckGifts.map((g) => g.id),
      players: room.players.map((p) => ({
        id: p.id,
        token: p.token,
        name: p.name,
        avatar: p.avatar,
        isHost: p.isHost,
        isBot: p.isBot,
        botPersonaIndex: p.botPersonaIndex,
        ribbons: p.ribbons,
        snatchesLeft: p.snatchesLeft,
        shelfIds: p.shelf.map((g) => g.id),
      })),
      bids: { ...room.bids },
      outcome: room.outcome,
      boxWeight: room.boxWeight,
      shakes: Object.fromEntries(Object.entries(room.shakes).map(([id, list]) => [id, [...list]])),
      shakesShown: { ...room.shakesShown },
      peeledIds: [...room.peeledIds],
      reveal: room.reveal,
      history: [...room.history],
      deadline: room.deadline,
      snatchDeadline: room.snatchDeadline,
      removedTokens: [...room.removedTokens],
    };
  }

  private deserializeRoom(data: SerializedRoom): InternalRoom {
    const deckGifts: GiftItem[] = [];
    for (const id of data.deckGiftIds) {
      const g = GIFT_BY_ID.get(id);
      if (g) deckGifts.push(g);
    }

    const players: InternalPlayer[] = data.players.map((p) => ({
      id: p.id,
      token: p.token,
      name: p.name,
      avatar: p.avatar,
      connected: p.isBot,
      isHost: p.isHost,
      isBot: p.isBot,
      botPersonaIndex: p.botPersonaIndex,
      ribbons: typeof p.ribbons === "number" ? p.ribbons : STARTING_RIBBONS,
      snatchesLeft: p.snatchesLeft,
      shelf: p.shelfIds
        .map((id) => GIFT_BY_ID.get(id))
        .filter((g): g is GiftItem => g !== undefined),
      socket: null,
      // Humans start disconnected after a restart; give them the full grace.
      disconnectedAt: p.isBot ? null : this.nowFn(),
    }));

    return {
      code: data.code,
      hostKey: data.hostKey,
      postmark: data.postmark,
      phase: data.phase,
      deck: data.deck,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
      round: data.round,
      deckGifts,
      players,
      bids: { ...(data.bids ?? {}) },
      outcome: data.outcome ?? null,
      boxWeight: typeof data.boxWeight === "number" ? data.boxWeight : null,
      shakes: Object.fromEntries(
        Object.entries(data.shakes ?? {}).map(([id, list]) => [id, [...list]]),
      ),
      // Rooms saved before the count was public: what each seat heard is the count.
      shakesShown:
        data.shakesShown ??
        Object.fromEntries(Object.entries(data.shakes ?? {}).map(([id, list]) => [id, list.length])),
      peeledIds: new Set(data.peeledIds),
      reveal: data.reveal,
      history: [...data.history],
      deadline: data.deadline,
      snatchDeadline: data.snatchDeadline,
      removedTokens: new Set(data.removedTokens ?? []),
      tvSockets: new Set<SocketLike>(),
      phaseTimer: null,
      snatchTimer: null,
      botTimers: new Set<unknown>(),
      hostTimer: null,
    };
  }

  private persistRoom(
    room: InternalRoom,
    waitUntil?: (p: Promise<unknown>) => void,
  ): void {
    room.updatedAt = this.nowFn();
    const promise = this.storage.save(room.code, this.serializeRoom(room));
    if (waitUntil) {
      waitUntil(promise);
    } else {
      void promise;
    }
  }

  private sendMessage(socket: SocketLike, msg: ServerMessage): void {
    if (socket.readyState !== WS_OPEN) return;
    try {
      socket.send(JSON.stringify(msg));
    } catch {
      // Ignore send errors on closing sockets
    }
  }

  private sendError(socket: SocketLike, code: ErrorCode, message: string): void {
    this.sendMessage(socket, { t: "error", code, message });
  }

  private broadcastRoom(room: InternalRoom): void {
    const now = this.nowFn();
    for (const player of room.players) {
      if (player.socket && player.socket.readyState === WS_OPEN) {
        this.sendMessage(player.socket, {
          t: "room",
          room: this.projectRoomForPlayer(room, player.id),
          now,
        });
      }
    }
    if (room.tvSockets.size > 0) {
      const tvSnapshot = this.projectRoomForTV(room);
      for (const tv of room.tvSockets) {
        if (tv.readyState === WS_OPEN) {
          this.sendMessage(tv, { t: "room", room: tvSnapshot, now });
        }
      }
    }
  }

  private broadcastPulse(room: InternalRoom, pulse: ServerPulse): void {
    const now = this.nowFn();
    const msg: ServerMessage = { t: "pulse", pulse, now };
    for (const player of room.players) {
      if (player.socket && player.socket.readyState === WS_OPEN) {
        this.sendMessage(player.socket, msg);
      }
    }
    for (const tv of room.tvSockets) {
      if (tv.readyState === WS_OPEN) {
        this.sendMessage(tv, msg);
      }
    }
  }

  private async handleRawMessage(session: SocketSession, raw: string): Promise<void> {
    if (Buffer.byteLength(raw, "utf8") > MAX_FRAME_BYTES) {
      this.sendError(session.socket, "bad_message", "Message too large.");
      return;
    }

    const now = this.nowFn();
    session.msgTimestamps = session.msgTimestamps.filter(
      (ts) => now - ts < SOCKET_MSG_WINDOW_MS,
    );
    if (session.msgTimestamps.length >= SOCKET_MSG_LIMIT) {
      this.sendError(session.socket, "rate_limited", "Slow down a touch!");
      return;
    }
    session.msgTimestamps.push(now);

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      this.sendError(session.socket, "bad_message", "Invalid JSON.");
      return;
    }

    if (!parsed || typeof parsed !== "object" || typeof (parsed as { t?: unknown }).t !== "string") {
      this.sendError(session.socket, "bad_message", "Missing message type.");
      return;
    }

    const msg = parsed as ClientMessage;
    if (msg.t === "ping") {
      this.sendMessage(session.socket, { t: "pong", now });
      return;
    }

    const room = await this.getOrHydrateRoom(session.roomCode);
    if (!room) {
      this.sendError(session.socket, "room_not_found", "Room not found.");
      // Close for good so the client stops retrying a room that is gone.
      session.socket.close(CLOSE_ROOM_NOT_FOUND, "Room not found");
      return;
    }

    switch (msg.t) {
      case "hello":
        this.handleHello(session, room, msg);
        return;
      case "watch":
        this.handleWatch(session, room);
        return;
      default:
        break;
    }

    if (session.role !== "player" || !session.playerId) {
      this.sendError(session.socket, "bad_message", "Register with hello first.");
      return;
    }

    const player = room.players.find((p) => p.id === session.playerId);
    if (!player) {
      this.sendError(session.socket, "removed", "You are no longer in this room.");
      return;
    }

    switch (msg.t) {
      case "profile":
        this.handleProfile(session, room, player, msg);
        return;
      case "deck":
        this.handleDeck(session, room, player, msg);
        return;
      case "add_bot":
        this.handleAddBot(session, room, player);
        return;
      case "remove_bot":
        this.handleRemoveBot(session, room, player, msg);
        return;
      case "remove":
        this.handleRemovePlayer(session, room, player, msg);
        return;
      case "start":
        this.handleStart(session, room, player);
        return;
      case "shake":
        this.handleShake(session, room, player);
        return;
      case "bid":
        this.handleBid(session, room, player, msg);
        return;
      case "peeled":
        this.handlePeeled(session, room, player);
        return;
      case "snatch":
        this.handleSnatch(session, room, player);
        return;
      case "pass_curse":
        this.handlePassCurse(session, room, player, msg);
        return;
      case "next":
        this.handleNext(session, room, player);
        return;
      case "again":
        this.handleAgain(session, room, player);
        return;
      case "leave":
        this.handleLeave(session, room, player);
        return;
      default:
        this.sendError(session.socket, "bad_message", "Unknown message type.");
    }
  }

  private handleWatch(session: SocketSession, room: InternalRoom): void {
    session.role = "tv";
    session.playerId = null;
    room.tvSockets.add(session.socket);
    this.sendMessage(session.socket, {
      t: "room",
      room: this.projectRoomForTV(room),
      now: this.nowFn(),
    });
  }

  private handleHello(
    session: SocketSession,
    room: InternalRoom,
    msg: Extract<ClientMessage, { t: "hello" }>,
  ): void {
    const now = this.nowFn();

    // 0. A socket that already holds a seat gets its welcome again instead of
    //    a second seat (a second seat would stay "connected" forever).
    if (session.role === "player" && session.playerId) {
      const seated = room.players.find((p) => p.id === session.playerId);
      if (seated) {
        this.sendMessage(session.socket, {
          t: "welcome",
          you: seated.id,
          token: seated.token,
          room: this.projectRoomForPlayer(room, seated.id),
          now,
        });
        return;
      }
    }
    if (session.role === "tv") {
      room.tvSockets.delete(session.socket);
      session.role = "unregistered";
    }

    // A device the host removed may not come back to this room.
    if (typeof msg.token === "string" && room.removedTokens.has(msg.token)) {
      this.sendError(session.socket, "removed", "The host took you off this table.");
      session.socket.close(CLOSE_REMOVED, "Removed by host");
      return;
    }

    // 1. Reconnect by token
    if (typeof msg.token === "string" && msg.token.length > 0) {
      const existing = room.players.find((p) => !p.isBot && p.token === msg.token);
      if (existing) {
        if (existing.socket && existing.socket !== session.socket) {
          // Another tab or device took this seat over. A distinct close code
          // tells that tab to stop instead of reconnecting and taking it back.
          this.detachSession(existing.socket);
          existing.socket.close(CLOSE_REPLACED, "Opened somewhere else");
        }
        existing.socket = session.socket;
        existing.connected = true;
        existing.disconnectedAt = null;
        session.role = "player";
        session.playerId = existing.id;

        const ownsTable = typeof msg.hostKey === "string" && msg.hostKey === room.hostKey;
        if (existing.isHost) {
          this.clearHostTimer(room);
        } else if (ownsTable || this.hostSeatFree(room)) {
          // The table's creator gets the seat back even after it passed on.
          this.takeHost(room, existing);
        }
        if (room.phase === "reveal" && room.deadline === null && room.snatchDeadline === null) {
          this.armRevealTimer(room, REVEAL_READ_MS);
        }

        this.sendMessage(session.socket, {
          t: "welcome",
          you: existing.id,
          token: existing.token,
          room: this.projectRoomForPlayer(room, existing.id),
          now,
        });
        this.broadcastRoom(room);
        return;
      }
    }

    // 2. New join
    this.pruneLobbyGhosts(room);
    if (room.phase !== "lobby") {
      this.sendError(session.socket, "started", "This table is mid-game.");
      return;
    }

    if (room.players.length >= MAX_PLAYERS) {
      this.sendError(session.socket, "room_full", "This table is full (max 8 players).");
      return;
    }

    const cleanName = sanitizeName(typeof msg.name === "string" ? msg.name : "");
    if (!cleanName) {
      this.sendError(
        session.socket,
        "bad_name",
        `Name must be 1–${MAX_NAME_LENGTH} characters.`,
      );
      return;
    }

    const nameTaken = room.players.some((p) => nameKey(p.name) === nameKey(cleanName));
    if (nameTaken) {
      this.sendError(session.socket, "name_taken", "That name is already at the table.");
      return;
    }

    let avatar: AvatarId | null = null;
    if (msg.avatar !== undefined) {
      if (!VALID_AVATARS.has(msg.avatar)) {
        this.sendError(session.socket, "bad_message", "Invalid avatar.");
        return;
      }
      if (room.players.some((p) => p.avatar === msg.avatar)) {
        this.sendError(session.socket, "avatar_taken", "That figurine is already taken.");
        return;
      }
      avatar = msg.avatar;
    } else {
      avatar = this.pickFreeAvatar(room);
    }

    if (!avatar) {
      this.sendError(session.socket, "room_full", "No figurines left.");
      return;
    }

    const isHostKeyMatch = typeof msg.hostKey === "string" && msg.hostKey === room.hostKey;
    const shouldBeHost = isHostKeyMatch || this.hostSeatFree(room);

    if (shouldBeHost) {
      for (const p of room.players) p.isHost = false;
      this.clearHostTimer(room);
    }

    const player: InternalPlayer = {
      id: randomId(6),
      token: randomId(16),
      name: cleanName,
      avatar,
      connected: true,
      isHost: shouldBeHost,
      isBot: false,
      botPersonaIndex: null,
      ribbons: STARTING_RIBBONS,
      snatchesLeft: INITIAL_SNATCHES,
      shelf: [],
      socket: session.socket,
      disconnectedAt: null,
    };

    room.players.push(player);
    session.role = "player";
    session.playerId = player.id;

    this.sendMessage(session.socket, {
      t: "welcome",
      you: player.id,
      token: player.token,
      room: this.projectRoomForPlayer(room, player.id),
      now,
    });
    this.broadcastRoom(room);
    this.persistRoom(room, session.waitUntil);
  }

  private handleProfile(
    session: SocketSession,
    room: InternalRoom,
    player: InternalPlayer,
    msg: Extract<ClientMessage, { t: "profile" }>,
  ): void {
    if (room.phase !== "lobby") {
      this.sendError(session.socket, "invalid_phase", "Profile can only be changed in the lobby.");
      return;
    }

    const cleanName = sanitizeName(typeof msg.name === "string" ? msg.name : "");
    if (!cleanName) {
      this.sendError(session.socket, "bad_name", `Name must be 1–${MAX_NAME_LENGTH} characters.`);
      return;
    }

    if (
      room.players.some(
        (p) => p.id !== player.id && nameKey(p.name) === nameKey(cleanName),
      )
    ) {
      this.sendError(session.socket, "name_taken", "That name is already at the table.");
      return;
    }

    if (!VALID_AVATARS.has(msg.avatar)) {
      this.sendError(session.socket, "bad_message", "Invalid avatar.");
      return;
    }

    if (room.players.some((p) => p.id !== player.id && p.avatar === msg.avatar)) {
      this.sendError(session.socket, "avatar_taken", "That figurine is already taken.");
      return;
    }

    player.name = cleanName;
    player.avatar = msg.avatar;
    this.broadcastRoom(room);
    this.persistRoom(room, session.waitUntil);
  }

  private handleDeck(
    session: SocketSession,
    room: InternalRoom,
    player: InternalPlayer,
    msg: Extract<ClientMessage, { t: "deck" }>,
  ): void {
    if (!player.isHost) {
      this.sendError(session.socket, "not_host", "Only the host can change the deck.");
      return;
    }
    if (room.phase !== "lobby") {
      this.sendError(session.socket, "invalid_phase", "Deck can only be changed in the lobby.");
      return;
    }
    if (!VALID_DECKS.has(msg.deck)) {
      this.sendError(session.socket, "bad_message", "Unknown deck.");
      return;
    }
    room.deck = msg.deck;
    this.broadcastRoom(room);
    this.persistRoom(room, session.waitUntil);
  }

  private handleAddBot(
    session: SocketSession,
    room: InternalRoom,
    player: InternalPlayer,
  ): void {
    if (!player.isHost) {
      this.sendError(session.socket, "not_host", "Only the host can add bot guests.");
      return;
    }
    if (room.phase !== "lobby") {
      this.sendError(session.socket, "invalid_phase", "Bots can only be added in the lobby.");
      return;
    }
    const botCount = room.players.filter((p) => p.isBot).length;
    if (botCount >= MAX_BOTS || room.players.length >= MAX_PLAYERS) {
      this.sendError(session.socket, "room_full", "Cannot add more bot guests.");
      return;
    }

    const usedPersonaIndices = new Set(
      room.players.filter((p) => p.isBot && p.botPersonaIndex !== null).map((p) => p.botPersonaIndex!),
    );
    let personaIndex = -1;
    for (let i = 0; i < BOT_PERSONAS.length; i += 1) {
      if (!usedPersonaIndices.has(i)) {
        personaIndex = i;
        break;
      }
    }
    if (personaIndex === -1) {
      this.sendError(session.socket, "room_full", "All bot guests are already seated.");
      return;
    }

    const persona = BOT_PERSONAS[personaIndex]!;
    const takenAvatars = new Set(room.players.map((p) => p.avatar));
    const avatar = !takenAvatars.has(persona.avatar)
      ? persona.avatar
      : this.pickFreeAvatar(room);

    if (!avatar) {
      this.sendError(session.socket, "room_full", "No figurines left.");
      return;
    }

    let botName = persona.name;
    if (room.players.some((p) => nameKey(p.name) === nameKey(botName))) {
      botName = `${persona.name} Bot`;
    }

    room.players.push({
      id: `bot-${randomId(4)}`,
      token: randomId(8),
      name: botName,
      avatar,
      connected: true,
      isHost: false,
      isBot: true,
      botPersonaIndex: personaIndex,
      ribbons: STARTING_RIBBONS,
      snatchesLeft: INITIAL_SNATCHES,
      shelf: [],
      socket: null,
      disconnectedAt: null,
    });

    this.broadcastRoom(room);
    this.persistRoom(room, session.waitUntil);
  }

  private handleRemoveBot(
    session: SocketSession,
    room: InternalRoom,
    player: InternalPlayer,
    msg: Extract<ClientMessage, { t: "remove_bot" }>,
  ): void {
    if (!player.isHost) {
      this.sendError(session.socket, "not_host", "Only the host can remove bot guests.");
      return;
    }
    if (room.phase !== "lobby") {
      this.sendError(session.socket, "invalid_phase", "Bots can only be removed in the lobby.");
      return;
    }

    let idx = -1;
    if (typeof msg.player === "string") {
      idx = room.players.findIndex((p) => p.isBot && p.id === msg.player);
    } else {
      for (let i = room.players.length - 1; i >= 0; i -= 1) {
        if (room.players[i]!.isBot) {
          idx = i;
          break;
        }
      }
    }

    if (idx === -1) return;
    room.players.splice(idx, 1);
    this.broadcastRoom(room);
    this.persistRoom(room, session.waitUntil);
  }

  private handleRemovePlayer(
    session: SocketSession,
    room: InternalRoom,
    player: InternalPlayer,
    msg: Extract<ClientMessage, { t: "remove" }>,
  ): void {
    if (!player.isHost) {
      this.sendError(session.socket, "not_host", "Only the host can remove players.");
      return;
    }
    if (room.phase !== "lobby") {
      this.sendError(session.socket, "invalid_phase", "Players can only be removed in the lobby.");
      return;
    }
    if (msg.player === player.id) return;

    const idx = room.players.findIndex((p) => p.id === msg.player);
    if (idx === -1) return;
    const removed = room.players[idx]!;
    room.players.splice(idx, 1);
    room.removedTokens.add(removed.token);

    if (removed.socket) {
      this.sendError(removed.socket, "removed", "You were removed from the table.");
      this.detachSession(removed.socket);
      removed.socket.close(CLOSE_REMOVED, "Removed by host");
    }

    this.broadcastRoom(room);
    this.persistRoom(room, session.waitUntil);
  }

  private handleStart(
    session: SocketSession,
    room: InternalRoom,
    player: InternalPlayer,
  ): void {
    if (!player.isHost) {
      this.sendError(session.socket, "not_host", "Only the host can start the unboxing.");
      return;
    }
    if (room.phase !== "lobby") {
      this.sendError(session.socket, "invalid_phase", "Game already started.");
      return;
    }
    // Seats whose socket closed more than a minute ago are empty chairs: free
    // them before counting. A phone that just slept keeps its seat.
    if (this.pruneLobbyGhosts(room)) this.broadcastRoom(room);
    if (room.players.length < MIN_PLAYERS) {
      this.sendError(
        session.socket,
        "invalid_phase",
        `Need at least ${MIN_PLAYERS} players to start.`,
      );
      return;
    }

    room.deckGifts = drawDeckGifts(room.deck, TOTAL_ROUNDS, this.rng);
    room.history = [];
    room.round = 0;
    this.startNextRound(room, session.waitUntil);
  }

  private startNextRound(
    room: InternalRoom,
    waitUntil?: (p: Promise<unknown>) => void,
  ): void {
    this.clearRoomTimers(room);
    room.round += 1;
    room.phase = "round";
    room.bids = {};
    room.outcome = null;
    room.boxWeight = null;
    room.shakes = {};
    room.shakesShown = {};
    room.peeledIds.clear();
    room.reveal = null;
    room.snatchDeadline = null;
    room.deadline = this.nowFn() + ROUND_DURATION_MS;

    room.phaseTimer = this.setTimerFn(() => {
      this.transitionToPeel(room);
    }, ROUND_DURATION_MS);

    this.scheduleBotRoundActions(room);
    this.broadcastRoom(room);
    this.persistRoom(room, waitUntil);
  }

  private handleShake(
    session: SocketSession,
    room: InternalRoom,
    player: InternalPlayer,
  ): void {
    if (room.phase !== "round") return;
    const now = this.nowFn();
    session.shakeTimestamps = session.shakeTimestamps.filter(
      (ts) => now - ts < SHAKE_WINDOW_MS,
    );
    if (session.shakeTimestamps.length >= SHAKE_LIMIT) return;
    session.shakeTimestamps.push(now);

    // A box shaken out stays still: only a shake that told something is seen.
    if (!this.recordShake(room, player.id)) return;
    this.showShake(room, player, now);
    // Everyone sees the shake counted; what it sounded like is in the shaker's own snapshot.
    this.broadcastRoom(room);
    this.persistRoom(room, session.waitUntil);
  }

  /** The table sees a seat shake the box: who, and which of their shakes it was. */
  private showShake(room: InternalRoom, player: InternalPlayer, now: number): void {
    const nth = (room.shakesShown[player.id] ?? 0) + 1;
    room.shakesShown[player.id] = nth;
    this.broadcastPulse(room, {
      kind: "shake",
      playerId: player.id,
      playerName: player.name,
      nth,
      ts: now,
    });
  }

  private handleBid(
    session: SocketSession,
    room: InternalRoom,
    player: InternalPlayer,
    msg: Extract<ClientMessage, { t: "bid" }>,
  ): void {
    if (room.phase !== "round") {
      this.sendError(session.socket, "invalid_phase", "Bidding is closed for this box.");
      return;
    }
    const amount = clampBid(msg.amount, player.ribbons);
    if (amount === null) {
      this.sendError(session.socket, "bad_bid", "That bid doesn't fit your ribbons.");
      return;
    }

    room.bids[player.id] = amount;

    this.maybeShortenRoundTimer(room);
    this.broadcastRoom(room);
    this.persistRoom(room, session.waitUntil);
  }

  private maybeShortenRoundTimer(room: InternalRoom): void {
    if (room.phase !== "round" || room.deadline === null) return;
    const connectedHumans = room.players.filter((p) => !p.isBot && p.connected);
    if (connectedHumans.length === 0) return;

    const allHumansLocked = connectedHumans.every((p) => room.bids[p.id] !== undefined);
    if (!allHumansLocked) return;

    const now = this.nowFn();
    const targetDeadline = now + ALL_PICKED_SHORTEN_MS;
    if (room.deadline > targetDeadline) {
      room.deadline = targetDeadline;
      if (room.phaseTimer !== null) {
        this.clearTimerFn(room.phaseTimer);
      }
      room.phaseTimer = this.setTimerFn(() => {
        this.transitionToPeel(room);
      }, ALL_PICKED_SHORTEN_MS);
    }
  }

  private transitionToPeel(room: InternalRoom): void {
    if (room.phase !== "round") return;
    this.clearRoomTimers(room);

    // Every bot has a bid before the bidding closes.
    for (const bot of room.players) {
      if (bot.isBot && room.bids[bot.id] === undefined) {
        room.bids[bot.id] = this.chooseBotBid(room, bot);
      }
    }

    room.outcome = resolveBids({
      players: room.players.map((p) => ({
        id: p.id,
        shelfCount: p.shelf.length,
        ribbons: p.ribbons,
      })),
      bids: room.bids,
      rng: this.rng,
    });

    room.phase = "peel";
    room.peeledIds.clear();
    room.deadline = this.nowFn() + PEEL_DURATION_MS;

    room.phaseTimer = this.setTimerFn(() => {
      this.transitionToReveal(room);
    }, PEEL_DURATION_MS);

    // Bots that may tear do it after a human-like pause; in a race a quick
    // human can still beat them.
    for (const bot of room.players) {
      if (!bot.isBot || !room.outcome.contenders.includes(bot.id)) continue;
      const delay = 900 + Math.floor(this.rng() * 1200);
      const t = this.setTimerFn(() => {
        room.botTimers.delete(t);
        if (room.phase !== "peel") return;
        this.registerTear(room, bot);
      }, delay);
      room.botTimers.add(t);
    }

    this.broadcastRoom(room);
    this.persistRoom(room);
  }

  private handlePeeled(
    session: SocketSession,
    room: InternalRoom,
    player: InternalPlayer,
  ): void {
    if (room.phase !== "peel") return;
    this.registerTear(room, player, session.waitUntil);
  }

  /** The first contender to tear the box open owns it, and the box opens at once. */
  private registerTear(
    room: InternalRoom,
    player: InternalPlayer,
    waitUntil?: (p: Promise<unknown>) => void,
  ): void {
    if (room.phase !== "peel" || !room.outcome) return;
    if (!room.outcome.contenders.includes(player.id)) return;
    room.peeledIds.add(player.id);
    this.persistRoom(room, waitUntil);
    this.transitionToReveal(room);
  }

  private transitionToReveal(room: InternalRoom): void {
    if (room.phase !== "peel") return;
    this.clearRoomTimers(room);

    const gift = this.getCurrentGift(room);
    if (!gift) {
      // The gift is missing from the catalog (a room saved by an older build):
      // end the match cleanly rather than leave the room with no timer.
      room.phase = "end";
      room.deadline = null;
      room.snatchDeadline = null;
      this.broadcastRoom(room);
      this.persistRoom(room);
      return;
    }

    const players = room.players.map((p) => ({
      id: p.id,
      shelfCount: p.shelf.length,
      ribbons: p.ribbons,
    }));
    const outcome =
      room.outcome ?? resolveBids({ players, bids: room.bids, rng: this.rng });
    const firstTear = [...room.peeledIds].find((id) => outcome.contenders.includes(id));
    // Nobody bid: no contenders, and the raccoon runs off with the box.
    const ownerId =
      firstTear ??
      outcome.contenders[Math.floor(this.rng() * outcome.contenders.length)] ??
      outcome.contenders[0] ??
      null;

    const reveal = settleRound({
      round: room.round,
      gift,
      players,
      bids: room.bids,
      outcome,
      ownerId,
    });
    reveal.shakes = Object.fromEntries(
      room.players.map((p) => [p.id, room.shakes[p.id]?.length ?? 0]),
    );

    const owner = room.players.find((p) => p.id === ownerId);
    if (owner) {
      owner.ribbons -= reveal.price;
      owner.shelf.push(gift);
    }

    room.phase = "reveal";
    room.reveal = reveal;
    room.history.push(reveal);
    room.deadline = null;

    if (this.canAnyoneActOnReveal(room)) {
      room.snatchDeadline = this.nowFn() + SNATCH_WINDOW_MS;
      room.snatchTimer = this.setTimerFn(() => this.closeSnatchWindow(room), SNATCH_WINDOW_MS);
    } else {
      room.snatchDeadline = null;
    }
    this.armRevealTimer(room, (room.snatchDeadline !== null ? SNATCH_WINDOW_MS : 0) + REVEAL_READ_MS);

    this.scheduleBotRevealActions(room);
    this.broadcastRoom(room);
    this.persistRoom(room);
  }

  /**
   * The stamp window opens when a stamp can be used on this box: a good gift
   * someone else can afford to snatch, or a cursed gift its owner can pass on.
   */
  private canAnyoneActOnReveal(room: InternalRoom): boolean {
    const reveal = room.reveal;
    if (!reveal || reveal.ownerId === null) return false;
    const active = (p: InternalPlayer) => p.isBot || p.connected;
    if (reveal.gift.rarity === "cursed") {
      const owner = room.players.find((p) => p.id === reveal.ownerId);
      return Boolean(owner && owner.snatchesLeft > 0 && active(owner) && room.players.length > 1);
    }
    const cost = snatchCostOf(reveal);
    return room.players.some(
      (p) => p.id !== reveal.ownerId && p.snatchesLeft > 0 && p.ribbons >= cost && active(p),
    );
  }

  private handleSnatch(
    session: SocketSession,
    room: InternalRoom,
    player: InternalPlayer,
  ): void {
    const ok = this.executeSnatch(room, player, session.waitUntil);
    if (!ok) {
      this.sendError(
        session.socket,
        "snatch_unavailable",
        "Too late, the stamp window is closed!",
      );
    }
  }

  private stampWindowOpen(room: InternalRoom): boolean {
    return room.snatchDeadline !== null && this.nowFn() < room.snatchDeadline;
  }

  private closeStampWindow(room: InternalRoom): void {
    if (room.snatchTimer !== null) {
      this.clearTimerFn(room.snatchTimer);
      room.snatchTimer = null;
    }
    room.snatchDeadline = null;
  }

  private replaceLastReveal(room: InternalRoom, reveal: RoundReveal): void {
    room.reveal = reveal;
    if (room.history.length > 0) {
      room.history[room.history.length - 1] = reveal;
    }
  }

  private executeSnatch(
    room: InternalRoom,
    snatcher: InternalPlayer,
    waitUntil?: (p: Promise<unknown>) => void,
  ): boolean {
    const reveal = room.reveal;
    if (room.phase !== "reveal" || !reveal) return false;
    if (reveal.ownerId === null || reveal.snatchedBy !== null) return false;
    if (reveal.gift.rarity === "cursed") return false;
    if (!this.stampWindowOpen(room)) return false;
    if (snatcher.snatchesLeft <= 0) return false;
    if (reveal.ownerId === snatcher.id) return false;
    const cost = snatchCostOf(reveal);
    if (snatcher.ribbons < cost) return false;

    const prevOwner = room.players.find((p) => p.id === reveal.ownerId) ?? null;
    const { updatedReveal } = resolveSnatch({ reveal, snatcherId: snatcher.id });

    snatcher.snatchesLeft -= 1;
    snatcher.ribbons -= cost;
    if (prevOwner) {
      prevOwner.ribbons += cost;
      const idx = prevOwner.shelf.findIndex((g) => g.id === updatedReveal.gift.id);
      if (idx !== -1) prevOwner.shelf.splice(idx, 1);
    }
    snatcher.shelf.push(updatedReveal.gift);

    this.replaceLastReveal(room, updatedReveal);
    this.closeStampWindow(room);

    this.broadcastPulse(room, {
      kind: "snatch",
      byId: snatcher.id,
      byName: snatcher.name,
      fromId: prevOwner?.id ?? null,
      fromName: prevOwner?.name ?? null,
      giftName: updatedReveal.gift.name,
      ts: this.nowFn(),
    });
    this.broadcastRoom(room);
    this.persistRoom(room, waitUntil);
    return true;
  }

  private handlePassCurse(
    session: SocketSession,
    room: InternalRoom,
    player: InternalPlayer,
    msg: Extract<ClientMessage, { t: "pass_curse" }>,
  ): void {
    const ok = this.executeCursePass(room, player, msg.target, session.waitUntil);
    if (!ok) {
      this.sendError(session.socket, "snatch_unavailable", "You can't pass this one on now.");
    }
  }

  private executeCursePass(
    room: InternalRoom,
    owner: InternalPlayer,
    targetId: string,
    waitUntil?: (p: Promise<unknown>) => void,
  ): boolean {
    const reveal = room.reveal;
    if (room.phase !== "reveal" || !reveal) return false;
    if (reveal.gift.rarity !== "cursed" || reveal.cursePassedTo !== null) return false;
    if (reveal.ownerId !== owner.id || owner.snatchesLeft <= 0) return false;
    if (!this.stampWindowOpen(room)) return false;
    const target = room.players.find((p) => p.id === targetId);
    if (!target || target.id === owner.id) return false;

    const updated = resolveCursePass({ reveal, targetId: target.id });
    owner.snatchesLeft -= 1;
    const idx = owner.shelf.findIndex((g) => g.id === reveal.gift.id);
    if (idx !== -1) owner.shelf.splice(idx, 1);
    target.shelf.push(reveal.gift);

    this.replaceLastReveal(room, updated);
    this.closeStampWindow(room);

    this.broadcastPulse(room, {
      kind: "curse_passed",
      byId: owner.id,
      byName: owner.name,
      toId: target.id,
      toName: target.name,
      giftName: reveal.gift.name,
      ts: this.nowFn(),
    });
    this.broadcastRoom(room);
    this.persistRoom(room, waitUntil);
    return true;
  }

  private handleNext(
    session: SocketSession,
    room: InternalRoom,
    player: InternalPlayer,
  ): void {
    if (!player.isHost) {
      this.sendError(session.socket, "not_host", "Only the host can advance to the next box.");
      return;
    }
    if (room.phase !== "reveal") {
      this.sendError(session.socket, "invalid_phase", "Not in reveal phase.");
      return;
    }
    if (room.snatchDeadline !== null && room.snatchDeadline <= this.nowFn()) {
      // The window's timer was lost; its time is up, so it is closed.
      room.snatchDeadline = null;
    }
    if (room.snatchDeadline !== null) {
      this.sendError(
        session.socket,
        "invalid_phase",
        "Wait for the snatch window to close!",
      );
      return;
    }

    this.advanceFromReveal(room, session.waitUntil);
  }

  private advanceFromReveal(room: InternalRoom, waitUntil?: (p: Promise<unknown>) => void): void {
    if (room.round < TOTAL_ROUNDS) {
      this.startNextRound(room, waitUntil);
    } else {
      this.clearRoomTimers(room);
      room.phase = "end";
      room.deadline = null;
      room.snatchDeadline = null;
      this.broadcastRoom(room);
      this.persistRoom(room, waitUntil);
    }
  }

  private handleAgain(
    session: SocketSession,
    room: InternalRoom,
    player: InternalPlayer,
  ): void {
    if (!player.isHost) {
      this.sendError(session.socket, "not_host", "Only the host can start a new match.");
      return;
    }
    if (room.phase !== "end") {
      this.sendError(session.socket, "invalid_phase", "Match is not finished yet.");
      return;
    }

    this.clearRoomTimers(room);
    room.phase = "lobby";
    room.round = 0;
    room.deckGifts = [];
    room.bids = {};
    room.outcome = null;
    room.peeledIds.clear();
    room.reveal = null;
    room.history = [];
    room.deadline = null;
    room.snatchDeadline = null;

    // Drop disconnected humans, keep connected humans and bots
    room.players = room.players.filter((p) => p.isBot || p.connected);
    for (const p of room.players) {
      p.ribbons = STARTING_RIBBONS;
      p.snatchesLeft = INITIAL_SNATCHES;
      p.shelf = [];
    }

    this.broadcastRoom(room);
    this.persistRoom(room, session.waitUntil);
  }

  private handleLeave(
    session: SocketSession,
    room: InternalRoom,
    player: InternalPlayer,
  ): void {
    if (player.socket === session.socket) {
      player.socket = null;
      player.connected = false;
      player.disconnectedAt = this.nowFn();
    }
    session.role = "unregistered";
    session.playerId = null;
    this.transferHostIfNeeded(room, player);
    if (room.phase === "lobby") {
      // Leaving the lobby frees the seat, name and figurine at once.
      room.players = room.players.filter((p) => p.id !== player.id);
    }
    this.maybeShortenRoundTimer(room);
    this.broadcastRoom(room);
    this.persistRoom(room, session.waitUntil);
  }

  /**
   * Stops a socket that is being closed on purpose from acting for a player in
   * the moment before its close event arrives.
   */
  private detachSession(socket: SocketLike): void {
    const session = this.sockets.get(socket);
    if (!session) return;
    session.role = "unregistered";
    session.playerId = null;
  }

  private handleSocketClose(session: SocketSession): void {
    this.sockets.delete(session.socket);
    const room = this.rooms.get(session.roomCode);
    if (!room) return;

    if (session.role === "tv") {
      room.tvSockets.delete(session.socket);
      return;
    }

    if (session.role === "player" && session.playerId) {
      const player = room.players.find((p) => p.id === session.playerId);
      if (player && player.socket === session.socket) {
        player.socket = null;
        player.connected = false;
        player.disconnectedAt = this.nowFn();
        // A dropped connection is often back in a second: the seat waits for it.
        if (player.isHost) this.armHostHandover(room, player, HOST_GRACE_MS);
        this.maybeShortenRoundTimer(room);
        this.broadcastRoom(room);
        this.persistRoom(room, session.waitUntil);
      }
    }
  }

  /**
   * Whether someone else may take the host seat now: nobody holds it, or its
   * holder has been gone longer than the grace. A holder still within the grace
   * keeps it, and the handover timer is armed for the time left.
   */
  private hostSeatFree(room: InternalRoom): boolean {
    const holder = room.players.find((p) => p.isHost && !p.isBot);
    if (!holder) return true;
    if (holder.connected) return false;
    const gone = this.nowFn() - (holder.disconnectedAt ?? this.nowFn());
    if (gone >= HOST_GRACE_MS) return true;
    this.armHostHandover(room, holder, HOST_GRACE_MS - gone);
    return false;
  }

  private armHostHandover(room: InternalRoom, holder: InternalPlayer, delayMs: number): void {
    if (room.hostTimer !== null) return;
    room.hostTimer = this.setTimerFn(() => {
      room.hostTimer = null;
      if (!holder.isHost || holder.connected || !room.players.includes(holder)) return;
      const before = room.players.find((p) => p.isHost);
      this.transferHostIfNeeded(room, holder);
      if (room.players.find((p) => p.isHost) !== before) {
        this.broadcastRoom(room);
        this.persistRoom(room);
      }
    }, delayMs);
  }

  private clearHostTimer(room: InternalRoom): void {
    if (room.hostTimer === null) return;
    this.clearTimerFn(room.hostTimer);
    room.hostTimer = null;
  }

  private takeHost(room: InternalRoom, player: InternalPlayer): void {
    const before = room.players.find((p) => p.isHost && !p.isBot) ?? null;
    for (const p of room.players) p.isHost = false;
    player.isHost = true;
    this.clearHostTimer(room);
    if (before && before.id !== player.id) {
      this.broadcastPulse(room, {
        kind: "host_changed",
        newHostId: player.id,
        newHostName: player.name,
        ts: this.nowFn(),
      });
    }
  }

  private transferHostIfNeeded(room: InternalRoom, departed: InternalPlayer): void {
    if (!departed.isHost) return;
    const nextHost = room.players.find(
      (p) => !p.isBot && p.connected && p.id !== departed.id,
    );
    if (!nextHost) return;

    departed.isHost = false;
    nextHost.isHost = true;
    this.broadcastPulse(room, {
      kind: "host_changed",
      newHostId: nextHost.id,
      newHostName: nextHost.name,
      ts: this.nowFn(),
    });
  }

  private pickFreeAvatar(room: InternalRoom): AvatarId | null {
    const taken = new Set(room.players.map((p) => p.avatar));
    for (const id of AVATAR_IDS) {
      if (!taken.has(id)) return id;
    }
    return null;
  }

  private clearRoomTimers(room: InternalRoom): void {
    if (room.phaseTimer !== null) {
      this.clearTimerFn(room.phaseTimer);
      room.phaseTimer = null;
    }
    if (room.snatchTimer !== null) {
      this.clearTimerFn(room.snatchTimer);
      room.snatchTimer = null;
    }
    for (const handle of room.botTimers) {
      this.clearTimerFn(handle);
    }
    room.botTimers.clear();
  }

  private scheduleBotRoundActions(room: InternalRoom): void {
    const bots = room.players.filter((p) => p.isBot);
    for (const bot of bots) {
      // A bot shakes the box one to three times and listens, like a person.
      const shakeCount = 1 + Math.floor(this.rng() * SHAKES_PER_BOX);
      for (let i = 0; i < shakeCount; i += 1) this.recordShake(room, bot.id);
      for (let i = 0; i < shakeCount; i += 1) {
        const shakeDelay = 300 + i * 450 + Math.floor(this.rng() * 500);
        const shakeTimer = this.setTimerFn(() => {
          room.botTimers.delete(shakeTimer);
          if (room.phase !== "round") return;
          this.showShake(room, bot, this.nowFn());
          this.broadcastRoom(room);
        }, shakeDelay);
        room.botTimers.add(shakeTimer);
      }

      // Bot bid
      const bidDelay = 1200 + Math.floor(this.rng() * 2400);
      const bidTimer = this.setTimerFn(() => {
        room.botTimers.delete(bidTimer);
        if (room.phase !== "round") return;
        room.bids[bot.id] = this.chooseBotBid(room, bot);
        this.broadcastRoom(room);
        this.persistRoom(room);
      }, bidDelay);
      room.botTimers.add(bidTimer);
    }
  }

  private botLikes(bot: InternalPlayer, gift: GiftItem): boolean {
    const persona = bot.botPersonaIndex !== null ? BOT_PERSONAS[bot.botPersonaIndex] : null;
    if (!persona) return false;
    const haystack = `${gift.name} ${gift.clue} ${gift.rattle}`.toLowerCase();
    return (
      persona.favoriteDecks.includes(gift.deck) ||
      persona.favoriteKeywords.some((kw) => haystack.includes(kw))
    );
  }

  /**
   * A bot reads the clues like a person would: sometimes it sees through them
   * (it knows what the box is worth), otherwise it guesses from taste. It
   * paces its ribbons over the rounds that are left.
   */
  private chooseBotBid(room: InternalRoom, bot: InternalPlayer): number {
    const gift = this.getCurrentGift(room);
    if (!gift || bot.ribbons <= 0) return 0;
    const persona = bot.botPersonaIndex !== null ? BOT_PERSONAS[bot.botPersonaIndex] : null;
    const greed = persona?.bidGreed ?? 0.85;

    // A bot reads the box exactly as a person can: its weight and the shakes it heard.
    let estimate = expectedWorth(this.boxWeightOf(room, gift), room.shakes[bot.id] ?? []);
    if (this.botLikes(bot, gift)) estimate += 1;
    if (estimate <= 1) return 0;

    const roundsLeft = Math.max(1, TOTAL_ROUNDS - room.round + 1);
    const pace = Math.ceil(bot.ribbons / roundsLeft) + 1;
    const wanted = Math.round(estimate * greed * 0.8 + (this.rng() - 0.5) * 1.5);
    return Math.max(0, Math.min(wanted, pace, MAX_BID, bot.ribbons));
  }

  private scheduleBotRevealActions(room: InternalRoom): void {
    const reveal = room.reveal;
    if (!reveal || room.snatchDeadline === null) return;
    const gift = reveal.gift;

    // A bot stuck with a curse stamps it onto whoever is winning.
    if (gift.rarity === "cursed") {
      const owner = room.players.find((p) => p.id === reveal.ownerId);
      if (owner?.isBot && owner.snatchesLeft > 0) {
        const leader = room.players
          .filter((p) => p.id !== owner.id)
          .sort((a, b) => scoreOf(b.shelf, b.ribbons) - scoreOf(a.shelf, a.ribbons))[0];
        if (leader) {
          const delay = 1000 + Math.floor(this.rng() * 900);
          const timer = this.setTimerFn(() => {
            room.botTimers.delete(timer);
            this.executeCursePass(room, owner, leader.id);
          }, delay);
          room.botTimers.add(timer);
        }
      }
      return;
    }

    const cost = snatchCostOf(reveal);
    const value = RARITY_VALUE[gift.rarity];
    for (const bot of room.players) {
      if (!bot.isBot || bot.id === reveal.ownerId) continue;
      if (bot.snatchesLeft <= 0 || bot.ribbons < cost) continue;
      if (value - cost < 2 && !(this.botLikes(bot, gift) && value - cost >= 1)) continue;
      const persona = bot.botPersonaIndex !== null ? BOT_PERSONAS[bot.botPersonaIndex] : null;
      const eagerness = persona?.snatchEagerness ?? 0.5;
      if (this.rng() >= eagerness) continue;
      const delay = 1200 + Math.floor(this.rng() * 1400);
      const timer = this.setTimerFn(() => {
        room.botTimers.delete(timer);
        this.executeSnatch(room, bot);
      }, delay);
      room.botTimers.add(timer);
    }
  }
}
