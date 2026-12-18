import type { HealthResponse } from "../shared/protocol";
import { createRateLimiter } from "./rate-limit";
import {
  RoomManager,
  RoomManagerError,
  type SocketLike,
} from "./room-manager";

export interface RouterContext {
  ip?: string;
  geo?: {
    city?: string;
    country?: {
      code?: string;
      name?: string;
    };
  };
  waitUntil?: (promise: Promise<unknown>) => void;
}

export interface UpgradeResult {
  socket: SocketLike;
  response: Response;
}

export interface CreateServerRouterOptions {
  manager: RoomManager;
  upgradeWebSocket?: (req: Request) => UpgradeResult;
  runtimeName?: string;
  region?: string;
  startedAt?: number;
}

const MINUTE_MS = 60_000;
/**
 * Per address and minute. A full table on one Wi-Fi shares an address, so a
 * party with everyone reconnecting at once stays far below these; a script
 * walking through room codes does not.
 */
export const REQUEST_LIMITS = { peek: 60, connect: 120, errors: 20 } as const;
/** Error reports from everyone together, so many addresses cannot flood the log. */
export const ERRORS_TOTAL_LIMIT = 200;
const MAX_ERROR_BODY_BYTES = 8_000;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export function formatPostmark(geo?: RouterContext["geo"]): string {
  const city = geo?.city?.trim();
  const countryCode = geo?.country?.code?.trim();
  const countryName = geo?.country?.name?.trim();

  if (city && countryCode) {
    return `${city}, ${countryCode}`.toUpperCase();
  }
  if (city && countryName) {
    return `${city}, ${countryName}`.toUpperCase();
  }
  if (city) {
    return city.toUpperCase();
  }
  if (countryName) {
    return countryName.toUpperCase();
  }
  return "NORTH POLE HUB";
}

function extractClientIp(req: Request, ctx?: RouterContext): string {
  if (ctx?.ip) return ctx.ip;
  const nf = req.headers.get("x-nf-client-connection-ip");
  if (nf) return nf.trim();
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0]?.trim() || "unknown";
  return "unknown";
}

export function createServerRouter(options: CreateServerRouterOptions) {
  const {
    manager,
    upgradeWebSocket,
    runtimeName = "netlify-server",
    region = process.env.AWS_REGION || process.env.NETLIFY_REGION || "local",
    startedAt = Date.now(),
  } = options;

  const allowPeek = createRateLimiter(REQUEST_LIMITS.peek, MINUTE_MS);
  const allowConnect = createRateLimiter(REQUEST_LIMITS.connect, MINUTE_MS);
  const allowErrors = createRateLimiter(REQUEST_LIMITS.errors, MINUTE_MS);
  const allowErrorsTotal = createRateLimiter(ERRORS_TOTAL_LIMIT, MINUTE_MS);

  const tooMany = () =>
    jsonResponse({ error: "rate_limited", message: "Too many requests. Please wait a minute." }, 429);

  return async function handleRequest(
    req: Request,
    ctx?: RouterContext,
  ): Promise<Response> {
    const url = new URL(req.url);
    const { pathname } = url;
    const method = req.method.toUpperCase();

    // GET /api/health
    if (method === "GET" && pathname === "/api/health") {
      const stats = manager.getStats();
      const body: HealthResponse = {
        ok: true,
        service: "peel-and-steal",
        runtime: runtimeName,
        region,
        activeRooms: stats.activeRooms,
        activeSockets: stats.activeSockets,
        storageMode: stats.storageMode,
        uptimeSec: Math.max(0, Math.floor((Date.now() - startedAt) / 1000)),
      };
      return jsonResponse(body, 200);
    }

    // POST /api/rooms
    if (method === "POST" && pathname === "/api/rooms") {
      try {
        const ip = extractClientIp(req, ctx);
        const postmark = formatPostmark(ctx?.geo);
        const created = manager.createRoom(ip, postmark);
        return jsonResponse(created, 201);
      } catch (err) {
        if (err instanceof RoomManagerError && err.code === "rate_limited") {
          return jsonResponse({ error: err.code, message: err.message }, 429);
        }
        return jsonResponse({ error: "internal", message: "Could not create room." }, 500);
      }
    }

    // GET /api/rooms/:code
    const roomMatch = pathname.match(/^\/api\/rooms\/([A-Za-z0-9_-]{1,12})$/);
    if (method === "GET" && roomMatch) {
      if (!allowPeek(extractClientIp(req, ctx))) return tooMany();
      const code = roomMatch[1]!;
      const peek = await manager.peekRoom(code);
      return jsonResponse(peek, 200);
    }

    // POST /api/errors
    if (method === "POST" && pathname === "/api/errors") {
      // Client error reports land in the function log, capped so a large or
      // hostile body cannot flood it. Nothing is stored.
      const length = Number(req.headers.get("content-length") ?? 0);
      if (
        length > MAX_ERROR_BODY_BYTES ||
        !allowErrors(extractClientIp(req, ctx)) ||
        !allowErrorsTotal("all")
      ) {
        return new Response(null, { status: 204 });
      }
      try {
        const body = (await req.text()).slice(0, 4000);
        if (body) console.error(`[client-error] ${body.replace(/\s+/g, " ")}`);
      } catch {
        // Ignore malformed body
      }
      return new Response(null, { status: 204 });
    }

    // GET /api/ws?code=CODE
    if (method === "GET" && pathname === "/api/ws") {
      const upgradeHeader = req.headers.get("upgrade")?.toLowerCase();
      if (upgradeHeader !== "websocket" || !upgradeWebSocket) {
        return jsonResponse(
          { error: "upgrade_required", message: "WebSocket upgrade required." },
          426,
        );
      }
      if (!allowConnect(extractClientIp(req, ctx))) return tooMany();
      const code = url.searchParams.get("code") ?? "";
      const { socket, response } = upgradeWebSocket(req);
      manager.attachSocket(code, socket, ctx?.waitUntil);
      return response;
    }

    return jsonResponse({ error: "not_found", message: "Route not found." }, 404);
  };
}
