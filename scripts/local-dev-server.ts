import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { WebSocketServer, type WebSocket as WsWebSocket } from "ws";
import { RoomManager, type SocketLike } from "../server/room-manager";
import { createServerRouter } from "../server/router";
import { createMemoryStorage } from "../server/storage";

const PORT = Number(process.env.PORT ?? 8787);
const SERVE_STATIC =
  process.argv.includes("--static") || process.env.SERVE_STATIC === "1";
const DIST_DIR = resolve(import.meta.dirname, "..", "dist");

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".ico": "image/x-icon",
};

// ROOM_RATE_LIMIT lifts the default 25 rooms per hour per address, so automated
// checks can open as many tables as they like. Never set it in production.
const createRateLimit = Number(process.env.ROOM_RATE_LIMIT);
const manager = new RoomManager({
  storage: createMemoryStorage(),
  ...(Number.isFinite(createRateLimit) && createRateLimit > 0 ? { createRateLimit } : {}),
});

const handleApi = createServerRouter({
  manager,
  runtimeName: "local-ws-bridge",
  region: "local",
});

function adaptWsSocket(ws: WsWebSocket): SocketLike {
  return {
    get readyState() {
      return ws.readyState;
    },
    send(data: string) {
      if (ws.readyState === 1) {
        ws.send(data);
      }
    },
    close(code?: number, reason?: string) {
      ws.close(code, reason);
    },
    onMessage(handler: (raw: string) => void) {
      ws.on("message", (data) => {
        handler(typeof data === "string" ? data : data.toString("utf8"));
      });
    },
    onClose(handler: () => void) {
      ws.on("close", () => {
        handler();
      });
    },
  };
}

async function tryServeStatic(pathname: string): Promise<{ body: Buffer; contentType: string } | null> {
  const safePath = pathname === "/" ? "/index.html" : pathname;
  const candidate = resolve(DIST_DIR, `.${safePath}`);
  if (!candidate.startsWith(DIST_DIR)) {
    return null;
  }

  try {
    const info = await stat(candidate);
    if (info.isFile()) {
      const body = await readFile(candidate);
      const ext = extname(candidate).toLowerCase();
      return {
        body,
        contentType: MIME_TYPES[ext] ?? "application/octet-stream",
      };
    }
  } catch {
    // Fall through to SPA fallback if matching scoped routes
  }

  if (pathname === "/" || pathname.startsWith("/r/") || pathname.startsWith("/tv/")) {
    try {
      const indexBody = await readFile(join(DIST_DIR, "index.html"));
      return {
        body: indexBody,
        contentType: "text/html; charset=utf-8",
      };
    } catch {
      return null;
    }
  }

  return null;
}

const httpServer = createServer(async (req, res) => {
  const host = req.headers.host ?? `127.0.0.1:${PORT}`;
  const url = new URL(req.url ?? "/", `http://${host}`);

  if (url.pathname.startsWith("/api/")) {
    const chunks: Buffer[] = [];
    if (req.method !== "GET" && req.method !== "HEAD") {
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
    }

    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (Array.isArray(v)) {
        headers.set(k, v.join(", "));
      } else if (v !== undefined) {
        headers.set(k, v);
      }
    }

    const webReq = new Request(url.toString(), {
      method: req.method ?? "GET",
      headers,
      body: chunks.length > 0 ? Buffer.concat(chunks) : undefined,
    });

    const webRes = await handleApi(webReq, {
      ip: req.socket.remoteAddress ?? "127.0.0.1",
      geo: { city: "Warsaw", country: { code: "PL", name: "Poland" } },
    });

    res.statusCode = webRes.status;
    webRes.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });
    const buf = Buffer.from(await webRes.arrayBuffer());
    res.end(buf);
    return;
  }

  if (SERVE_STATIC) {
    const file = await tryServeStatic(url.pathname);
    if (file) {
      res.statusCode = 200;
      res.setHeader("content-type", file.contentType);
      res.end(file.body);
      return;
    }
  }

  res.statusCode = 404;
  res.setHeader("content-type", "text/plain; charset=utf-8");
  res.end("Not found");
});

const wss = new WebSocketServer({ noServer: true });

httpServer.on("upgrade", (req, socket, head) => {
  const host = req.headers.host ?? `127.0.0.1:${PORT}`;
  const url = new URL(req.url ?? "/", `http://${host}`);
  if (url.pathname !== "/api/ws") {
    socket.destroy();
    return;
  }
  const code = url.searchParams.get("code") ?? "";
  wss.handleUpgrade(req, socket, head, (ws) => {
    manager.attachSocket(code, adaptWsSocket(ws));
  });
});

httpServer.listen(PORT, "127.0.0.1", () => {
  console.log(
    `[peel-and-steal] local server listening on http://127.0.0.1:${PORT}` +
      (createRateLimit > 0 ? ` (room rate limit ${createRateLimit})` : "") +
      (SERVE_STATIC ? ` (serving ${DIST_DIR})` : " (API + WS only)"),
  );
});

process.on("SIGINT", async () => {
  for (const client of wss.clients) {
    client.close(1012, "Server restarting");
  }
  await manager.flushAll();
  httpServer.close(() => process.exit(0));
});
