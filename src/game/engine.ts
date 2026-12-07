import type { DiscordMember, DiscordSnapshot } from "../lib/discord/types";
import { CHARACTER_IDS, StaticLayer, WALK_FRAME, renderMinimap, type SpriteMap } from "./render";
import { standingSpots, T, zoneOfChannel, type World, type Zone } from "./world";

/** Canvas game loop: camera, player movement, avatars, labels, minimap. Framework-agnostic. */

export interface Avatar {
  id: string;
  name: string;
  x: number; // feet, logical px
  y: number;
  char: string;
  status: DiscordMember["status"];
  isSelf: boolean;
  member?: DiscordMember;
  zone: number;
  home: { x: number; y: number } | null;
  path: { x: number; y: number }[];
  moving: boolean;
  speaking: boolean;
  emote: { e: string; until: number } | null;
  nextWander: number;
  /** A real person connected through the realtime server. */
  remote?: boolean;
  target?: { x: number; y: number };
  mute?: boolean;
  deaf?: boolean;
  /** Top role colour, used for the name tag of real people. */
  color?: string | null;
}

export interface EngineEvents {
  onZoneChange?: (zone: Zone | null) => void;
  onSelectMember?: (memberId: string | null) => void;
  /** Throttled (~10/s) local player position, for the realtime server. */
  onPlayerMove?: (pos: { x: number; y: number; zone: string | null }) => void;
}

export interface PlayerConfig {
  name: string;
  char: string;
}

const SPEED = 95; // logical px / s
const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4];

