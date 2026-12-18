import { describe, expect, it, vi } from "vitest";
import { RoomManager, type SocketLike } from "../../server/room-manager";
import {
  createServerRouter,
  ERRORS_TOTAL_LIMIT,
  formatPostmark,
  REQUEST_LIMITS,
} from "../../server/router";
import type {
  CreateRoomResponse,
  HealthResponse,
  RoomPeekResponse,
} from "../../shared/protocol";

describe("server/router", () => {
  it("formats geo postmarks with graceful fallback", () => {
    expect(formatPostmark({ city: "Warsaw", country: { code: "PL" } })).toBe("WARSAW, PL");
    expect(formatPostmark({ city: "San Francisco", country: { code: "US" } })).toBe(
      "SAN FRANCISCO, US",
    );
    expect(formatPostmark(undefined)).toBe("NORTH POLE HUB");
  });

  it("handles POST /api/rooms, GET /api/rooms/:code, GET /api/health, POST /api/errors, and GET /api/ws", async () => {
    const manager = new RoomManager();
    let attached = false;

    const handle = createServerRouter({
      manager,
      runtimeName: "test-runtime",
      region: "local",
      upgradeWebSocket: () => {
        attached = true;
        const dummySocket: SocketLike = {
          readyState: 1,
          send() {},
          close() {},
          onMessage() {},
          onClose() {},
        };
        return {
          socket: dummySocket,
          response: new Response(null, { status: 200 }),
        };
      },
    });

    // POST /api/rooms
    const createRes = await handle(
      new Request("https://example.com/api/rooms", { method: "POST" }),
      { ip: "10.0.0.1", geo: { city: "Warsaw", country: { code: "PL" } } },
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as CreateRoomResponse;
    expect(created.code).toHaveLength(4);
    expect(created.postmark).toBe("WARSAW, PL");

    // GET /api/rooms/:code
    const peekRes = await handle(
      new Request(`https://example.com/api/rooms/${created.code}`),
    );
    expect(peekRes.status).toBe(200);
    const peek = (await peekRes.json()) as RoomPeekResponse;
    expect(peek.exists).toBe(true);
    expect(peek.phase).toBe("lobby");
    // The host's city is for the people at the table, not for anyone with a guessed code.
    expect(peek).not.toHaveProperty("postmark");

    // GET /api/health
    const healthRes = await handle(new Request("https://example.com/api/health"));
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as HealthResponse;
    expect(health.ok).toBe(true);
    expect(health.service).toBe("peel-and-steal");
    expect(health.activeRooms).toBe(1);

    // POST /api/errors
    const errRes = await handle(
      new Request("https://example.com/api/errors", {
        method: "POST",
        body: JSON.stringify({ message: "boom" }),
      }),
    );
    expect(errRes.status).toBe(204);

    // GET /api/ws without Upgrade header -> 426
    const noUpgrade = await handle(
      new Request(`https://example.com/api/ws?code=${created.code}`),
    );
    expect(noUpgrade.status).toBe(426);

    // GET /api/ws with Upgrade: websocket -> upgrades and attaches socket
    const upgraded = await handle(
      new Request(`https://example.com/api/ws?code=${created.code}`, {
        headers: { upgrade: "websocket" },
      }),
    );
    expect(upgraded.status).toBe(200);
    expect(attached).toBe(true);
  });

  it("slows down a script that walks through room codes, not the next visitor", async () => {
    const handle = createServerRouter({ manager: new RoomManager() });
    const peek = (ip: string) =>
      handle(new Request("https://example.com/api/rooms/ABCD"), { ip });
    for (let i = 0; i < REQUEST_LIMITS.peek; i += 1) {
      expect((await peek("10.0.0.1")).status).toBe(200);
    }
    expect((await peek("10.0.0.1")).status).toBe(429);
    expect((await peek("10.0.0.2")).status).toBe(200);
  });

  it("refuses endless connections from one address before opening a socket", async () => {
    let opened = 0;
    const socket: SocketLike = {
      readyState: 1, send() {}, close() {}, onMessage() {}, onClose() {},
    };
    const handle = createServerRouter({
      manager: new RoomManager(),
      upgradeWebSocket: () => {
        opened += 1;
        return { socket, response: new Response(null, { status: 200 }) };
      },
    });
    const connect = () =>
      handle(
        new Request("https://example.com/api/ws?code=ABCD", { headers: { upgrade: "websocket" } }),
        { ip: "10.0.0.1" },
      );
    for (let i = 0; i < REQUEST_LIMITS.connect; i += 1) await connect();
    expect((await connect()).status).toBe(429);
    expect(opened).toBe(REQUEST_LIMITS.connect);
  });

  it("drops error reports past the limit and oversized ones without logging them", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const handle = createServerRouter({ manager: new RoomManager() });
    const report = (ip: string, headers: Record<string, string> = {}) =>
      handle(new Request("https://example.com/api/errors", { method: "POST", body: "boom", headers }), { ip });
    await report("10.0.0.1", { "content-length": "900000" });
    expect(log).toHaveBeenCalledTimes(0);
    for (let i = 0; i < REQUEST_LIMITS.errors + 10; i += 1) await report("10.0.0.1");
    expect(log).toHaveBeenCalledTimes(REQUEST_LIMITS.errors);
    for (let i = 0; i < ERRORS_TOTAL_LIMIT + 10; i += 1) await report(`10.0.1.${i}`);
    expect(log.mock.calls.length).toBeLessThanOrEqual(ERRORS_TOTAL_LIMIT);
    log.mockRestore();
  });
});
