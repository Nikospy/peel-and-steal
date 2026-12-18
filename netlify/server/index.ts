import {
  getWebSockets,
  onHealthCheck,
  onShutdown,
  onStart,
  upgradeWebSocket,
  type Config,
  type Context,
  type WebSocket as NetlifyWebSocket,
} from "@netlify/server";
import { RoomManager, type SocketLike } from "../../server/room-manager";
import { createServerRouter } from "../../server/router";
import { createDefaultStorage } from "../../server/storage";

export const config: Config = {
  path: "/api/*",
  scale: {
    min: 0,
    max: 1,
  },
};

const MAX_SOCKET_CAPACITY = 200;

const manager = new RoomManager({
  storage: createDefaultStorage(),
});

function adaptNetlifySocket(ws: NetlifyWebSocket): SocketLike {
  return {
    get readyState() {
      return ws.readyState;
    },
    send(data: string) {
      ws.send(data);
    },
    close(code?: number, reason?: string) {
      ws.close(code, reason);
    },
    onMessage(handler: (raw: string) => void) {
      ws.addEventListener("message", (event) => {
        const messageEvent = event as MessageEvent;
        const payload =
          typeof messageEvent.data === "string"
            ? messageEvent.data
            : String(messageEvent.data ?? "");
        handler(payload);
      });
    },
    onClose(handler: () => void) {
      ws.addEventListener("close", () => {
        handler();
      });
    },
  };
}

const handleRequest = createServerRouter({
  manager,
  runtimeName: "netlify-server",
  upgradeWebSocket: (req: Request) => {
    const { socket, response } = upgradeWebSocket(req, { idleTimeout: 30 });
    return {
      socket: adaptNetlifySocket(socket),
      response,
    };
  },
});

onStart(() => {
  // Instance initialized; rooms hydrate lazily from Netlify Blobs on demand.
});

onHealthCheck(() => {
  const stats = manager.getStats();
  return {
    utilization: {
      sockets: Math.min(1, stats.activeSockets / MAX_SOCKET_CAPACITY),
    },
    namedMetrics: {
      active_rooms: stats.activeRooms,
      active_sockets: stats.activeSockets,
    },
  };
});

onShutdown(async ({ drained }) => {
  for (const ws of getWebSockets()) {
    try {
      ws.close(1012, "Server restarting");
    } catch {
      // Ignore close errors during shutdown
    }
  }
  await drained;
  await manager.flushAll();
});

export default async function handler(
  req: Request,
  context: Context,
): Promise<Response> {
  return handleRequest(req, {
    ip: context.ip,
    geo: context.geo,
    waitUntil: (promise) => context.waitUntil(promise),
  });
}
