// Realtime hub, end to end over real WebSockets (Node 22 has a global WebSocket client).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hub } from "../realtime/hub.mjs";

let hub, srv, port, dir;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  process.env.ADMIN_KEY = "test-key";
  dir = await mkdtemp(path.join(tmpdir(), "gather-hub-"));
  hub = new Hub({ dataDir: dir });
  hub.setChannels({
    source: "mock",
    guild: { id: "g", name: "g" },
    members: [],
    categories: [
      { id: "cat", name: "GENERAL", position: 0, channels: [
        { id: "general", name: "general", kind: "text", position: 0, memberIds: [] },
        { id: "random", name: "random", kind: "text", position: 1, memberIds: [] },
        { id: "rules", name: "rules", kind: "announcement", position: 2, memberIds: [] },
        { id: "room", name: "room", kind: "voice", position: 3, memberIds: [], userLimit: 2 },
      ] },
      { id: "staff", name: "STAFF", position: 1, channels: [{ id: "mod-chat", name: "mod-chat", kind: "text", position: 0, memberIds: [] }] },
    ],
  });
  srv = createServer((q, r) => r.end());
  srv.on("upgrade", (req, s) => hub.handleUpgrade(req, s));
  await new Promise((r) => srv.listen(0, r));
  port = srv.address().port;
});

after(async () => {
  await hub.close();
  srv.close();
  await rm(dir, { recursive: true, force: true });
});

let uid = 0;
async function client(name = "u" + ++uid) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const c = { ws, msgs: [], send: (m) => ws.send(JSON.stringify(m)) };
  ws.onmessage = (e) => c.msgs.push(JSON.parse(e.data));
  await new Promise((r) => (ws.onopen = r));
  c.send({ t: "hello", user: { id: "id-" + name, name, char: "02" }, space: "office" });
  await sleep(80);
  c.welcome = c.msgs.find((m) => m.t === "welcome");
  c.of = (t) => c.msgs.filter((m) => m.t === t);
  return c;
}

test("welcome carries self state; STAFF channels are hidden from new members", async () => {
  const a = await client();
  assert.ok(a.welcome);
  const self = a.msgs.find((m) => m.me) ?? a.welcome;
  assert.ok(self.hiddenChannels.includes("mod-chat"));
  assert.equal(self.channelRules.rules?.readOnly, true);
  a.ws.close();
});

test("movement is batched per tick and only sent to nearby people", async () => {
  const a = await client(), near = await client(), far = await client();
  a.send({ t: "move", x: 100, y: 100, zone: null });
  near.send({ t: "move", x: 200, y: 150, zone: null });
  far.send({ t: "move", x: 9000, y: 9000, zone: null });
  await sleep(350);
  const nA = a.welcome.you && near.msgs.find((m) => m.t === "peer.join")?.peer.n;
  const seenByNear = near.of("moves").flatMap((m) => m.m.map((e) => e[0]));
  const seenByFar = far.of("moves").flatMap((m) => m.m.map((e) => e[0]));
  assert.ok(seenByNear.includes(nA), "near client gets the mover");
  assert.ok(!seenByFar.includes(nA), "far client does not");
  for (const c of [a, near, far]) c.ws.close();
});

test("chat: full messages only for open channels, unread pings for the rest", async () => {
  const a = await client(), b = await client();
  a.send({ t: "chat.history", channelId: "general" });
  b.send({ t: "chat.history", channelId: "random" });
  await sleep(80);
  a.send({ t: "chat.send", channelId: "general", content: "xin chào" });
  await sleep(120);
  assert.equal(a.of("chat.message").length, 1);
  assert.equal(b.of("chat.message").length, 0);
  assert.equal(b.of("chat.ping")[0]?.channelId, "general");
  a.ws.close();
  b.ws.close();
});

test("read-only and hidden channels are enforced on the server", async () => {
  const a = await client();
  a.send({ t: "chat.history", channelId: "mod-chat" });
  a.send({ t: "chat.send", channelId: "rules", content: "spam" });
  await sleep(120);
  assert.equal(a.of("chat.history").length, 0);
  assert.equal(a.of("chat.message").length, 0);
  assert.ok(a.of("error").length >= 2);
  a.ws.close();
});

test("only ADMIN can set a room layout; others get the change as a small delta", async () => {
  const admin = await client(), user = await client();
  user.send({ t: "channel.rules", channelId: "general", rules: { layout: "library" } });
  await sleep(60);
  assert.equal(user.of("channel.rules").length, 0, "plain user is refused");
  admin.send({ t: "admin.claim", key: "test-key" });
  await sleep(80);
  admin.send({ t: "channel.rules", channelId: "general", rules: { layout: "library" } });
  await sleep(80);
  const d = user.of("channel.rules").at(-1);
  assert.equal(d?.rules.layout, "library");
  admin.send({ t: "channel.rules", channelId: "general", rules: { layout: "not-a-layout" } });
  await sleep(80);
  assert.equal(user.of("channel.rules").at(-1).rules.layout, undefined);
  admin.ws.close();
  user.ws.close();
});

test("voice rooms respect the user limit", async () => {
  const a = await client(), b = await client(), c = await client();
  for (const x of [a, b, c]) {
    x.send({ t: "voice.join", channelId: "room" });
    await sleep(60);
  }
  assert.ok(a.of("voice.joined").length && b.of("voice.joined").length);
  assert.equal(c.of("voice.joined").length, 0, "third person is turned away");
  for (const x of [a, b, c]) x.ws.close();
});
