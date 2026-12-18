import { describe, expect, it, vi } from "vitest";
import { RoomManager, type SocketLike } from "../../server/room-manager";
import { createMemoryStorage } from "../../server/storage";
import {
  ALL_PICKED_SHORTEN_MS,
  HOST_GRACE_MS,
  PEEL_DURATION_MS,
  REVEAL_READ_MS,
  SNATCH_WINDOW_MS,
  TOTAL_ROUNDS,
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

describe("RoomManager", () => {
  it("keeps bids secret, races tied top bids to tear, and settles a snatch race", async () => {
    const { clock, manager } = createHarness();
    const { code, hostKey } = manager.createRoom("1.2.3.4", "WARSAW, PL");

    const s1 = new FakeSocket();
    const s2 = new FakeSocket();
    const s3 = new FakeSocket();
    const tv = new FakeSocket();
    for (const s of [s1, s2, s3, tv]) manager.attachSocket(code, s);

    s1.receive({ t: "hello", name: "Alice", avatar: "mochi-cat", hostKey });
    s2.receive({ t: "hello", name: "Bob", avatar: "puffer-fox" });
    s3.receive({ t: "hello", name: "Cara", avatar: "cloud-bunny" });
    tv.receive({ t: "watch" });
    await Promise.resolve();

    const p1 = s1.welcome()!.you;
    const p2 = s2.welcome()!.you;
    const p3 = s3.welcome()!.you;

    // Cara drops before the start: she must not hold up the 3 s shortcut.
    s3.close();
    s1.receive({ t: "start" });
    await Promise.resolve();

    const r1 = s1.lastRoom()!;
    expect(r1.phase).toBe("round");
    expect(r1.gift).toBeNull();
    expect(r1.boxClue).not.toBeNull();
    expect(r1.players.every((p) => p.ribbons === 10 && p.score === 10)).toBe(true);
    expect(tv.lastRoom()!.youBid).toBeNull();

    // A bid over the cap is refused.
    s1.receive({ t: "bid", amount: 6 });
    await Promise.resolve();
    expect(s1.lastError()?.code).toBe("bad_bid");

    s1.receive({ t: "bid", amount: 3 });
    s2.receive({ t: "bid", amount: 3 });
    await Promise.resolve();

    // Each phone sees its own bid; the table sees only who has locked in.
    expect(s1.lastRoom()!.youBid).toBe(3);
    expect(s2.lastRoom()!.youBid).toBe(3);
    expect(tv.lastRoom()!.lockedIds.sort()).toEqual([p1, p2].sort());
    expect(JSON.stringify(tv.lastRoom())).not.toContain('"bids"');
    expect(s1.lastRoom()!.deadline).toBe(clock.now + ALL_PICKED_SHORTEN_MS);

    // Tied at 3: both may tear; Bob is first and owns it.
    clock.advance(ALL_PICKED_SHORTEN_MS);
    const peel = s1.lastRoom()!;
    expect(peel.phase).toBe("peel");
    expect(peel.contenders.sort()).toEqual([p1, p2].sort());
    expect(peel.topBid).toBe(3);

    s2.receive({ t: "peeled" });
    s1.receive({ t: "peeled" });
    await Promise.resolve();

    const rev = s1.lastRoom()!;
    expect(rev.phase).toBe("reveal");
    expect(rev.reveal?.ownerId).toBe(p2);
    expect(rev.reveal?.ownerReason).toBe("race");
    expect(rev.reveal?.bids).toEqual({ [p1]: 3, [p2]: 3, [p3]: 0 });
    expect(rev.players.find((p) => p.id === p2)?.ribbons).toBe(7);
    const isCursed = rev.reveal!.gift.rarity === "cursed";

    if (!isCursed) {
      expect(rev.snatchDeadline).toBe(clock.now + SNATCH_WINDOW_MS);
      // Cara comes back; Alice and Cara race to snatch. Alice is first and pays Bob 4.
      const s3Re = new FakeSocket();
      manager.attachSocket(code, s3Re);
      s3Re.receive({ t: "hello", token: s3.welcome()!.token });
      await Promise.resolve();
      expect(s3Re.welcome()!.you).toBe(p3);

      s1.receive({ t: "snatch" });
      s3Re.receive({ t: "snatch" });
      await Promise.resolve();

      const after = s1.lastRoom()!;
      expect(after.reveal?.ownerId).toBe(p1);
      expect(after.reveal?.snatchCost).toBe(4);
      expect(after.players.find((p) => p.id === p1)?.ribbons).toBe(6);
      expect(after.players.find((p) => p.id === p2)?.ribbons).toBe(11);
      expect(after.players.find((p) => p.id === p1)?.snatchesLeft).toBe(0);
      expect(after.snatchDeadline).toBeNull();
      expect(s3Re.lastError()?.code).toBe("snatch_unavailable");
    } else {
      // A curse cannot be snatched; only its owner can stamp it onto someone.
      s1.receive({ t: "snatch" });
      await Promise.resolve();
      expect(s1.lastError()?.code).toBe("snatch_unavailable");
      s2.receive({ t: "pass_curse", target: p1 });
      await Promise.resolve();
      expect(s1.lastRoom()!.reveal?.ownerId).toBe(p1);
    }
  });

  it("lets the raccoon run off with a box nobody bid on: no owner, no price", async () => {
    const { clock, manager } = createHarness();
    const { code, hostKey } = manager.createRoom("1.2.3.4");
    const s1 = new FakeSocket();
    const s2 = new FakeSocket();
    manager.attachSocket(code, s1);
    manager.attachSocket(code, s2);
    s1.receive({ t: "hello", name: "Ann", hostKey });
    s2.receive({ t: "hello", name: "Bo" });
    await Promise.resolve();
    s1.receive({ t: "start" });
    await Promise.resolve();

    s1.receive({ t: "bid", amount: 0 });
    s2.receive({ t: "bid", amount: 0 });
    await Promise.resolve();
    clock.advance(ALL_PICKED_SHORTEN_MS);
    const peel = s1.lastRoom()!;
    expect(peel.phase).toBe("peel");
    expect(peel.contenders).toHaveLength(0);
    clock.advance(PEEL_DURATION_MS);

    const room = s1.lastRoom()!;
    const rev = room.reveal!;
    expect(rev.ownerReason).toBe("unclaimed");
    expect(rev.ownerId).toBeNull();
    expect(rev.price).toBe(0);
    expect(room.snatchDeadline).toBeNull();
    expect(room.players.every((p) => p.shelf.length === 0 && p.ribbons === 10)).toBe(true);
  });

  it("weighs the box for everyone but tells each shaker alone what they heard, three shakes at most", async () => {
    const { clock, manager } = createHarness();
    const { code, hostKey } = manager.createRoom("1.2.3.4");
    const s1 = new FakeSocket();
    const s2 = new FakeSocket();
    const tv = new FakeSocket();
    manager.attachSocket(code, s1);
    manager.attachSocket(code, s2);
    manager.attachSocket(code, tv);
    s1.receive({ t: "hello", name: "Ann", hostKey });
    s2.receive({ t: "hello", name: "Bo" });
    tv.receive({ t: "watch" });
    await Promise.resolve();
    s1.receive({ t: "start" });
    await Promise.resolve();

    const clue = s1.lastRoom()!.boxClue!;
    expect(clue.weightLb).toBeGreaterThanOrEqual(0.3);
    expect(clue.weightLb).toBeLessThanOrEqual(3.9);
    expect(clue.weight).toBe(`${clue.weightLb.toFixed(1)} lb`);
    expect(clue.seriesLabel).toMatch(/^(COZY|TECH|TREAT) SERIES$/);
    expect(s2.lastRoom()!.boxClue!.weightLb).toBe(clue.weightLb);

    for (let i = 0; i < 5; i += 1) {
      s1.receive({ t: "shake" });
      await Promise.resolve();
      clock.advance(1100);
    }
    const heard = s1.lastRoom()!.youShakes;
    expect(heard).toHaveLength(3);
    for (const sound of heard) expect(["rustle", "clunk", "thud", "sparkle", "groan"]).toContain(sound);
    expect(s2.lastRoom()!.youShakes).toEqual([]);
    expect(tv.lastRoom()!.youShakes).toEqual([]);
    expect(tv.lastRoom()!.gift).toBeNull();

    // The table sees how many times Ann shook, and which shake each one was, never what she heard.
    const ann = s1.welcome()!.you;
    expect(tv.lastRoom()!.shakeCounts).toEqual({ [ann]: 3 });
    expect(s2.lastRoom()!.shakeCounts).toEqual({ [ann]: 3 });
    const pulses = tv.sent.flatMap((m) =>
      m.t === "pulse" && m.pulse.kind === "shake" ? [m.pulse] : [],
    );
    expect(pulses.map((p) => p.nth)).toEqual([1, 2, 3]);
    for (const p of pulses) expect(JSON.stringify(p)).not.toMatch(/rustle|clunk|thud|sparkle|groan/);

    // At the reveal the count stays on record next to the bids.
    s1.receive({ t: "bid", amount: 1 });
    s2.receive({ t: "bid", amount: 0 });
    await Promise.resolve();
    clock.advance(4000);
    s1.receive({ t: "peeled" });
    await Promise.resolve();
    clock.advance(4000);
    const reveal = tv.lastRoom()!.reveal!;
    expect(reveal.shakes).toEqual({ [ann]: 3, [s2.welcome()!.you]: 0 });
    expect(tv.lastRoom()!.shakeCounts).toEqual({});
  });

  it("passes a curse on with the stamp", async () => {
    const { clock, manager } = createHarness();
    const { code, hostKey } = manager.createRoom("1.2.3.4");
    const s1 = new FakeSocket();
    const s2 = new FakeSocket();
    manager.attachSocket(code, s1);
    manager.attachSocket(code, s2);
    s1.receive({ t: "hello", name: "Ann", hostKey });
    s2.receive({ t: "hello", name: "Bo" });
    await Promise.resolve();
    const p1 = s1.welcome()!.you;
    const p2 = s2.welcome()!.you;
    s1.receive({ t: "start" });
    await Promise.resolve();

    // Ann wins every box for 1 until a cursed one comes up.
    for (let r = 1; r <= TOTAL_ROUNDS; r += 1) {
      s1.receive({ t: "bid", amount: 1 });
      s2.receive({ t: "bid", amount: 0 });
      await Promise.resolve();
      clock.advance(ALL_PICKED_SHORTEN_MS);
      s1.receive({ t: "peeled" });
      await Promise.resolve();
      const rev = s1.lastRoom()!;
      expect(rev.reveal?.ownerId).toBe(p1);
      if (rev.reveal!.gift.rarity === "cursed") {
        expect(rev.snatchDeadline).not.toBeNull();
        s2.receive({ t: "pass_curse", target: p1 });
        await Promise.resolve();
        expect(s2.lastError()?.code).toBe("snatch_unavailable");
        s1.receive({ t: "pass_curse", target: p2 });
        await Promise.resolve();
        const after = s1.lastRoom()!;
        expect(after.reveal?.ownerId).toBe(p2);
        expect(after.reveal?.cursePassedTo).toBe(p2);
        expect(after.players.find((p) => p.id === p2)?.shelf.some((g) => g.rarity === "cursed")).toBe(true);
        expect(after.players.find((p) => p.id === p1)?.snatchesLeft).toBe(0);
        expect(s2.sent.some((m) => m.t === "pulse" && m.pulse.kind === "curse_passed")).toBe(true);
        return;
      }
      if (rev.snatchDeadline !== null) clock.advance(SNATCH_WINDOW_MS);
      s1.receive({ t: "next" });
      await Promise.resolve();
    }
    throw new Error("the draw always holds a cursed gift");
  });

  it("keeps the host seat through a short drop, hands it on after the grace, and gives it back to the creator", async () => {
    const { manager, clock } = createHarness();
    const { code, hostKey } = manager.createRoom("1.2.3.4");

    const s1 = new FakeSocket();
    const s2 = new FakeSocket();
    manager.attachSocket(code, s1);
    manager.attachSocket(code, s2);

    s1.receive({ t: "hello", name: "Host", hostKey });
    s2.receive({ t: "hello", name: "Guest" });
    await Promise.resolve();

    const p1 = s1.welcome()!.you;
    const p1Token = s1.welcome()!.token;
    const p2 = s2.welcome()!.you;
    const hostOf = (s: FakeSocket) => s.lastRoom()!.players.find((p) => p.isHost)?.id;
    expect(hostOf(s1)).toBe(p1);

    // A one-second drop: the seat waits, and the host is back as host.
    s1.close();
    clock.advance(1000);
    expect(hostOf(s2)).toBe(p1);
    const s1b = new FakeSocket();
    manager.attachSocket(code, s1b);
    s1b.receive({ t: "hello", token: p1Token, hostKey });
    await Promise.resolve();
    expect(s1b.welcome()!.you).toBe(p1);
    expect(hostOf(s1b)).toBe(p1);
    clock.advance(HOST_GRACE_MS * 2);
    expect(hostOf(s2)).toBe(p1);
    expect(s2.sent.some((m) => m.t === "pulse" && m.pulse.kind === "host_changed")).toBe(false);

    // Gone for longer than the grace: the seat passes to the guest.
    s1b.close();
    clock.advance(HOST_GRACE_MS + 1);
    expect(hostOf(s2)).toBe(p2);
    expect(s2.sent.some((m) => m.t === "pulse" && m.pulse.kind === "host_changed")).toBe(true);

    // The creator comes back with the table's host key and takes the seat back.
    const s1c = new FakeSocket();
    manager.attachSocket(code, s1c);
    s1c.receive({ t: "hello", token: p1Token, hostKey });
    await Promise.resolve();
    expect(s1c.welcome()!.you).toBe(p1);
    expect(hostOf(s2)).toBe(p1);
  });

  it("moves a reveal on by itself, and waits when nobody is at the table", async () => {
    const { manager, clock } = createHarness();
    const { code, hostKey } = manager.createRoom("1.2.3.4");
    const s1 = new FakeSocket();
    const s2 = new FakeSocket();
    manager.attachSocket(code, s1);
    manager.attachSocket(code, s2);
    s1.receive({ t: "hello", name: "Ann", hostKey });
    s2.receive({ t: "hello", name: "Bo" });
    await Promise.resolve();
    const token1 = s1.welcome()!.token;

    s1.receive({ t: "start" });
    await Promise.resolve();
    s1.receive({ t: "bid", amount: 1 });
    s2.receive({ t: "bid", amount: 0 });
    await Promise.resolve();
    clock.advance(ALL_PICKED_SHORTEN_MS + PEEL_DURATION_MS + 10);
    expect(s2.lastRoom()!.phase).toBe("reveal");
    const deadline = s2.lastRoom()!.deadline;
    expect(deadline).not.toBeNull();
    clock.advance(SNATCH_WINDOW_MS + REVEAL_READ_MS + 10);
    expect(s2.lastRoom()!.phase).toBe("round");
    expect(s2.lastRoom()!.round).toBe(2);

    // Everyone leaves during the next reveal: the table waits for them.
    s1.receive({ t: "bid", amount: 1 });
    s2.receive({ t: "bid", amount: 0 });
    await Promise.resolve();
    clock.advance(ALL_PICKED_SHORTEN_MS + PEEL_DURATION_MS + 10);
    expect(s1.lastRoom()!.phase).toBe("reveal");
    s1.close();
    s2.close();
    clock.advance(60_000);
    const back = new FakeSocket();
    manager.attachSocket(code, back);
    back.receive({ t: "hello", token: token1, hostKey });
    await Promise.resolve();
    expect(back.lastRoom()!.phase).toBe("reveal");
    expect(back.lastRoom()!.round).toBe(2);
    expect(back.lastRoom()!.deadline).not.toBeNull();
    clock.advance(REVEAL_READ_MS + 10);
    expect(back.lastRoom()!.round).toBe(3);
  });

  it("rejects duplicate names, 9th player, and late joins after start", async () => {
    const { manager } = createHarness();
    const { code, hostKey } = manager.createRoom("1.2.3.4");

    const sockets: FakeSocket[] = [];
    for (let i = 0; i < 8; i += 1) {
      const s = new FakeSocket();
      manager.attachSocket(code, s);
      s.receive({ t: "hello", name: `P${i + 1}`, hostKey: i === 0 ? hostKey : undefined });
      sockets.push(s);
    }
    await Promise.resolve();

    // 9th player -> room_full
    const s9 = new FakeSocket();
    manager.attachSocket(code, s9);
    s9.receive({ t: "hello", name: "Ninth" });
    await Promise.resolve();
    expect(s9.lastError()?.code).toBe("room_full");

    // Create another room for duplicate name + late join
    const r2 = manager.createRoom("1.2.3.4");
    const a = new FakeSocket();
    const b = new FakeSocket();
    const c = new FakeSocket();
    manager.attachSocket(r2.code, a);
    manager.attachSocket(r2.code, b);
    manager.attachSocket(r2.code, c);

    a.receive({ t: "hello", name: "Alex", hostKey: r2.hostKey });
    b.receive({ t: "hello", name: "alex" });
    await Promise.resolve();
    expect(b.lastError()?.code).toBe("name_taken");

    b.receive({ t: "hello", name: "Sam" });
    await Promise.resolve();
    a.receive({ t: "start" });
    await Promise.resolve();

    c.receive({ t: "hello", name: "Late" });
    await Promise.resolve();
    expect(c.lastError()?.code).toBe("started");
  });

  it("plays a full 8-round game to the end with awards, resets on again, and hydrates from storage", async () => {
    const { clock, storage, manager } = createHarness();
    const { code, hostKey } = manager.createRoom("1.2.3.4", "TOKYO, JP");

    const s1 = new FakeSocket();
    const s2 = new FakeSocket();
    manager.attachSocket(code, s1);
    manager.attachSocket(code, s2);

    s1.receive({ t: "hello", name: "Maya", hostKey });
    s2.receive({ t: "hello", name: "Leo" });
    await Promise.resolve();

    const p1 = s1.welcome()!.you;

    s1.receive({ t: "start" });
    await Promise.resolve();

    for (let r = 1; r <= TOTAL_ROUNDS; r += 1) {
      s1.receive({ t: "bid", amount: 1 });
      s2.receive({ t: "bid", amount: 0 });
      await Promise.resolve();

      clock.advance(ALL_PICKED_SHORTEN_MS);
      clock.advance(PEEL_DURATION_MS);

      expect(s1.lastRoom()!.phase).toBe("reveal");
      expect(s1.lastRoom()!.reveal?.ownerId).toBe(p1);

      if (s1.lastRoom()!.snatchDeadline !== null) {
        clock.advance(SNATCH_WINDOW_MS);
      }

      s1.receive({ t: "next" });
      await Promise.resolve();
    }

    const endSnap = s1.lastRoom()!;
    expect(endSnap.phase).toBe("end");
    expect(endSnap.history).toHaveLength(TOTAL_ROUNDS);
    expect(endSnap.awards.length).toBeGreaterThan(0);
    const maya = endSnap.players.find((p) => p.id === p1)!;
    expect(maya.ribbons).toBe(10 - TOTAL_ROUNDS);
    expect(maya.shelf).toHaveLength(TOTAL_ROUNDS);
    expect(endSnap.awards.some((a) => a.id === "bargain_hunter")).toBe(true);

    // Flush & hydrate into a cold RoomManager instance
    await manager.flushAll();
    const coldManager = new RoomManager({ storage, nowFn: () => clock.now });
    const peek = await coldManager.peekRoom(code);
    expect(peek.exists).toBe(true);
    expect(peek.phase).toBe("end");
    // The postmark survives the restart, for people at the table only.
    const coldTv = new FakeSocket();
    coldManager.attachSocket(code, coldTv);
    coldTv.receive({ t: "watch" });
    await vi.waitFor(() => expect(coldTv.lastRoom()?.postmark).toBe("TOKYO, JP"));

    // Reset with again
    s1.receive({ t: "again" });
    await Promise.resolve();
    const lobbySnap = s1.lastRoom()!;
    expect(lobbySnap.phase).toBe("lobby");
    expect(lobbySnap.round).toBe(0);
    expect(lobbySnap.players.every((p) => p.ribbons === 10 && p.shelf.length === 0)).toBe(true);
  });
});
