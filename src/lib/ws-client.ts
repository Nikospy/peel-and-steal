import {
  CLOSE_EXPIRED,
  CLOSE_REMOVED,
  CLOSE_REPLACED,
  CLOSE_ROOM_NOT_FOUND,
} from "../../shared/protocol.ts";
import type {
  AvatarId,
  ClientMessage,
  CreateRoomResponse,
  ErrorCode,
  RoomPeekResponse,
  RoomSnapshot,
  ServerMessage,
  ServerPulse,
} from "../../shared/protocol.ts";

export type SocketStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "closed";

export interface RoomSession {
  code: string;
  token?: string;
  hostKey?: string;
  playerId?: string;
  mode?: "player" | "tv";
  updatedAt: number;
}

export interface SavedProfile {
  name: string;
  avatar: AvatarId;
}

export type InitialHandshake =
  | Extract<ClientMessage, { t: "hello" }>
  | Extract<ClientMessage, { t: "watch" }>;

export interface RoomSocketHandlers {
  onState?: (room: RoomSnapshot, serverNow: number) => void;
  onWelcome?: (msg: Extract<ServerMessage, { t: "welcome" }>) => void;
  onPulse?: (pulse: ServerPulse, serverNow: number) => void;
  onError?: (code: ErrorCode, message: string) => void;
  onStatusChange?: (status: SocketStatus, closeCode?: number) => void;
}

export interface ClientErrorPayload {
  kind: string;
  message: string;
  stack?: string;
  roomCode?: string;
  route?: string;
  meta?: Record<string, unknown>;
}

const SESSION_PREFIX = "peelsteal:session:";
const PROFILE_KEY = "peelsteal:profile";

const PING_INTERVAL_MS = 15_000;
const SILENCE_WATCHDOG_MS = 35_000;
const WATCHDOG_CHECK_MS = 5_000;
const BASE_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 5_000;
/** Close codes the server sends on purpose; reconnecting would not help. */
const TERMINAL_CLOSE_CODES = new Set<number>([
  CLOSE_REMOVED,
  CLOSE_ROOM_NOT_FOUND,
  CLOSE_REPLACED,
  CLOSE_EXPIRED,
]);

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

export function saveSession(code: string, session: Omit<RoomSession, "code" | "updatedAt">): void {
  if (typeof window === "undefined") return;
  const normalized = normalizeCode(code);
  const full: RoomSession = {
    ...session,
    code: normalized,
    updatedAt: Date.now(),
  };
  // The tab's own copy comes first, so a refresh resumes this tab's seat; the
  // shared copy lets a closed and reopened tab find its seat again.
  const raw = JSON.stringify(full);
  for (const store of sessionStores()) {
    try {
      store.setItem(`${SESSION_PREFIX}${normalized}`, raw);
    } catch {
      // Ignore storage quota or private mode failures.
    }
  }
}

function sessionStores(): Storage[] {
  const stores: Storage[] = [];
  try {
    stores.push(window.sessionStorage);
  } catch {
    // Storage can be blocked entirely.
  }
  try {
    stores.push(window.localStorage);
  } catch {
    // Storage can be blocked entirely.
  }
  return stores;
}

export function loadSession(code: string): RoomSession | null {
  if (typeof window === "undefined") return null;
  const normalized = normalizeCode(code);
  try {
    let raw: string | null = null;
    for (const store of sessionStores()) {
      raw = store.getItem(`${SESSION_PREFIX}${normalized}`);
      if (raw) break;
    }
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RoomSession>;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      code: normalized,
      token: typeof parsed.token === "string" ? parsed.token : undefined,
      hostKey: typeof parsed.hostKey === "string" ? parsed.hostKey : undefined,
      playerId: typeof parsed.playerId === "string" ? parsed.playerId : undefined,
      mode: parsed.mode === "tv" ? "tv" : "player",
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function clearSession(code: string): void {
  if (typeof window === "undefined") return;
  const normalized = normalizeCode(code);
  for (const store of sessionStores()) {
    try {
      store.removeItem(`${SESSION_PREFIX}${normalized}`);
    } catch {
      // Ignore storage failures.
    }
  }
}

export function saveProfile(profile: SavedProfile): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage failures.
  }
}

export function loadProfile(): SavedProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedProfile>;
    if (
      !parsed ||
      typeof parsed.name !== "string" ||
      typeof parsed.avatar !== "string"
    ) {
      return null;
    }
    return { name: parsed.name, avatar: parsed.avatar as AvatarId };
  } catch {
    return null;
  }
}