function hashStr(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function characterFor(id: string) {
  return CHARACTER_IDS[hashStr(id) % CHARACTER_IDS.length];
}

export function zoneLabel(zn: Zone, conv: boolean, playerInside = false) {
  const ch = zn.channel;
  if (ch && (zn.kind === "voice" || zn.kind === "stage")) {
    const n = ch.memberIds.length + (playerInside ? 1 : 0);
    const icon = zn.kind === "stage" ? (conv ? "🏆" : "🎙") : conv ? "🕹" : "🔊";
    return `${icon} ${ch.name}  ${n}${ch.userLimit ? "/" + ch.userLimit : ""}`;
  }
  switch (zn.kind) {
    case "text":
      return conv ? `🎮 ${ch?.name}` : `# ${ch?.name}`;
    case "forum":
      return conv ? `📝 ${ch?.name}` : `💬 ${ch?.name}`;
    case "announcement":
      return conv ? `ℹ️ ${ch?.name}` : `📢 ${ch?.name}`;
    case "pantry":
      return conv ? "🍔 Food court" : "🍕 Pantry";
    case "lounge":
      return conv ? "🛍 Merch" : "🛋 Lounge";
    default:
      return zn.label;
  }
}

const tileCenter = (t: { x: number; y: number }) => ({ x: t.x * T + T / 2, y: t.y * T + T - 3 });

export class OfficeEngine {
  private ctx: CanvasRenderingContext2D;
  private mini: CanvasRenderingContext2D | null;
  private world!: World;
  private snapshot!: DiscordSnapshot;
  private staticLayer!: StaticLayer;
  private miniLayer!: HTMLCanvasElement;
  private avatars: Avatar[] = [];
  /** id → avatar, kept in sync with `avatars` (O(1) lookups for 1000 peers). */
  private byId = new Map<string, Avatar>();
  private textWidths = new Map<string, number>();
  private miniNext = 0;
  private player!: Avatar;
  private keys = new Set<string>();
  private raf = 0;
  private last = 0;
  private cam = { x: 0, y: 0 };
  private zoomIndex = 4;
  private dpr = 1;
  private currentZone = -1;
  private hoverId: string | null = null;
  private selectedId: string | null = null;
  private disposers: (() => void)[] = [];
  private votes = new Map<string, number>();
  /** channelId → title of the session running there now (agenda). */
  private live = new Map<string, string>();
  private lastSent = 0;
  private sentPos = { x: 0, y: 0 };

  constructor(
    private canvas: HTMLCanvasElement,
    private sprites: SpriteMap,
    private events: EngineEvents = {},
    private minimap: HTMLCanvasElement | null = null,
  ) {
    this.ctx = canvas.getContext("2d")!;
    this.mini = minimap?.getContext("2d") ?? null;
    this.bindInput();
  }

  // ---------- public API ----------

  load(world: World, snapshot: DiscordSnapshot, player: PlayerConfig) {
    const keepPos = this.player && this.world ? { x: this.player.x, y: this.player.y } : null;
    this.world = world;
    this.snapshot = snapshot;
    this.staticLayer?.dispose();
    this.staticLayer = new StaticLayer(world, this.sprites);
    this.miniLayer = renderMinimap(world);
    const remotes = this.avatars.filter((a) => a.remote);
    this.avatars = [...this.placeMembers(), ...remotes];
    const spawn = keepPos && this.walkablePx(keepPos.x, keepPos.y) ? keepPos : tileCenter(world.spawn);
    this.player = {
      id: "__self__",
      name: player.name,
      x: spawn.x,
      y: spawn.y,
      char: player.char,
      status: "online",
      isSelf: true,
      zone: -1,
      home: null,
      path: [],
      moving: false,
      speaking: false,
      emote: null,
      nextWander: Infinity,
    };
    this.avatars.push(this.player);
    this.reindex();
    if (!keepPos) this.cam = { x: this.player.x, y: this.player.y };
    this.currentZone = -2; // force a zone event
  }

  setPlayer(p: PlayerConfig) {
    if (!this.player) return;
    this.player.name = p.name;
    this.player.char = p.char;
  }

  start() {
    const loop = (t: number) => {
      const dt = Math.min(0.05, (t - (this.last || t)) / 1000);
      this.last = t;
      if (this.world) {
        this.update(dt, t);
        this.draw(t);
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.staticLayer?.dispose();
    this.disposers.forEach((d) => d());
  }

  zoom(delta: number) {
    this.zoomIndex = Math.max(0, Math.min(ZOOMS.length - 1, this.zoomIndex + delta));
  }

  get zoomLevel() {
    return ZOOMS[this.zoomIndex];
  }

  /** Walk (or teleport when far) to a channel's room. */
  goToChannel(channelId: string, teleport = false) {
    const z = zoneOfChannel(this.world, channelId);
    if (!z) return;
    const free = z.seats.find((s) => !this.avatars.some((a) => !a.isSelf && this.tileOf(a).x === s.x && this.tileOf(a).y === s.y));
    const target = free ?? standingSpots(this.world, z)[0];
    if (target) this.goTo(target, teleport);
  }

  goToMember(memberId: string, teleport = false) {
    const a = this.byId.get(memberId);
    if (!a) return;
    const t = this.tileOf(a);
    const near = [
      { x: t.x, y: t.y + 1 },
      { x: t.x - 1, y: t.y },
      { x: t.x + 1, y: t.y },
      { x: t.x, y: t.y - 1 },
    ].find((p) => this.walkableTile(p.x, p.y));
    this.goTo(near ?? t, teleport);
  }

  // ---------- realtime peers ----------

  upsertRemote(id: string, info: { name: string; char: string; x?: number; y?: number; mute?: boolean; deaf?: boolean; color?: string | null }) {
    let a = this.byId.get(id);
    if (a && !a.remote) a = undefined;
    if (!a) {
      const x = info.x || tileCenter(this.world.spawn).x;
      const y = info.y || tileCenter(this.world.spawn).y;
      a = {
        id,
        name: info.name,
        x,
        y,
        char: info.char,
        status: "online",
        isSelf: false,
        zone: -1,
        home: null,
        path: [],
        moving: false,
        speaking: false,
        emote: null,
        nextWander: Infinity,
        remote: true,
        target: { x, y },
      };
      this.avatars.push(a);
      this.byId.set(id, a);
    }
    a.name = info.name;
    a.color = info.color;
    a.char = info.char;
    a.mute = info.mute;
    a.deaf = info.deaf;
    if (info.x && info.y) a.target = { x: info.x, y: info.y };
  }

  /** Returns false when the peer isn't known yet (caller should upsert it). */
  moveRemote(id: string, x: number, y: number) {
    const a = this.byId.get(id);
    if (!a || !a.remote) return false;
    a.target = { x, y };
    return true;
  }

  removeRemote(id: string) {
    const a = this.byId.get(id);
    if (!a || !a.remote) return;
    this.avatars = this.avatars.filter((v) => v !== a);
    this.byId.delete(id);
  }

  remoteEmote(id: string, e: string) {
    const a = this.byId.get(id);
    if (a) a.emote = { e, until: performance.now() + 3500 };
  }

  /** Ids currently talking; "me" = local player. */
  setSpeaking(ids: Set<string>) {
    for (const a of this.avatars) if (a.remote || a.isSelf) a.speaking = ids.has(a.isSelf ? "me" : a.id);
  }

  private reindex() {
    this.byId.clear();
    for (const a of this.avatars) if (!a.isSelf) this.byId.set(a.id, a);
  }

  getPlayer() {
    return this.player ? { x: this.player.x, y: this.player.y } : null;
  }

  /** Rooms with a live agenda session: red LIVE label + pulsing outline on the map. */
  setLiveRooms(live: Map<string, string>) {
    this.live = live;
  }

  /** Vote counts per channel id, shown on convention booth labels. */
  setVotes(votes: Record<string, number>) {
    this.votes = new Map(Object.entries(votes));
  }

  emote(e: string) {
    if (this.player) this.player.emote = { e, until: performance.now() + 3500 };
  }

  select(memberId: string | null) {
    this.selectedId = memberId;
  }

  // ---------- placement ----------

  private placeMembers(): Avatar[] {
    const w = this.world;
    const taken = new Set<string>();
    const out: Avatar[] = [];
    const firstTextZone = (m: DiscordMember) =>
      w.zones.find((z) => z.channel && (z.kind === "text" || z.kind === "announcement") && z.channel.memberIds.includes(m.id));
    const lobby = w.zones.find((z) => z.kind === "lounge") ?? w.zones[0];

    const seatIn = (z: Zone) => {
      const spot = [...z.seats, ...standingSpots(w, z)].find((s) => !taken.has(`${s.x},${s.y}`));
      if (spot) taken.add(`${spot.x},${spot.y}`);
      return spot ?? null;
    };

    const online = this.snapshot.members.filter((m) => m.status !== "offline");
    for (const m of online) {
      let zone: Zone | null = null;
      if (m.voiceChannelId) zone = zoneOfChannel(w, m.voiceChannelId);
      if (!zone && m.homeChannelId) zone = zoneOfChannel(w, m.homeChannelId);
      if (!zone) zone = firstTextZone(m) ?? lobby;
      const seat = zone ? seatIn(zone) : null;
      if (!seat || !zone) continue;
      const p = tileCenter(seat);
      out.push({
        id: m.id,
        name: m.displayName,
        x: p.x,
        y: p.y,
        char: characterFor(m.id),
        status: m.status,
        isSelf: false,
        member: m,
        zone: zone.index,
        home: seat,
        path: [],
        moving: false,
        speaking: false,
        emote: null,
        nextWander: m.voiceChannelId || m.status !== "online" ? Infinity : performance.now() + 4000 + Math.random() * 12000,
      });
    }
    return out;
  }

  // ---------- input ----------

  private bindInput() {
    const isTyping = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"].includes(k)) {
        this.keys.add(k);
        if (this.player) this.player.path = [];
        e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase());
    const blur = () => this.keys.clear();
    // touch: tap = walk/select (via click), two-finger pinch = zoom
    const touches = new Map<number, { x: number; y: number }>();
    let pinchBase = 0;
    let pinched = false;
    const dist = () => {
      const [a, b] = [...touches.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const pDown = (e: PointerEvent) => {
      if (e.pointerType !== "touch") return;
      if (!touches.size) pinched = false;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) pinchBase = dist();
    };
    const pMove = (e: PointerEvent) => {
      if (!touches.has(e.pointerId)) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size !== 2 || !pinchBase) return;
      const r = dist() / pinchBase;
      if (r > 1.25 || r < 0.8) {
        this.zoom(r > 1 ? 1 : -1);
        pinchBase = dist();
        pinched = true;
      }
    };
    const pUp = (e: PointerEvent) => {
      touches.delete(e.pointerId);
      if (touches.size < 2) pinchBase = 0;
    };
    const click = (e: MouseEvent) => {
      if (!this.world || pinched) return;
      const p = this.screenToWorld(e.offsetX, e.offsetY);
      const hit = this.avatarAt(p.x, p.y);
      if (hit && !hit.isSelf) {
        this.selectedId = hit.id;
        this.events.onSelectMember?.(hit.id);
        return;
      }
      this.selectedId = null;
      this.events.onSelectMember?.(null);
      this.goTo({ x: Math.floor(p.x / T), y: Math.floor(p.y / T) }, false);
    };
    const move = (e: MouseEvent) => {
      if (!this.world) return;
      const p = this.screenToWorld(e.offsetX, e.offsetY);
      const hit = this.avatarAt(p.x, p.y);
      this.hoverId = hit?.id ?? null;
      this.canvas.style.cursor = hit && !hit.isSelf ? "pointer" : "default";
    };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && Math.abs(e.deltaY) < 30) return;
      e.preventDefault();
      this.zoom(e.deltaY < 0 ? 1 : -1);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    this.canvas.addEventListener("click", click);
    this.canvas.addEventListener("mousemove", move);
    this.canvas.addEventListener("wheel", wheel, { passive: false });
    this.canvas.addEventListener("pointerdown", pDown);
    this.canvas.addEventListener("pointermove", pMove);
    this.canvas.addEventListener("pointerup", pUp);
    this.canvas.addEventListener("pointercancel", pUp);
    const miniClick = (e: MouseEvent) => {
      if (!this.minimap || !this.world) return;
      const s = Math.min(this.minimap.width / this.world.w, this.minimap.height / this.world.h);
      const ox = (this.minimap.width - this.world.w * s) / 2;
      const oy = (this.minimap.height - this.world.h * s) / 2;
      const r = this.minimap.getBoundingClientRect();
      const mx = ((e.clientX - r.left) / r.width) * this.minimap.width;
      const my = ((e.clientY - r.top) / r.height) * this.minimap.height;
      this.goTo({ x: Math.floor((mx - ox) / s), y: Math.floor((my - oy) / s) }, true);
    };
    this.minimap?.addEventListener("click", miniClick);
    this.disposers.push(() => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      this.canvas.removeEventListener("click", click);
      this.canvas.removeEventListener("mousemove", move);
      this.canvas.removeEventListener("wheel", wheel);
      this.canvas.removeEventListener("pointerdown", pDown);
      this.canvas.removeEventListener("pointermove", pMove);
      this.canvas.removeEventListener("pointerup", pUp);
      this.canvas.removeEventListener("pointercancel", pUp);
      this.minimap?.removeEventListener("click", miniClick);
    });
  }

  private screenToWorld(sx: number, sy: number) {
    const z = this.zoomLevel;
    return { x: (sx - this.canvas.clientWidth / 2) / z + this.cam.x, y: (sy - this.canvas.clientHeight / 2) / z + this.cam.y };
  }

  private avatarAt(x: number, y: number) {
    let best: Avatar | null = null;
    for (const a of this.avatars) if (Math.abs(a.x - x) < 9 && y < a.y + 2 && y > a.y - 24) if (!best || a.y > best.y) best = a;
    return best;
  }

  // ---------- movement ----------

  private tileOf(a: { x: number; y: number }) {
    return { x: Math.floor(a.x / T), y: Math.floor((a.y - 1) / T) };
  }

  private walkableTile(x: number, y: number) {
    const w = this.world;
    return x >= 0 && y >= 0 && x < w.w && y < w.h && !w.solid[y * w.w + x];
  }

  private walkablePx(x: number, y: number) {
    for (const [dx, dy] of [
      [-5, -1],
      [5, -1],
      [-5, -5],
      [5, -5],
    ])
      if (!this.walkableTile(Math.floor((x + dx) / T), Math.floor((y + dy) / T))) return false;
    return true;
  }

  private nearestWalkable(t: { x: number; y: number }) {
    if (this.walkableTile(t.x, t.y)) return t;
    for (let r = 1; r < 5; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) if (this.walkableTile(t.x + dx, t.y + dy)) return { x: t.x + dx, y: t.y + dy };
    return null;
  }

  private findPath(from: { x: number; y: number }, to: { x: number; y: number }, limitZone = -1) {
    const w = this.world;
    const near = this.nearestWalkable(to);
    if (!near) return null;
    to = near;
    const N = w.w * w.h;
    const prev = new Int32Array(N).fill(-1);
    const start = from.y * w.w + from.x;
    const goal = to.y * w.w + to.x;
    const q = new Int32Array(N);
    let qh = 0, qt = 0;
    q[qt++] = start;
    prev[start] = start;
    while (qh < qt) {
      const c = q[qh++];
      if (c === goal) break;
      const cx = c % w.w, cy = (c - cx) / w.w;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = cx + dx, ny = cy + dy;
        if (!this.walkableTile(nx, ny)) continue;
        const n = ny * w.w + nx;
        if (prev[n] !== -1) continue;
        if (limitZone >= 0 && w.zoneAt[n] !== limitZone) continue;
        prev[n] = c;
        q[qt++] = n;
      }
    }
    if (prev[goal] === -1) return null;
    const path: { x: number; y: number }[] = [];
    for (let c = goal; c !== start; c = prev[c]) path.push({ x: c % w.w, y: Math.floor(c / w.w) });
    return path.reverse();
  }

  private goTo(tile: { x: number; y: number }, teleport: boolean) {
    const p = this.player;
    if (!p) return;
    if (teleport) {
      const t = this.nearestWalkable(tile);
      if (!t) return;
      const c = tileCenter(t);
      p.x = c.x;
      p.y = c.y;
      p.path = [];
      this.cam = { x: c.x, y: c.y };
      this.staticLayer.warm(c.x, c.y, 1, this.zoomLevel >= 1.5 ? 2 : 1);
      return;
    }
    const path = this.findPath(this.tileOf(p), tile);
    if (path) p.path = path;
  }

  private stepAlongPath(a: Avatar, dt: number) {
    if (!a.path.length) return false;
    const target = tileCenter(a.path[0]);
    const dx = target.x - a.x, dy = target.y - a.y;
    const d = Math.hypot(dx, dy);
    const step = SPEED * dt * (a.isSelf ? 1 : 0.6);
    if (d <= step) {
      a.x = target.x;
      a.y = target.y;
      a.path.shift();
    } else {
      a.x += (dx / d) * step;
      a.y += (dy / d) * step;
    }
    return true;
  }

  private update(dt: number, now: number) {
    const p = this.player;
    let vx = 0, vy = 0;
    if (this.keys.has("arrowleft") || this.keys.has("a")) vx -= 1;
    if (this.keys.has("arrowright") || this.keys.has("d")) vx += 1;
    if (this.keys.has("arrowup") || this.keys.has("w")) vy -= 1;
    if (this.keys.has("arrowdown") || this.keys.has("s")) vy += 1;
    if (vx || vy) {
      const len = Math.hypot(vx, vy);
      const nx = p.x + (vx / len) * SPEED * dt;
      const ny = p.y + (vy / len) * SPEED * dt;
      if (this.walkablePx(nx, p.y)) p.x = nx;
      if (this.walkablePx(p.x, ny)) p.y = ny;
      p.moving = true;
    } else {
      p.moving = this.stepAlongPath(p, dt);
    }

    // other members: occasional stroll inside their own room, then back to their seat
    for (const a of this.avatars) {
      if (a.isSelf) continue;
      if (a.remote && a.target) {
        const dx = a.target.x - a.x, dy = a.target.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d > 200) {
          a.x = a.target.x;
          a.y = a.target.y;
        } else if (d > 0.5) {
          const step = Math.min(d, Math.max(SPEED * 1.2 * dt, d * 0.25));
          a.x += (dx / d) * step;
          a.y += (dy / d) * step;
        }
        a.moving = d > 1.5;
        continue;
      }
      a.moving = this.stepAlongPath(a, dt);
      if (!a.moving && now > a.nextWander && a.home) {
        const z = this.world.zones[a.zone];
        const atHome = this.tileOf(a).x === a.home.x && this.tileOf(a).y === a.home.y;
        const spots = standingSpots(this.world, z);
        const dest = atHome ? spots[Math.floor(Math.random() * spots.length)] : a.home;
        if (dest) a.path = this.findPath(this.tileOf(a), dest, z.index) ?? [];
        a.nextWander = now + (atHome ? 3000 + Math.random() * 4000 : 15000 + Math.random() * 25000);
      }
      // simulated "speaking" ring for the sample data only
      if (this.snapshot.source === "mock" && a.member?.voiceChannelId && !a.member.selfMute) {
        a.speaking = Math.sin(now / 700 + hashStr(a.id)) > 0.55;
      }
    }

    // camera: smooth follow, clamped to the map
    const z = this.zoomLevel;
    const vw = this.canvas.clientWidth / z, vh = this.canvas.clientHeight / z;
    const mw = this.world.w * T, mh = this.world.h * T;
    let tx = p.x, ty = p.y - 8;
    tx = mw < vw ? mw / 2 : Math.max(vw / 2, Math.min(mw - vw / 2, tx));
    ty = mh < vh ? mh / 2 : Math.max(vh / 2, Math.min(mh - vh / 2, ty));
    const k = 1 - Math.pow(0.0005, dt);
    this.cam.x += (tx - this.cam.x) * k;
    this.cam.y += (ty - this.cam.y) * k;

    if (this.events.onPlayerMove && now - this.lastSent > 100 && (Math.abs(p.x - this.sentPos.x) > 0.5 || Math.abs(p.y - this.sentPos.y) > 0.5)) {
      this.lastSent = now;
      this.sentPos = { x: p.x, y: p.y };
      const zn = this.currentZone >= 0 ? this.world.zones[this.currentZone] : null;
      this.events.onPlayerMove({ x: p.x, y: p.y, zone: zn?.channel?.id ?? null });
    }

    // zone tracking
    const t = this.tileOf(p);
    const zi = t.x >= 0 && t.y >= 0 && t.x < this.world.w && t.y < this.world.h ? this.world.zoneAt[t.y * this.world.w + t.x] : -1;
    p.zone = zi;
    if (zi !== this.currentZone) {
      this.currentZone = zi;
      this.events.onZoneChange?.(zi >= 0 ? this.world.zones[zi] : null);
    }
  }

  // ---------- drawing ----------

  private draw(now: number) {
    const cv = this.canvas;
    const dpr = (this.dpr = window.devicePixelRatio || 1);
    const W = cv.clientWidth, H = cv.clientHeight;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    }
    const g = this.ctx;
    const z = this.zoomLevel;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = "#2b2d3a";
    g.fillRect(0, 0, cv.width, cv.height);
    g.imageSmoothingEnabled = false;

    const ox = Math.round((W / 2 - this.cam.x * z) * dpr);
    const oy = Math.round((H / 2 - this.cam.y * z) * dpr);
    g.setTransform(z * dpr, 0, 0, z * dpr, ox, oy);
    const view = { x: this.cam.x - W / 2 / z, y: this.cam.y - H / 2 / z, w: W / z, h: H / z };
    this.staticLayer.draw(g, view, z);

    // rooms with a live session pulse red so they're easy to spot while scrolling the map
    if (this.live.size) {
      const a = 0.45 + 0.35 * Math.sin(now / 300);
      g.strokeStyle = `rgba(242, 63, 67, ${a})`;
      g.lineWidth = 2.5;
      for (const id of this.live.keys()) {
        const zn = zoneOfChannel(this.world, id);
        if (!zn) continue;
        if (zn.x * T > view.x + view.w || (zn.x + zn.w) * T < view.x || zn.y * T > view.y + view.h || (zn.y + zn.h) * T < view.y) continue;
        g.strokeRect(zn.x * T + 1, zn.y * T + 1, zn.w * T - 2, zn.h * T - 2);
      }
    }

    // highlight the room you're in (like Gather's private area outline)
    if (this.currentZone >= 0) {
      const zn = this.world.zones[this.currentZone];
      g.strokeStyle = "rgba(94, 234, 212, 0.9)";
      g.lineWidth = 1.5;
      g.setLineDash([4, 3]);
      g.strokeRect(zn.x * T + 1.5, zn.y * T + 1.5, zn.w * T - 3, zn.h * T - 3);
      g.setLineDash([]);
    }

    // only what's on screen (plus a margin for sprites and tags)
    const M = 40;
    const vx0 = view.x - M, vy0 = view.y - M, vx1 = view.x + view.w + M, vy1 = view.y + view.h + M;
    const sorted = this.avatars.filter((a) => a.x > vx0 && a.x < vx1 && a.y > vy0 && a.y < vy1).sort((a, b) => a.y - b.y);
    for (const a of sorted) this.drawAvatar(g, a, now);

    // ---- screen-space overlay (crisp text) ----
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const toScreen = (x: number, y: number) => ({ x: (x - this.cam.x) * z + W / 2, y: (y - this.cam.y) * z + H / 2 });

    const conv = this.world.theme === "convention";
    const onScreen = (s: { x: number; y: number }, pad = 200) => s.x > -pad && s.x < W + pad && s.y > -30 && s.y < H + 30;
    this.world.wings.forEach((wing, i) => {
      const s = toScreen(wing.x * T + 2 * T, wing.y * T + T / 2);
      if (!onScreen(s, 400)) return;
      const name = wing.name || "KÊNH CHUNG";
      const text = conv ? (i === 0 ? `🎟 CỔNG VÀO · ${name}` : `🏛 HALL ${String.fromCharCode(64 + i)} · ${name}`) : `⌄ ${name}`;
      this.pill(g, text, s.x, s.y, conv ? "#ffb703" : "#1e1f22", conv ? "#1e1f22" : "#f2f3f5", 12, "left", true);
    });
    for (const zn of this.world.zones) {
      const s = toScreen((zn.x + zn.w / 2) * T, (zn.y + 0.55) * T);
      if (!onScreen(s)) continue;
      let text = zoneLabel(zn, conv, this.player.zone === zn.index);
      const votes = zn.channel ? this.votes.get(zn.channel.id) : 0;
      if (conv && votes) text += `  ❤ ${votes}`;
      const active = zn.index === this.currentZone;
      const liveTitle = zn.channel ? this.live.get(zn.channel.id) : undefined;
      if (liveTitle) {
        this.pill(g, `🔴 LIVE · ${liveTitle.length > 28 ? liveTitle.slice(0, 27) + "…" : liveTitle}`, s.x, s.y - 20, "#f23f43", "#fff", 11, "center", true);
      }
      this.pill(g, text, s.x, s.y, active ? "#5865f2" : "rgba(255,255,255,0.88)", active ? "#fff" : "#4e5058", 11, "center");
    }

    const showAllNames = z >= 1.5;
    for (const a of sorted) {
      const named = showAllNames || a.isSelf || a.id === this.hoverId || a.id === this.selectedId;
      if (!named && !(a.emote && a.emote.until > now)) continue;
      const s = toScreen(a.x, a.y - 24);
      const roleTint = a.remote && a.color && a.color !== "#99aab5" ? a.color : null;
      const nameBg = a.isSelf ? "#5865f2" : a.remote ? (roleTint ? "#1e1f22" : "#248046") : a.id === this.selectedId || a.id === this.hoverId ? "#232428" : "rgba(30,31,34,0.72)";
      if (a.emote && a.emote.until > now) {
        g.font = "22px system-ui, 'Segoe UI Emoji', 'Apple Color Emoji'";
        g.textAlign = "center";
        const bob = Math.sin(now / 150) * 2;
        g.fillText(a.emote.e, s.x, s.y - 18 + bob);
      }
      if (!named) continue;
      const deaf = a.member?.selfDeaf || a.deaf;
      const mute = a.member?.selfMute || a.mute;
      const tag = `${a.name}${deaf ? " 🎧" : mute ? " 🔇" : ""}`;
      const r = this.pill(g, tag, s.x, s.y - 4, nameBg, roleTint ?? "#fff", 11, "center", false, 16);
      // status dot
      const dot = { online: "#23a55a", idle: "#f0b232", dnd: "#f23f43", offline: "#80848e" }[a.status];
      g.fillStyle = "#1e1f22";
      g.beginPath();
      g.arc(r.x + 8, s.y - 4, 4.5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = dot;
      g.beginPath();
      g.arc(r.x + 8, s.y - 4, 3, 0, Math.PI * 2);
      g.fill();
      if (a.member?.streaming) this.pill(g, "LIVE", r.x + r.w + 18, s.y - 4, "#f23f43", "#fff", 9, "center", true);
    }

    if (now >= this.miniNext) {
      this.miniNext = now + 100; // ~10 fps is plenty for the minimap
      this.drawMinimap();
    }
  }

  private drawAvatar(g: CanvasRenderingContext2D, a: Avatar, now: number) {
    // shadow
    g.fillStyle = "rgba(0,0,0,0.22)";
    g.beginPath();
    g.ellipse(a.x, a.y, 7, 3, 0, 0, Math.PI * 2);
    g.fill();
    if (a.speaking) {
      g.strokeStyle = "#23a55a";
      g.lineWidth = 1.5;
      g.beginPath();
      g.ellipse(a.x, a.y - 1, 10, 4.5, 0, 0, Math.PI * 2);
      g.stroke();
    }
    if (a.isSelf || a.id === this.selectedId) {
      g.strokeStyle = a.isSelf ? "rgba(88,101,242,0.9)" : "rgba(255,255,255,0.9)";
      g.lineWidth = 1;
      g.beginPath();
      g.ellipse(a.x, a.y, 9, 4, 0, 0, Math.PI * 2);
      g.stroke();
    }
    const frame = a.moving && Math.floor(now / 160) % 2 ? WALK_FRAME[a.char] : a.char;
    const img = this.sprites.get(`char_${frame}`);
    const bob = a.moving ? 0 : Math.round(Math.sin(now / 500 + hashStr(a.id)) * 0.6);
    const alpha = a.status === "idle" ? 0.75 : 1;
    g.globalAlpha = alpha;
    if (img && img.naturalWidth) g.drawImage(img, Math.round(a.x - 12), Math.round(a.y - 22 + bob), 24, 24);
    g.globalAlpha = 1;
  }

  private pill(
    g: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    bg: string,
    fg: string,
    size: number,
    align: "center" | "left",
    bold = false,
    padLeft = 7,
  ) {
    g.font = `${bold ? 700 : 600} ${size}px "gg sans", "Noto Sans", system-ui, sans-serif`;
    const key = g.font + "|" + text;
    let tw = this.textWidths.get(key);
    if (tw === undefined) {
      if (this.textWidths.size > 4000) this.textWidths.clear();
      tw = g.measureText(text).width;
      this.textWidths.set(key, tw);
    }
    const w = tw + 7 + padLeft;
    const h = size + 8;
    const left = align === "center" ? x - w / 2 : x;
    g.fillStyle = bg;
    g.beginPath();
    g.roundRect(left, y - h / 2, w, h, h / 2);
    g.fill();
    g.fillStyle = fg;
    g.textAlign = "left";
    g.textBaseline = "middle";
    g.fillText(text, left + padLeft, y + 0.5);
    return { x: left, y: y - h / 2, w, h };
  }

  private drawMinimap() {
    const m = this.minimap, g = this.mini;
    if (!m || !g) return;
    const dpr = this.dpr;
    const W = m.clientWidth, H = m.clientHeight;
    if (m.width !== Math.round(W * dpr)) {
      m.width = Math.round(W * dpr);
      m.height = Math.round(H * dpr);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = "#1e1f22";
    g.fillRect(0, 0, m.width, m.height);
    const s = Math.min(m.width / this.world.w, m.height / this.world.h);
    const ox = (m.width - this.world.w * s) / 2, oy = (m.height - this.world.h * s) / 2;
    g.imageSmoothingEnabled = false;
    g.drawImage(this.miniLayer, ox, oy, this.world.w * s, this.world.h * s);
    for (const a of this.avatars) {
      g.fillStyle = a.isSelf ? "#5865f2" : "#23a55a";
      const r = a.isSelf ? 3 * dpr : 1.6 * dpr;
      g.beginPath();
      g.arc(ox + (a.x / T) * s, oy + (a.y / T) * s, r, 0, Math.PI * 2);
      g.fill();
    }
    // live agenda rooms: red rings so people can find them from the minimap
    g.strokeStyle = "#f23f43";
    g.lineWidth = 2 * dpr;
    for (const id of this.live.keys()) {
      const zn = zoneOfChannel(this.world, id);
      if (!zn) continue;
      g.beginPath();
      g.arc(ox + (zn.x + zn.w / 2) * s, oy + (zn.y + zn.h / 2) * s, 5 * dpr, 0, Math.PI * 2);
      g.stroke();
    }
    const z = this.zoomLevel;
    const vw = this.canvas.clientWidth / z / T, vh = this.canvas.clientHeight / z / T;
    g.strokeStyle = "rgba(255,255,255,0.7)";
    g.lineWidth = dpr;
    g.strokeRect(ox + (this.cam.x / T - vw / 2) * s, oy + (this.cam.y / T - vh / 2) * s, vw * s, vh * s);
  }
}
