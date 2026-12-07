// Custom server: Next.js + realtime WebSocket hub on the same port.
//   node server.mjs          -> dev mode (hot reload)
//   node server.mjs --prod   -> production (run `next build` first)
import { createServer } from "node:http";
import path from "node:path";
import next from "next";
import nextEnv from "@next/env"; // ships with Next; loads .env.local for the realtime hub too
import { Hub } from "./realtime/hub.mjs";

const prod = process.argv.includes("--prod") || process.env.NODE_ENV === "production";
nextEnv.loadEnvConfig(process.cwd(), !prod);
const port = Number(process.env.PORT ?? 3000);
const hostname = process.env.HOST ?? "0.0.0.0";

const app = next({ dev: !prod, hostname, port });
const handle = app.getRequestHandler();
await app.prepare();

const hub = new Hub({ dataDir: path.join(process.cwd(), "data") });
const nextUpgrade = typeof app.getUpgradeHandler === "function" ? app.getUpgradeHandler() : null;

const server = createServer((req, res) => handle(req, res));
server.on("upgrade", (req, socket, head) => {
  if (req.url?.startsWith("/ws")) return hub.handleUpgrade(req, socket, head);
  if (nextUpgrade) return nextUpgrade(req, socket, head); // Next dev hot-reload socket
  socket.destroy();
});

server.listen(port, hostname, () => {
  console.log(`> Discord Gather sẵn sàng tại http://localhost:${port} (${prod ? "production" : "dev"})`);
  loadChannels();
});

// The hub decides channel permissions from the server's own Discord snapshot, never from the browser.
async function loadChannels() {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/discord`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    hub.setChannels(await res.json());
    setTimeout(loadChannels, 10 * 60_000);
  } catch (e) {
    console.warn("> Chưa đọc được danh sách kênh, thử lại sau 5s:", e?.message ?? e);
    setTimeout(loadChannels, 5000);
  }
}

const shutdown = async () => {
  await hub.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
