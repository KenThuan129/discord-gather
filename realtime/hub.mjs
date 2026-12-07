// Realtime hub: presence + movement, text chat (persisted), voice rooms, WebRTC signaling.
// Plain JS so it runs inside the custom Next server without a build step.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { acceptUpgrade, textFrame } from "./ws.mjs";
import { LAYOUT_IDS } from "./layouts.mjs";
import { P, ROLE_POS, canAssign, channelAllows, defaultChannelRules, effectiveRoles, has, outranks, publicRoles, roleInfo } from "./roles.mjs";

const MAX_CONTENT = 2000; // same as Discord
const MAX_ATTACH = 1.5 * 1024 * 1024; // per image, as data URL
const HISTORY_PAGE = 50;
const MAX_STORED = 5000; // messages kept per channel (oldest dropped)
const ID_RE = /^[\w-]{1,80}$/;
const EMOJI_RE = /^.{1,16}$/u;

// Movement is sent in batches, 10 times a second, and only to people nearby (area of interest).
const TICK_MS = 100;
const AOI_CELL = 40 * 18; // grid cell size in world px (40 tiles); a client sees its cell and the 8 around it
const AOI_MAX = 200; // at most this many moving avatars per update per client
const MAX_SUBS = 40; // chat channels a client gets full live messages for (most recently opened)
const SLOW_CLIENT_BYTES = 512 * 1024; // skip movement updates while a socket has this much queued

export class Hub {
  constructor({ dataDir }) {
    this.dataDir = dataDir;
    this.chatDir = path.join(dataDir, "chat");
    this.peers = new Map(); // peerId -> peer
    this.channels = new Map(); // channelId -> { messages: [], dirty: false, loaded: Promise }
    this.lastTimes = {}; // channelId -> last message time
    this.voice = new Map(); // channelId -> Set(peerId)
    this.membersFile = path.join(dataDir, "members.json");
    this.rulesFile = path.join(dataDir, "channel-rules.json");
    this.members = {}; // userId -> { name, char, roles: [], firstSeen, lastSeen }
    this.ruleOverrides = {}; // channelId -> rules set by ADMIN/MOD
    this.defaultRules = {}; // channelId -> rules derived from the Discord snapshot
    this.channelNames = {}; // channelId -> name
    this.metaDirty = false;
    this.ready = Promise.all([
      readFile(this.membersFile, "utf8").then((s) => (this.members = JSON.parse(s))).catch(() => {}),
      readFile(this.rulesFile, "utf8").then((s) => (this.ruleOverrides = JSON.parse(s))).catch(() => {}),
      this.#loadLastTimes(),
    ]);
    this.roleTimer = setInterval(() => this.#refreshAutoRoles(), 60_000);
    this.flushTimer = setInterval(() => this.flush(), 2000);
    this.tickTimer = setInterval(() => this.#tick(), TICK_MS);
    this.nextN = 1; // short numeric ids used in movement batches
    this.pingTimer = setInterval(() => this.#heartbeat(), 25000);
  }

  // ---------- connection ----------

  handleUpgrade(req, socket) {
    const conn = acceptUpgrade(req, socket);
    if (!conn) return;
    const peer = {
      id: randomUUID(),
      conn,
      user: null,
      space: "office",
      x: 0,
      y: 0,
      zone: null,
      voice: null, // { channelId, mute, deaf, video, screen }
      rate: [],
      n: 0, // short id for movement batches
      dirty: false, // moved since last tick
      lastMove: 0, // tick number of the last move
      known: new Set(), // short ids this client has a current position for
      subs: new Set(), // chat channels this client has open (insertion order = LRU)
    };
    conn.on("message", (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (!msg || typeof msg.t !== "string") return;
      this.#onMessage(peer, msg).catch((e) => this.#send(peer, { t: "error", message: String(e?.message ?? e) }));
    });
    conn.on("close", () => this.#leave(peer));
  }

  #heartbeat() {
    for (const p of this.peers.values()) {
      if (!p.conn.alive) {
        p.conn.close(1001);
        continue;
      }
      p.conn.alive = false;
      p.conn.ping();
    }
  }

  #send(peer, msg) {
    peer.conn.send(JSON.stringify(msg));
  }

  #broadcast(msg, filter = () => true, except = null) {
    let frame = null; // encode once, lazily
    for (const p of this.peers.values()) {
      if (!p.user || p === except || !filter(p)) continue;
      frame ??= textFrame(JSON.stringify(msg));
      p.conn.sendFrame(frame);
    }
  }

  #publicPeer(p) {
    return { id: p.id, n: p.n, user: p.user, space: p.space, x: Math.round(p.x), y: Math.round(p.y), zone: p.zone, voice: p.voice };
  }

