// Load test for the realtime hub: N simulated people walking around a 520-channel server.
//   node scripts/loadtest.mjs [people=1000] [seconds=40]
// Runs the hub in a child process (so its CPU/memory are measured alone) and the clients here.
// Worst case on purpose: everyone moves non-stop at 10 Hz, 10% crowd into the lobby, ~10 chat lines/s.
import { fork } from "node:child_process";
import { createServer } from "node:http";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PORT = 8791;

if (process.argv[2] === "--hub") {
  const { Hub } = await import("../realtime/hub.mjs");
  const dir = await mkdtemp(path.join(tmpdir(), "gather-load-"));
  const hub = new Hub({ dataDir: dir });
  const categories = [];
  let id = 0;
  for (let c = 0; c < 40; c++) {
    const channels = [];
    for (let i = 0; i < 13; i++) channels.push({ id: "ch" + id++, name: "kenh-" + id, kind: i % 6 === 5 ? "voice" : "text", position: i, memberIds: [] });
    categories.push({ id: "cat" + c, name: "CAT " + c, position: c, channels });
  }
  hub.setChannels({ source: "mock", guild: { id: "g", name: "g" }, categories, members: [] });
  const srv = createServer((q, r) => r.end());
  srv.on("upgrade", (req, s) => hub.handleUpgrade(req, s));
  await new Promise((r) => srv.listen(PORT, r));
  const lag = monitorEventLoopDelay({ resolution: 5 });
  lag.enable();
  let cpu = process.cpuUsage(), t = performance.now();
  setInterval(() => {
    const c = process.cpuUsage(cpu), dt = (performance.now() - t) * 1000;
    cpu = process.cpuUsage();
    t = performance.now();
    process.send({ peers: hub.peers.size, cpu: Math.round(((c.user + c.system) / dt) * 100), lagP99: +(lag.percentile(99) / 1e6).toFixed(1), rssMB: Math.round(process.memoryUsage().rss / 1e6) });
    lag.reset();
  }, 5000);
  process.on("disconnect", async () => {
    await rm(dir, { recursive: true, force: true });
    process.exit(0);
  });
} else {
  const N = Number(process.argv[2] ?? 1000), SECONDS = Number(process.argv[3] ?? 40);
  const W = 7974, H = 7164; // 520-channel office map, in px
  const child = fork(fileURLToPath(import.meta.url), ["--hub"]);
  let hubStats = null;
  child.on("message", (m) => (hubStats = m));
  await new Promise((r) => setTimeout(r, 800));

  const people = [];
  let bytes = 0, frames = 0;
  for (let i = 0; i < N; i++) {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    const p = { ws, x: Math.random() * W, y: Math.random() * H, open: false };
    if (i % 10 === 0) Object.assign(p, { x: 400 + Math.random() * 600, y: 300 + Math.random() * 400 });
    ws.onmessage = (e) => ((bytes += e.data.length), frames++);
    ws.onopen = () => {
      p.open = true;
      ws.send(JSON.stringify({ t: "hello", user: { id: "load-" + i, name: "user" + i, char: "02" }, space: "office" }));
    };
    people.push(p);
    if (i % 50 === 49) await new Promise((r) => setTimeout(r, 50));
  }
  const move = setInterval(() => {
    for (const p of people)
      if (p.open) {
        p.x = Math.max(0, Math.min(W, p.x + (Math.random() - 0.5) * 30));
        p.y = Math.max(0, Math.min(H, p.y + (Math.random() - 0.5) * 30));
        p.ws.send(JSON.stringify({ t: "move", x: p.x, y: p.y, zone: null }));
      }
  }, 100);
  const chat = setInterval(() => {
    for (let k = 0; k < N / 100; k++) {
      const p = people[(Math.random() * N) | 0];
      if (p.open) p.ws.send(JSON.stringify({ t: "chat.send", channelId: "ch" + ((Math.random() * 500) | 0), content: "load test" }));
    }
  }, 1000);
  let last = Date.now();
  const report = setInterval(() => {
    const dt = (Date.now() - last) / 1000;
    last = Date.now();
    console.log(
      `people ${people.filter((p) => p.open).length}/${N} · per person ${(bytes / dt / N / 1000).toFixed(1)} KB/s, ${(frames / dt / N).toFixed(1)} msg/s` +
        (hubStats ? ` · hub CPU ${hubStats.cpu}% of 1 core, event-loop p99 ${hubStats.lagP99} ms, RAM ${hubStats.rssMB} MB` : ""),
    );
    bytes = frames = 0;
  }, 5000);
  setTimeout(() => {
    clearInterval(move);
    clearInterval(chat);
    clearInterval(report);
    for (const p of people) p.ws.close();
    child.disconnect();
    setTimeout(() => process.exit(0), 300);
  }, SECONDS * 1000);
}