export class RoomSocketClient {
  private readonly code: string;
  private readonly handlers: RoomSocketHandlers;
  private ws: WebSocket | null = null;
  private handshake: InitialHandshake | null = null;
  private status: SocketStatus = "idle";
  private destroyed = false;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private watchdogTimer: number | null = null;
  private lastServerActivityMs = 0;
  private clockOffsetMs = 0;
  private hasClockSample = false;
  /** Last measured ping round trip; half of it is the one-way delay. */
  private roundTripMs = 0;
  private pingSentAt = 0;
  private listenersBound = false;

  constructor(code: string, handlers: RoomSocketHandlers = {}) {
    this.code = normalizeCode(code);
    this.handlers = handlers;
  }

  public getStatus(): SocketStatus {
    return this.status;
  }

  public getClockOffset(): number {
    return this.clockOffsetMs;
  }

  public getServerNow(): number {
    return Date.now() + this.clockOffsetMs;
  }

  public setHandshake(handshake: InitialHandshake): void {
    this.handshake = handshake;
  }

  public connect(handshake?: InitialHandshake): void {
    if (handshake) {
      this.handshake = handshake;
    }
    this.destroyed = false;
    this.bindEnvironmentListeners();
    this.clearReconnectTimer();
    this.openSocket();
  }

  public reconnectNow(): void {
    if (this.destroyed) return;
    this.clearReconnectTimer();
    this.reconnectAttempt = 0;
    this.openSocket();
  }

