import { describe, expect, it } from "vitest";
import { RoomManager, type SocketLike } from "../../server/room-manager";
import { createMemoryStorage } from "../../server/storage";
import {
  CLOSE_REMOVED,
  CLOSE_REPLACED,
  CLOSE_ROOM_NOT_FOUND,
  LOBBY_GHOST_MS,
  type ClientMessage,
  type RoomSnapshot,
  type ServerMessage,
} from "../../shared/protocol";

class FakeSocket implements SocketLike {
  readyState = 1;
  sent: ServerMessage[] = [];
  closedWith: { code?: number; reason?: string } | null = null;
  private msgHandlers: Array<(raw: string) => void> = [];
  private closeHandlers: Array<() => void> = [];

  send(data: string): void {
    this.sent.push(JSON.parse(data) as ServerMessage);
  }

  close(code?: number, reason?: string): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.closedWith = { code, reason };
    for (const h of this.closeHandlers) h();
  }

  onMessage(handler: (raw: string) => void): void {
    this.msgHandlers.push(handler);
  }

  onClose(handler: () => void): void {
    this.closeHandlers.push(handler);
  }

  receive(msg: ClientMessage): void {
    const raw = JSON.stringify(msg);
    for (const h of this.msgHandlers) h(raw);
  }

  lastRoom(): RoomSnapshot | null {
    for (let i = this.sent.length - 1; i >= 0; i -= 1) {
      const m = this.sent[i]!;
      if (m.t === "room" || m.t === "welcome") return m.room;
    }
    return null;
  }

  lastError(): Extract<ServerMessage, { t: "error" }> | null {
    for (let i = this.sent.length - 1; i >= 0; i -= 1) {
      const m = this.sent[i]!;
      if (m.t === "error") return m;
    }
    return null;
  }

  welcome(): Extract<ServerMessage, { t: "welcome" }> | null {
    return (
      (this.sent.find((m) => m.t === "welcome") as
        | Extract<ServerMessage, { t: "welcome" }>
        | undefined) ?? null
    );
  }
}

class FakeClock {
  now = 1_000_000;
  private nextId = 1;
  private timers = new Map<number, { at: number; fn: () => void }>();

  setTimer = (fn: () => void, ms: number): unknown => {
    const id = this.nextId++;
    this.timers.set(id, { at: this.now + ms, fn });
    return id;
  };

  clearTimer = (handle: unknown): void => {
    this.timers.delete(handle as number);
  };

  advance(ms: number): void {
    const target = this.now + ms;
    while (true) {
      let earliestId: number | null = null;
      let earliestAt = Infinity;
      for (const [id, entry] of this.timers.entries()) {
        if (entry.at <= target && entry.at < earliestAt) {
          earliestAt = entry.at;
          earliestId = id;
        }
      }
      if (earliestId === null) break;
      const entry = this.timers.get(earliestId)!;
      this.timers.delete(earliestId);
      this.now = entry.at;
      entry.fn();
    }
    this.now = target;
  }
}