  /** Batched, area-of-interest movement: each client gets the people moving near it, once per tick. */
  #tick() {
    const tick = (this.tickNo = (this.tickNo ?? 0) + 1);
    const farTick = tick % 2 === 0; // neighbouring cells update at 5 Hz, your own cell at 10 Hz
    const grid = new Map(); // `${space}:${cx},${cy}` -> peers
    let anyDirty = false;
    for (const p of this.peers.values()) {
      if (!p.user) continue;
      p.cell = [Math.floor(p.x / AOI_CELL), Math.floor(p.y / AOI_CELL)];
      const key = `${p.space}:${p.cell[0]},${p.cell[1]}`;
      let list = grid.get(key);
      if (!list) grid.set(key, (list = []));
      list.push(p);
      if (p.dirty) p.lastMove = tick;
      if (p.lastMove >= tick - 1) anyDirty = true; // moved this tick or the last (far cells catch up on even ticks)
    }
    if (!anyDirty && !this.aoiChanged) return;
    this.aoiChanged = false;
    for (const me of this.peers.values()) {
      if (!me.user || me.conn.buffered > SLOW_CLIENT_BYTES) continue;
      const out = [];
      const seen = new Set();
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) {
          const list = grid.get(`${me.space}:${me.cell[0] + dx},${me.cell[1] + dy}`);
          if (!list) continue;
          for (const p of list) {
            if (p === me) continue;
            const known = me.known.has(p.n);
            const moved = dx === 0 && dy === 0 ? p.dirty : farTick && p.lastMove >= tick - 1;
            // send if it moved, or if this client has no position for it yet (just came into view)
            if ((moved || !known) && out.length < AOI_MAX) {
              // each entry is serialised once per tick and shared by every client that sees it
              if (p.entryTick !== tick) {
                p.entry = JSON.stringify([p.n, Math.round(p.x), Math.round(p.y), p.zone]);
                p.entryTick = tick;
              }
              out.push(p.entry);
              seen.add(p.n);
            } else if (known) seen.add(p.n);
          }
        }
      // people who left this client's area: the client hides them until they come back into view
      const gone = [];
      for (const n of me.known) if (!seen.has(n)) gone.push(n);
      me.known = seen;
      if (out.length || gone.length) me.conn.send(`{"t":"moves","m":[${out.join(",")}]${gone.length ? `,"o":[${gone.join(",")}]` : ""}}`);
    }
    for (const p of this.peers.values()) p.dirty = false;
  }

  #voiceState() {
    const out = {};
    for (const [ch, set] of this.voice) if (set.size) out[ch] = [...set];
    return out;
  }

  #limited(peer, max = 6, windowMs = 4000) {
    const now = Date.now();
    peer.rate = peer.rate.filter((t) => now - t < windowMs);
    if (peer.rate.length >= max) return true;
    peer.rate.push(now);
    return false;
  }

  // ---------- protocol ----------

  async #onMessage(peer, m) {
    await this.ready;
    if (m.t === "hello") return this.#hello(peer, m);
    if (!peer.user) return;
    if (m.t.startsWith("role.") || m.t.startsWith("admin.") || m.t.startsWith("channel.") || m.t === "members.list")
      return this.#onAdmin(peer, m);

    switch (m.t) {
      case "move": {
        const x = Number(m.x), y = Number(m.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        peer.x = x;
        peer.y = y;
        peer.zone = typeof m.zone === "string" ? m.zone.slice(0, 80) : null;
        peer.dirty = true;
        return;
      }
      case "profile": {
        peer.user = this.#cleanUser(m.user, peer.user);
        const rec = this.members[peer.user.id];
        if (rec) (rec.name = peer.user.name), (rec.char = peer.user.char), (this.metaDirty = true);
        this.#applyRoles(peer);
        this.#broadcast({ t: "peer.update", peer: this.#publicPeer(peer) });
        return;
      }
      case "emote": {
        if (this.#limited(peer, 10, 5000)) return;
        const near = (p) => p.space === peer.space && Math.abs(p.x - peer.x) < AOI_CELL * 1.5 && Math.abs(p.y - peer.y) < AOI_CELL * 1.5;
        this.#broadcast({ t: "emote", id: peer.id, e: String(m.e ?? "").slice(0, 8) }, near, peer);
        return;
      }
      case "typing": {
        if (!ID_RE.test(m.channelId ?? "") || !this.#can(peer, m.channelId, "send")) return;
        this.#broadcast({ t: "typing", channelId: m.channelId, user: peer.user }, (p) => p.subs.has(m.channelId) && this.#can(p, m.channelId, "view"), peer);
        return;
      }
      case "chat.history": {
        if (!ID_RE.test(m.channelId ?? "")) return;
        if (!this.#can(peer, m.channelId, "view")) return this.#deny(peer, "Bạn không có quyền xem kênh này.");
        const ch = await this.#channel(m.channelId);
        let list = ch.messages;
        if (m.before) {
          const i = list.findIndex((x) => x.id === m.before);
          if (i >= 0) list = list.slice(0, i);
        }
        const page = list.slice(-HISTORY_PAGE);
        peer.subs.delete(m.channelId);
        peer.subs.add(m.channelId);
        if (peer.subs.size > MAX_SUBS) peer.subs.delete(peer.subs.values().next().value);
        this.#send(peer, { t: "chat.history", channelId: m.channelId, messages: page, more: list.length > page.length, before: m.before ?? null });
        return;
      }
      case "chat.send": {
        if (!ID_RE.test(m.channelId ?? "")) return;
        if (!this.#can(peer, m.channelId, "send")) return this.#deny(peer, this.#sendDeniedReason(peer, m.channelId));
        const wait = this.#slowmodeWait(peer, m.channelId);
        if (wait) return this.#deny(peer, `Chế độ chậm: chờ ${wait}s nữa.`);
        if (this.#limited(peer)) return this.#send(peer, { t: "error", message: "Bạn gửi quá nhanh, chờ một chút nhé." });
        const content = String(m.content ?? "").slice(0, MAX_CONTENT);
        const attachments = has(peer.info, P.ATTACH) ? this.#cleanAttachments(m.attachments) : [];
        if (/@(everyone|here)\b/.test(content) && !has(peer.info, P.ANNOUNCE)) return this.#deny(peer, "Chỉ MOD cấp cao / ADMIN mới được @everyone.");
        if (!content.trim() && !attachments.length) return;
        const ch = await this.#channel(m.channelId);
        let replyTo = null;
        if (m.replyTo) {
          const r = ch.messages.find((x) => x.id === m.replyTo);
          if (r) replyTo = { id: r.id, authorName: r.author.name, excerpt: r.content.slice(0, 120) };
        }
        const msg = {
          id: randomUUID(),
          channelId: m.channelId,
          author: { ...peer.user },
          content,
          attachments,
          createdAt: Date.now(),
          editedAt: null,
          replyTo,
          reactions: {},
          pinned: false,
          nonce: typeof m.nonce === "string" ? m.nonce.slice(0, 64) : undefined,
        };
        ch.messages.push(msg);
        if (ch.messages.length > MAX_STORED) ch.messages.splice(0, ch.messages.length - MAX_STORED);
        ch.dirty = true;
        this.lastTimes[m.channelId] = msg.createdAt;
        peer.lastSent[m.channelId] = Date.now();
        // full message to clients that have the channel open, a tiny unread ping to everyone else
        this.#broadcast({ t: "chat.message", message: msg }, (p) => p.subs.has(m.channelId) && this.#can(p, m.channelId, "view"));
        this.#broadcast({ t: "chat.ping", channelId: m.channelId, at: msg.createdAt }, (p) => !p.subs.has(m.channelId) && this.#can(p, m.channelId, "view"));
        return;
      }
      case "chat.edit": {
        const { ch, msg } = await this.#find(m.channelId, m.id);
        if (!msg || msg.author.id !== peer.user.id || !this.#can(peer, m.channelId, "view")) return;
        const content = String(m.content ?? "").slice(0, MAX_CONTENT);
        if (!content.trim()) return;
        msg.content = content;
        msg.editedAt = Date.now();
        ch.dirty = true;
        this.#broadcast({ t: "chat.updated", message: msg }, (p) => p.subs.has(m.channelId) && this.#can(p, m.channelId, "view"));
        return;
      }
      case "chat.delete": {
        const { ch, msg } = await this.#find(m.channelId, m.id);
        if (!msg) return;
        if (msg.author.id !== peer.user.id) {
          if (!has(peer.info, P.MANAGE_MESSAGES)) return this.#deny(peer, "Bạn không có quyền xoá tin của người khác.");
          if (!outranks(peer.info, this.#infoOf(msg.author.id))) return this.#deny(peer, "Không thể xoá tin của người có role ngang hoặc cao hơn.");
        }
        ch.messages = ch.messages.filter((x) => x !== msg);
        ch.dirty = true;
        this.#broadcast({ t: "chat.deleted", channelId: m.channelId, id: m.id }, (p) => p.subs.has(m.channelId) && this.#can(p, m.channelId, "view"));
        return;
      }
      case "chat.react": {
        if (!EMOJI_RE.test(m.emoji ?? "")) return;
        if (!has(peer.info, P.REACT) || !this.#can(peer, m.channelId, "view")) return this.#deny(peer, "Bạn chưa được thả reaction.");
        const { ch, msg } = await this.#find(m.channelId, m.id);
        if (!msg) return;
        const list = (msg.reactions[m.emoji] ??= []);
        const i = list.indexOf(peer.user.id);
        if (i >= 0) list.splice(i, 1);
        else list.push(peer.user.id);
        if (!list.length) delete msg.reactions[m.emoji];
        ch.dirty = true;
        this.#broadcast({ t: "chat.updated", message: msg }, (p) => p.subs.has(m.channelId) && this.#can(p, m.channelId, "view"));
        return;
      }
      case "chat.pin": {
        if (!has(peer.info, P.PIN)) return this.#deny(peer, "Chỉ Helper trở lên mới được ghim tin.");
        const { ch, msg } = await this.#find(m.channelId, m.id);
        if (!msg) return;
        msg.pinned = !msg.pinned;
        ch.dirty = true;
        this.#broadcast({ t: "chat.updated", message: msg }, (p) => p.subs.has(m.channelId) && this.#can(p, m.channelId, "view"));
        return;
      }
      case "voice.join": {
        if (!ID_RE.test(m.channelId ?? "")) return;
        if (!this.#can(peer, m.channelId, "view") || !this.#can(peer, m.channelId, "voice"))
          return this.#deny(peer, "Bạn không có quyền vào phòng voice này.");
        const cap = this.#voiceCap(m.channelId);
        const cur = this.voice.get(m.channelId);
        if (cur && !cur.has(peer.id) && cur.size >= cap) return this.#deny(peer, `Phòng voice đã đủ ${cap} người.`);
        const from = this.#leaveVoice(peer);
        const set = this.voice.get(m.channelId) ?? new Set();
        this.voice.set(m.channelId, set);
        const existing = [...set];
        set.add(peer.id);
        peer.voice = { channelId: m.channelId, mute: !!m.mute || !has(peer.info, P.SPEAK), deaf: !!m.deaf, video: false, screen: false };
        // the newcomer creates offers to everyone already there
        this.#send(peer, { t: "voice.joined", channelId: m.channelId, peers: existing });
        this.#voiceChanged(peer, from, m.channelId);
        return;
      }
      case "voice.leave": {
        const from = this.#leaveVoice(peer);
        if (from) this.#voiceChanged(peer, from, null);
        return;
      }
      case "voice.update": {
        if (!peer.voice) return;
        for (const k of ["mute", "deaf", "video", "screen"]) if (k in m) peer.voice[k] = !!m[k];
        if (!has(peer.info, P.SPEAK)) peer.voice.mute = true;
        if (!has(peer.info, P.VIDEO)) peer.voice.video = peer.voice.screen = false;
        this.#voiceChanged(peer, peer.voice.channelId, peer.voice.channelId);
        return;
      }
      case "rtc.signal": {
        const target = this.peers.get(m.to);
        if (!target || !peer.voice || target.voice?.channelId !== peer.voice.channelId) return;
        this.#send(target, { t: "rtc.signal", from: peer.id, data: m.data });
        return;
      }
    }
  }

  #cleanUser(u, prev) {
    const name = String(u?.name ?? prev?.name ?? "Khách").trim().slice(0, 32) || "Khách";
    const id = ID_RE.test(u?.id ?? "") ? u.id : prev?.id ?? randomUUID();
    const char = /^\d{2}$/.test(u?.char ?? "") ? u.char : prev?.char ?? "06";
    return { id, name, char };
  }

  #cleanAttachments(list) {
    if (!Array.isArray(list)) return [];
    return list
      .slice(0, 4)
      .filter(
        (a) =>
          a &&
          typeof a.dataUrl === "string" &&
          /^data:image\/(png|jpe?g|gif|webp);base64,/.test(a.dataUrl) &&
          a.dataUrl.length <= MAX_ATTACH * 1.37,
      )
      .map((a) => ({ name: String(a.name ?? "image").slice(0, 100), type: a.dataUrl.slice(5, a.dataUrl.indexOf(";")), dataUrl: a.dataUrl }));
  }

  async #hello(peer, m) {
    peer.user = this.#cleanUser(m.user);
    peer.lastSent = {};
    peer.claims = [];
    const rec = (this.members[peer.user.id] ??= { roles: [], firstSeen: Date.now() });
    rec.name = peer.user.name;
    rec.char = peer.user.char;
    rec.lastSeen = Date.now();
    this.metaDirty = true;
    this.#applyRoles(peer);
    peer.space = m.space === "convention" ? "convention" : "office";
    peer.n = this.nextN++;
    this.aoiChanged = true;
    peer.x = Number(m.x) || 0;
    peer.y = Number(m.y) || 0;
    // one live connection per user id: drop older tab
    for (const p of this.peers.values()) if (p.user?.id === peer.user.id && p !== peer) p.conn.close(4000);
    this.peers.set(peer.id, peer);
    this.#send(peer, {
      t: "welcome",
      you: peer.id,
      peers: [...this.peers.values()].filter((p) => p !== peer && p.user).map((p) => this.#publicPeer(p)),
      voice: this.#voiceState(),
      lastMessages: await this.#lastMessageTimes(peer),
      ...this.#selfState(peer),
    });
    this.#broadcast({ t: "peer.join", peer: this.#publicPeer(peer) }, () => true, peer);
  }

  #leaveVoice(peer) {
    if (!peer.voice) return null;
    const from = peer.voice.channelId;
    const set = this.voice.get(from);
    set?.delete(peer.id);
    if (set && !set.size) this.voice.delete(from);
    peer.voice = null;
    return from;
  }

  /** Voice presence delta: who moved from which room to which (null = none). Everyone gets it, it is small. */
  #voiceChanged(peer, from, to, gone = false) {
    this.#broadcast({ t: "voice.state", id: peer.id, from: from ?? null, to: to ?? null, peer: gone ? null : this.#publicPeer(peer) });
  }

  /** WebRTC mesh gets heavy past ~12 people; a media server (SFU) adapter can raise this later. */
  #voiceCap(channelId) {
    const limit = this.voiceLimits?.[channelId] || Infinity;
    return Math.min(limit, Number(process.env.VOICE_MESH_MAX ?? 12));
  }

  #leave(peer) {
    if (!this.peers.has(peer.id)) return;
    const from = this.#leaveVoice(peer);
    this.peers.delete(peer.id);
    this.aoiChanged = true;
    this.#broadcast({ t: "peer.leave", id: peer.id });
    if (from) this.#voiceChanged(peer, from, null, true);
  }

  // ---------- roles & permissions ----------

  /** Called by server.mjs with the Discord snapshot, so channel rules come from the server, never the client. */
  setChannels(snapshot) {
    const rules = {};
    const names = {};
    const limits = {};
    for (const cat of snapshot?.categories ?? [])
      for (const c of cat.channels ?? []) {
        rules[c.id] = defaultChannelRules(c, cat.name ?? "");
        names[c.id] = c.name;
        if (c.userLimit) limits[c.id] = c.userLimit;
      }
    this.voiceLimits = limits;
    this.defaultRules = rules;
    this.channelNames = names;
    for (const p of this.peers.values()) if (p.user) this.#send(p, { t: "me.update", ...this.#selfState(p) });
  }

  #rules(channelId) {
    return { ...(this.defaultRules[channelId] ?? {}), ...(this.ruleOverrides[channelId] ?? {}) };
  }

  #can(peer, channelId, action) {
    if (!peer.info) return false;
    if (peer.timeoutUntil && peer.timeoutUntil > Date.now() && action !== "view") return false;
    return channelAllows(peer.info, this.#rules(channelId), action);
  }

  #sendDeniedReason(peer, channelId) {
    const r = this.#rules(channelId);
    if (r.readOnly) return "Kênh chỉ đọc: chỉ ADMIN và MOD cấp cao được đăng.";
    if (r.locked) return "Kênh đang bị khoá bởi MOD.";
    if (r.minRole) return "Kênh này cần role Verified Dev.";
    return "Bạn chưa có quyền gửi tin ở kênh này.";
  }

  #slowmodeWait(peer, channelId) {
    const s = Number(this.#rules(channelId).slowmode) || 0;
    if (!s || has(peer.info, P.MANAGE_MESSAGES)) return 0;
    const left = (peer.lastSent[channelId] ?? 0) + s * 1000 - Date.now();
    return left > 0 ? Math.ceil(left / 1000) : 0;
  }

  #deny(peer, message) {
    this.#send(peer, { t: "error", message });
  }

  #infoOf(userId) {
    const rec = this.members[userId];
    return roleInfo(effectiveRoles(rec?.roles ?? [], rec?.firstSeen ?? Date.now()));
  }

  /** Recompute a peer's roles and expose the public part on peer.user. Returns true if it changed. */
  #applyRoles(peer) {
    const rec = this.members[peer.user.id];
    const info = roleInfo(effectiveRoles(rec?.roles ?? [], rec?.firstSeen ?? Date.now()));
    const before = peer.info?.roles.join(",");
    peer.info = info;
    peer.user = { ...peer.user, roles: info.roles, tier: info.tier, topRole: info.topRole, color: info.color };
    return before !== info.roles.join(",");
  }

  #selfState(peer) {
    const hidden = Object.keys({ ...this.defaultRules, ...this.ruleOverrides }).filter((id) => !this.#can(peer, id, "view"));
    const rules = {};
    for (const id of Object.keys({ ...this.defaultRules, ...this.ruleOverrides })) if (!hidden.includes(id)) rules[id] = this.#rules(id);
    return {
      me: peer.user,
      perms: peer.info.perms.has(P.ADMIN) ? Object.values(P) : [...peer.info.perms],
      roleCatalog: publicRoles(),
      hiddenChannels: hidden,
      channelRules: rules,
    };
  }

  /** Push new roles to the peer itself and to everyone else. */
  #rolesChanged(peer) {
    this.#send(peer, { t: "me.update", ...this.#selfState(peer) });
    this.#broadcast({ t: "peer.update", peer: this.#publicPeer(peer) });
    // lost access to the voice room they are in?
    if (peer.voice && !this.#can(peer, peer.voice.channelId, "view")) {
      const from = this.#leaveVoice(peer);
      this.#voiceChanged(peer, from, null);
    }
  }

  #refreshAutoRoles() {
    for (const p of this.peers.values()) if (p.user && this.#applyRoles(p)) this.#rolesChanged(p);
  }

  #peersOf(userId) {
    return [...this.peers.values()].filter((p) => p.user?.id === userId);
  }

  #memberList() {
    const online = new Set([...this.peers.values()].map((p) => p.user?.id));
    return Object.entries(this.members)
      .map(([id, r]) => {
        const info = roleInfo(effectiveRoles(r.roles, r.firstSeen));
        return { id, name: r.name ?? "?", char: r.char ?? "06", roles: info.roles, tier: info.tier, color: info.color, topRole: info.topRole, firstSeen: r.firstSeen, lastSeen: r.lastSeen, online: online.has(id) };
      })
      .sort((a, b) => Number(b.online) - Number(a.online) || (b.lastSeen ?? 0) - (a.lastSeen ?? 0));
  }

  async #onAdmin(peer, m) {
    switch (m.t) {
      case "admin.claim": {
        // Become ADMIN with the ADMIN_KEY from .env.local. The first one to claim becomes Owner.
        const now = Date.now();
        peer.claims = peer.claims.filter((t) => now - t < 60_000);
        if (peer.claims.length >= 5) return this.#deny(peer, "Thử quá nhiều lần, đợi 1 phút.");
        peer.claims.push(now);
        const key = process.env.ADMIN_KEY?.trim();
        if (!key) return this.#deny(peer, "Máy chủ chưa đặt ADMIN_KEY trong .env.local.");
        if (String(m.key ?? "") !== key) return this.#deny(peer, "Sai mã admin.");
        const rec = this.members[peer.user.id];
        const hasOwner = Object.values(this.members).some((r) => r.roles.includes("owner"));
        const role = hasOwner ? "admin" : "owner";
        if (!rec.roles.includes(role)) rec.roles.push(role);
        this.metaDirty = true;
        for (const p of this.#peersOf(peer.user.id)) this.#applyRoles(p), this.#rolesChanged(p);
        this.#send(peer, { t: "notice", message: role === "owner" ? "Bạn là Owner của server." : "Bạn đã có role Admin." });
        return;
      }
      case "role.toggle": {
        // { userId, roleId, on }
        const targetId = String(m.userId ?? "");
        const rec = this.members[targetId];
        if (!rec) return this.#deny(peer, "Không tìm thấy thành viên.");
        const self = targetId === peer.user.id;
        const catalog = publicRoles().find((r) => r.id === m.roleId);
        if (!catalog) return;
        if (catalog.self) {
          if (!self && !has(peer.info, P.MANAGE_ROLES)) return this.#deny(peer, "Bạn chỉ tự chọn role sở thích cho mình.");
        } else if (!(self && !m.on)) {
          // anyone may drop their own staff role; everything else needs rank
          if (!canAssign(peer.info, catalog.id)) return this.#deny(peer, `Bạn không thể cấp role ${catalog.name}.`);
          if (!self && !outranks(peer.info, this.#infoOf(targetId))) return this.#deny(peer, "Người này có role ngang hoặc cao hơn bạn.");
          const pos = ROLE_POS[catalog.id];
          if (!peer.info.roles.includes("owner") && pos >= peer.info.position) return this.#deny(peer, "Không thể cấp role ngang hoặc cao hơn role của bạn.");
        }
        if (catalog.id === "owner") return;
        const roles = new Set(rec.roles);
        if (m.on) roles.add(catalog.id);
        else roles.delete(catalog.id);
        rec.roles = [...roles];
        this.metaDirty = true;
        for (const p of this.#peersOf(targetId)) if (this.#applyRoles(p)) this.#rolesChanged(p);
        if (has(peer.info, P.MANAGE_ROLES)) this.#send(peer, { t: "members.list", members: this.#memberList() });
        return;
      }
      case "members.list": {
        if (!has(peer.info, P.MANAGE_ROLES) && !has(peer.info, P.STAFF)) return this.#deny(peer, "Chỉ MOD/ADMIN xem được danh sách này.");
        this.#send(peer, { t: "members.list", members: this.#memberList() });
        return;
      }
      case "channel.rules": {
        // { channelId, rules: { slowmode?, locked?, readOnly?, staffOnly?, minRole?, layout? } }
        const id = String(m.channelId ?? "");
        if (!ID_RE.test(id)) return;
        const r = m.rules ?? {};
        const cur = { ...(this.ruleOverrides[id] ?? {}) };
        const mod = has(peer.info, P.MANAGE_CHANNELS);
        const admin = has(peer.info, P.ADMIN);
        if (!mod) return this.#deny(peer, "Chỉ Moderator trở lên mới chỉnh kênh.");
        if ("slowmode" in r) cur.slowmode = Math.max(0, Math.min(21600, Number(r.slowmode) || 0));
        if ("locked" in r) cur.locked = !!r.locked;
        if (admin) {
          if ("readOnly" in r) cur.readOnly = !!r.readOnly;
          if ("staffOnly" in r) cur.staffOnly = !!r.staffOnly;
          if ("minRole" in r) cur.minRole = publicRoles().some((x) => x.id === r.minRole) ? r.minRole : undefined;
          if ("layout" in r) cur.layout = LAYOUT_IDS.includes(r.layout) ? r.layout : undefined;
        }
        const before = this.#rules(id);
        this.ruleOverrides[id] = cur;
        this.metaDirty = true;
        const after = this.#rules(id);
        if (before.staffOnly !== after.staffOnly || before.minRole !== after.minRole) {
          // visibility changed: everyone needs a fresh hidden-channel list (rare, admin only)
          for (const p of this.peers.values()) if (p.user) this.#send(p, { t: "me.update", ...this.#selfState(p) });
        } else {
          // small delta instead of 1000 × full state
          this.#broadcast({ t: "channel.rules", channelId: id, rules: after }, (p) => !!p.info && channelAllows(p.info, after, "view"));
        }
        const name = this.channelNames[id] ?? id;
        this.#broadcast({ t: "notice", message: `${peer.user.name} đã cập nhật cài đặt kênh #${name}.` }, (p) => has(p.info, P.STAFF));
        return;
      }
    }
  }

  // ---------- storage ----------

  #file(channelId) {
    return path.join(this.chatDir, `${channelId}.json`);
  }

  async #channel(channelId) {
    let ch = this.channels.get(channelId);
    if (!ch) {
      ch = { messages: [], dirty: false };
      ch.loaded = readFile(this.#file(channelId), "utf8")
        .then((s) => {
          ch.messages = JSON.parse(s);
        })
        .catch(() => {});
      this.channels.set(channelId, ch);
    }
    await ch.loaded;
    return ch;
  }

  async #find(channelId, id) {
    if (!ID_RE.test(channelId ?? "") || typeof id !== "string") return {};
    const ch = await this.#channel(channelId);
    return { ch, msg: ch.messages.find((x) => x.id === id) };
  }

  /** Last message time per channel, read from disk once at startup and kept up to date after. */
  async #loadLastTimes() {
    this.lastTimes = {};
    try {
      for (const f of await readdir(this.chatDir)) {
        if (!f.endsWith(".json")) continue;
        const ch = await this.#channel(f.slice(0, -5));
        const last = ch.messages[ch.messages.length - 1];
        if (last) this.lastTimes[f.slice(0, -5)] = last.createdAt;
      }
    } catch {}
  }

  async #lastMessageTimes(peer) {
    const out = {};
    for (const [id, t] of Object.entries(this.lastTimes)) if (this.#can(peer, id, "view")) out[id] = t;
    return out;
  }

  async flush() {
    if (this.metaDirty) {
      this.metaDirty = false;
      await mkdir(this.dataDir, { recursive: true });
      await this.#writeJson(this.membersFile, this.members);
      await this.#writeJson(this.rulesFile, this.ruleOverrides);
    }
    const dirty = [...this.channels.entries()].filter(([, c]) => c.dirty);
    if (!dirty.length) return;
    await mkdir(this.chatDir, { recursive: true });
    for (const [id, ch] of dirty) {
      ch.dirty = false;
      const tmp = this.#file(id) + ".tmp";
      await writeFile(tmp, JSON.stringify(ch.messages));
      await rename(tmp, this.#file(id));
    }
  }

  async #writeJson(file, data) {
    await writeFile(file + ".tmp", JSON.stringify(data, null, 1));
    await rename(file + ".tmp", file);
  }

  async close() {
    clearInterval(this.tickTimer);
    clearInterval(this.roleTimer);
    clearInterval(this.flushTimer);
    clearInterval(this.pingTimer);
    await this.flush();
  }
}