  public send(msg: ClientMessage): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.ws.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }

  public disconnect(): void {
    this.destroyed = true;
    this.unbindEnvironmentListeners();
    this.clearTimers();
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        sock.close(1000, "client_disconnect");
      } catch {
        // Ignore close errors.
      }
    }
    this.setStatus("closed");
  }

  private setStatus(next: SocketStatus, closeCode?: number): void {
    if (this.status === next && closeCode === undefined) return;
    this.status = next;
    this.handlers.onStatusChange?.(next, closeCode);
  }

  private buildWsUrl(): string {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${protocol}//${window.location.host}/api/ws?code=${encodeURIComponent(this.code)}`;
  }

  private openSocket(): void {
    if (this.destroyed || typeof window === "undefined") return;

    // Tear down any previous socket cleanly
    if (this.ws) {
      const prev = this.ws;
      this.ws = null;
      try {
        prev.close(1000, "superseded");
      } catch {
        // Ignore
      }
    }
    this.clearPingAndWatchdog();

    this.setStatus(this.reconnectAttempt > 0 ? "reconnecting" : "connecting");

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.buildWsUrl());
    } catch {
      this.scheduleReconnect(false);
      return;
    }

    this.ws = socket;

    socket.addEventListener("open", () => {
      if (this.ws !== socket || this.destroyed) return;
      this.reconnectAttempt = 0;
      this.lastServerActivityMs = Date.now();
      this.setStatus("connected");
      this.startPingAndWatchdog();

      if (this.handshake) {
        this.send(this.handshake);
      }
      this.sendPing();
    });

    socket.addEventListener("message", (event) => {
      if (this.ws !== socket || this.destroyed) return;
      this.lastServerActivityMs = Date.now();
      this.handleRawMessage(event.data);
    });

    socket.addEventListener("error", () => {
      // Close event always follows; watchdog/close handles reconnection.
    });

    socket.addEventListener("close", (event) => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.clearPingAndWatchdog();

      if (this.destroyed) {
        this.setStatus("closed", event.code);
        return;
      }

      if (TERMINAL_CLOSE_CODES.has(event.code)) {
        this.destroyed = true;
        this.unbindEnvironmentListeners();
        this.setStatus("closed", event.code);
        return;
      }

      const isServerRestart = event.code === 1012;
      this.setStatus("reconnecting", event.code);
      this.scheduleReconnect(isServerRestart);
    });
  }

  private handleRawMessage(raw: unknown): void {
    if (typeof raw !== "string") return;
    let parsed: ServerMessage;
    try {
      parsed = JSON.parse(raw) as ServerMessage;
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== "object" || typeof parsed.t !== "string") {
      return;
    }

    switch (parsed.t) {
      case "welcome": {
        this.updateClockOffset(parsed.now);
        // Persist token into handshake so future reconnects resume the exact seat.
        if (this.handshake && this.handshake.t === "hello") {
          this.handshake = {
            ...this.handshake,
            token: parsed.token,
          };
        }
        this.handlers.onWelcome?.(parsed);
        this.handlers.onState?.(parsed.room, parsed.now);
        break;
      }
      case "room": {
        this.updateClockOffset(parsed.now);
        this.handlers.onState?.(parsed.room, parsed.now);
        break;
      }
      case "pulse": {
        this.updateClockOffset(parsed.now);
        this.handlers.onPulse?.(parsed.pulse, parsed.now);
        break;
      }
      case "pong": {
        if (this.pingSentAt > 0) {
          this.roundTripMs = Math.min(5_000, Date.now() - this.pingSentAt);
          this.pingSentAt = 0;
        }
        this.updateClockOffset(parsed.now);
        break;
      }
      case "error": {
        this.handlers.onError?.(parsed.code, parsed.message);
        break;
      }
    }
  }

  private updateClockOffset(serverNow: number): void {
    if (typeof serverNow !== "number" || !Number.isFinite(serverNow)) return;
    // The server stamped `now` about half a round trip ago.
    const sample = serverNow + this.roundTripMs / 2 - Date.now();
    if (!this.hasClockSample || Math.abs(sample - this.clockOffsetMs) > 2_000) {
      this.clockOffsetMs = sample;
      this.hasClockSample = true;
    } else {
      // Smooth rolling average to avoid network jitter spikes in countdown clocks
      this.clockOffsetMs = Math.round(this.clockOffsetMs * 0.75 + sample * 0.25);
    }
  }

  private startPingAndWatchdog(): void {
    this.clearPingAndWatchdog();

    this.pingTimer = window.setInterval(() => this.sendPing(), PING_INTERVAL_MS);

    this.watchdogTimer = window.setInterval(() => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      const silenceMs = Date.now() - this.lastServerActivityMs;
      if (silenceMs >= SILENCE_WATCHDOG_MS) {
        try {
          this.ws.close(4000, "silence_watchdog");
        } catch {
          this.openSocket();
        }
      }
    }, WATCHDOG_CHECK_MS);
  }

  private sendPing(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.send({ t: "ping" })) {
      this.pingSentAt = Date.now();
    }
  }

  private scheduleReconnect(immediate: boolean): void {
    if (this.destroyed) return;
    this.clearReconnectTimer();

    if (immediate) {
      // Close code 1012 (Netlify server restart) reconnects in 0ms!
      this.reconnectAttempt = 0;
      this.reconnectTimer = window.setTimeout(() => {
        this.reconnectTimer = null;
        this.openSocket();
      }, 0);
      return;
    }

    const delay = Math.min(
      MAX_BACKOFF_MS,
      BASE_BACKOFF_MS * Math.pow(2, this.reconnectAttempt),
    );
    this.reconnectAttempt += 1;

    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearPingAndWatchdog(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.watchdogTimer !== null) {
      window.clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearReconnectTimer();
    this.clearPingAndWatchdog();
  }

  private readonly handleVisibilityChange = (): void => {
    if (this.destroyed || typeof document === "undefined") return;
    if (document.visibilityState !== "visible") return;

    if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
      this.reconnectNow();
    } else if (this.ws.readyState === WebSocket.OPEN) {
      this.sendPing();
    }
  };

  private readonly handleOnline = (): void => {
    if (this.destroyed) return;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.reconnectNow();
    }
  };

  private bindEnvironmentListeners(): void {
    if (this.listenersBound || typeof window === "undefined") return;
    this.listenersBound = true;
    document.addEventListener("visibilitychange", this.handleVisibilityChange);
    window.addEventListener("online", this.handleOnline);
  }

  private unbindEnvironmentListeners(): void {
    if (!this.listenersBound || typeof window === "undefined") return;
    this.listenersBound = false;
    document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    window.removeEventListener("online", this.handleOnline);
  }
}

export async function createRoomApi(): Promise<CreateRoomResponse> {
  const res = await fetch("/api/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(text || `Failed to create room (HTTP ${res.status})`);
  }
  return (await res.json()) as CreateRoomResponse;
}

export async function peekRoomApi(code: string): Promise<RoomPeekResponse> {
  const normalized = normalizeCode(code);
  const res = await fetch(`/api/rooms/${encodeURIComponent(normalized)}`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`Failed to peek room ${normalized} (HTTP ${res.status})`);
  }
  return (await res.json()) as RoomPeekResponse;
}

export function reportClientError(payload: ClientErrorPayload): void {
  if (typeof window === "undefined") return;
  const body = JSON.stringify({
    ...payload,
    url: window.location.href,
    userAgent: navigator.userAgent,
    ts: Date.now(),
  });

  try {
    if (typeof navigator.sendBeacon === "function") {
      const blob = new Blob([body], { type: "application/json" });
      if (navigator.sendBeacon("/api/errors", blob)) {
        return;
      }
    }
  } catch {
    // Fall through to keepalive fetch
  }

  try {
    void fetch("/api/errors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Never let telemetry throw inside an error handler.
  }
}