function createHarness() {
  const clock = new FakeClock();
  const storage = createMemoryStorage(() => clock.now);
  let seed = 0.37;
  const rng = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  const manager = new RoomManager({
    storage,
    nowFn: () => clock.now,
    rng,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  return { clock, storage, manager };
}


const tick = () => new Promise((r) => setTimeout(r, 0));
async function setup() {
  const h = createHarness();
  const { code, hostKey } = h.manager.createRoom("1.1.1.1");
  const a = new FakeSocket(), b = new FakeSocket();
  h.manager.attachSocket(code, a); h.manager.attachSocket(code, b);
  a.receive({ t: "hello", name: "Ann", hostKey }); b.receive({ t: "hello", name: "Bo" });
  await tick();
  return { ...h, code, hostKey, a, b, pa: a.welcome()!, pb: b.welcome()! };
}
function cold(h: Awaited<ReturnType<typeof setup>>) {
  return new RoomManager({ storage: h.storage, nowFn: () => h.clock.now, setTimer: h.clock.setTimer, clearTimer: h.clock.clearTimer });
}

describe("restart, reconnect and lobby resilience", () => {
  it("a room loaded after a restart mid-round moves on when its time is up", async () => {
    const h = await setup();
    h.a.receive({ t: "start" }); await tick();
    const m2 = cold(h);
    const a2 = new FakeSocket(), b2 = new FakeSocket();
    m2.attachSocket(h.code, a2); m2.attachSocket(h.code, b2);
    a2.receive({ t: "hello", token: h.pa.token }); b2.receive({ t: "hello", token: h.pb.token }); await tick();
    h.clock.advance(30_000);
    expect(["peel", "reveal"]).toContain(a2.lastRoom()!.phase);
  });

  it("a deadline that passed during the restart moves the room on at once", async () => {
    const h = await setup();
    h.a.receive({ t: "start" }); await tick();
    h.clock.now += 60_000; // the instance was down for a minute
    const m2 = cold(h);
    const a2 = new FakeSocket();
    m2.attachSocket(h.code, a2);
    a2.receive({ t: "hello", token: h.pa.token }); await tick();
    h.clock.advance(1);
    expect(a2.lastRoom()!.phase).toBe("peel");
  });

  it("after a restart during the snatch window the host can still go on", async () => {
    const h = await setup();
    h.a.receive({ t: "start" }); await tick();
    h.a.receive({ t: "bid", amount: 2 }); h.b.receive({ t: "bid", amount: 1 }); await tick();
    h.clock.advance(3000 + 3500);
    expect(h.a.lastRoom()!.phase).toBe("reveal");
    const m2 = cold(h);
    const a2 = new FakeSocket(); m2.attachSocket(h.code, a2);
    a2.receive({ t: "hello", token: h.pa.token }); await tick();
    h.clock.advance(10_000);
    a2.receive({ t: "next" }); await tick();
    expect(a2.lastRoom()!.phase).toBe("round");
    expect(a2.lastRoom()!.round).toBe(2);
  });

  it("two first connections to a cold instance share one room", async () => {
    const h = await setup();
    const m2 = cold(h);
    const s1 = new FakeSocket(), s2 = new FakeSocket();
    m2.attachSocket(h.code, s1); m2.attachSocket(h.code, s2);
    s1.receive({ t: "hello", token: h.pa.token }); s2.receive({ t: "hello", token: h.pb.token });
    await tick();
    const room = s2.lastRoom()!;
    expect(room.players.find((p) => p.id === h.pa.you)!.connected).toBe(true);
  });

  it("a removed device cannot rejoin, and is told to stop", async () => {
    const h = await setup();
    h.a.receive({ t: "remove", player: h.pb.you }); await tick();
    expect(h.b.closedWith?.code).toBe(CLOSE_REMOVED);
    const b2 = new FakeSocket(); h.manager.attachSocket(h.code, b2);
    b2.receive({ t: "hello", name: "Bo", token: h.pb.token }); await tick();
    expect(b2.welcome()).toBeNull();
    expect(b2.lastError()?.code).toBe("removed");
    expect(b2.closedWith?.code).toBe(CLOSE_REMOVED);
  });

  it("a second tab takes the seat over and the first one is told to stop", async () => {
    const h = await setup();
    const t2 = new FakeSocket(); h.manager.attachSocket(h.code, t2);
    t2.receive({ t: "hello", token: h.pb.token }); await tick();
    expect(h.b.closedWith?.code).toBe(CLOSE_REPLACED);
    expect(t2.welcome()?.you).toBe(h.pb.you);
  });

  it("an unknown room closes the socket for good", async () => {
    const h = createHarness();
    const s = new FakeSocket(); h.manager.attachSocket("ZZZZ", s);
    s.receive({ t: "hello", name: "Ann" }); await tick();
    expect(s.lastError()?.code).toBe("room_not_found");
    expect(s.closedWith?.code).toBe(CLOSE_ROOM_NOT_FOUND);
  });

  it("invisible and look-alike names are refused", async () => {
    const h = await setup();
    const c = new FakeSocket(); h.manager.attachSocket(h.code, c);
    c.receive({ t: "hello", name: "\u200B\u2060\uFEFF" }); await tick();
    expect(c.welcome()).toBeNull();
    const d = new FakeSocket(); h.manager.attachSocket(h.code, d);
    d.receive({ t: "hello", name: "Ann\u200B" }); await tick();
    expect(d.lastError()?.code).toBe("name_taken");
    const e = new FakeSocket(); h.manager.attachSocket(h.code, e);
    e.receive({ t: "hello", name: "\u{1F384}".repeat(16) }); await tick();
    expect(e.welcome()).not.toBeNull(); // 16 emoji are 16 characters
  });

  it("a second hello on the same socket does not add a seat", async () => {
    const h = await setup();
    const c = new FakeSocket(); h.manager.attachSocket(h.code, c);
    c.receive({ t: "hello", name: "X1" }); c.receive({ t: "hello", name: "X2" }); await tick();
    expect(h.a.lastRoom()!.players.filter((p) => p.name.startsWith("X"))).toHaveLength(1);
    c.close();
    expect(h.a.lastRoom()!.players.filter((p) => p.name.startsWith("X") && p.connected)).toHaveLength(0);
  });

  it("leaving the lobby frees the seat, so one person cannot start alone", async () => {
    const h = await setup();
    h.b.receive({ t: "leave" }); await tick();
    expect(h.a.lastRoom()!.players).toHaveLength(1);
    h.a.receive({ t: "start" }); await tick();
    expect(h.a.lastRoom()!.phase).toBe("lobby");
  });

  it("a closed socket keeps its lobby seat for a refresh, then the seat is freed", async () => {
    const h = await setup();
    h.b.close(); await tick();
    const b2 = new FakeSocket(); h.manager.attachSocket(h.code, b2);
    b2.receive({ t: "hello", token: h.pb.token }); await tick();
    expect(b2.welcome()?.you).toBe(h.pb.you); // a refresh gets the same seat back
    b2.close(); await tick();
    h.clock.advance(LOBBY_GHOST_MS + 1);
    const c = new FakeSocket(); h.manager.attachSocket(h.code, c);
    c.receive({ t: "hello", name: "Bo" }); await tick();
    expect(c.welcome()).not.toBeNull(); // the name is free again
    expect(c.welcome()!.room.players.map((p) => p.name)).toEqual(["Ann", "Bo"]);
  });

  it("start keeps a seat that just lost its socket but not a long-gone one", async () => {
    const h = await setup();
    h.b.close(); await tick();
    h.clock.advance(LOBBY_GHOST_MS + 1);
    h.a.receive({ t: "start" }); await tick();
    expect(h.a.lastRoom()!.phase).toBe("lobby");
    expect(h.a.lastRoom()!.players).toHaveLength(1);
  });

  it("bids are saved as they happen", async () => {
    const h = await setup();
    h.a.receive({ t: "start" }); await tick();
    h.a.receive({ t: "bid", amount: 2 }); await tick();
    const saved = await h.storage.load(h.code);
    expect(saved!.bids?.[h.pa.you]).toBe(2);
  });
});
