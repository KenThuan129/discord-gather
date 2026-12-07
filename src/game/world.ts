import type { ChannelKind, DiscordChannel, DiscordSnapshot } from "../lib/discord/types";
import { UNCATEGORIZED_ID } from "../lib/discord/types";
import { furnishConvention } from "./convention";
import { defaultLayout, furnishOffice, type LayoutId } from "./layouts";

/**
 * Turns a Discord snapshot into a tile map.
 *
 *   Discord category  -> a walled "wing" with its name on the top wall
 *   text / forum / announcement channel -> open zone (desks, library, notice board)
 *   voice channel     -> closed meeting room with a door and a table, seats = user limit
 *   stage channel     -> wide auditorium
 *   channels with no category -> the lobby wing at the top (spawn point)
 *
 * Wings keep Discord's order: left to right, top to bottom.
 */

// Tile constants live in their own module so layouts can use them without an import cycle.
export { T, Tile } from "./tiles";
import { T, Tile } from "./tiles";

export type FurnitureKind =
  | "desk"
  | "chair"
  | "table"
  | "tableSmall"
  | "sofa"
  | "bookshelf"
  | "tv"
  | "whiteboard"
  | "board"
  | "counter"
  | "booth"
  | "kiosk"
  | "trophy"
  | "banner"
  | "pc"
  | "podium"
  | "beanbag"
  | "rug"
  | "fridge"
  | "water"
  | "arcade"
  | "sprite"
  | "img"; // a sprite from public/assets/office, drawn at native size

export interface Furniture {
  kind: FurnitureKind;
  x: number; // tile coords
  y: number;
  w: number;
  h: number;
  solid: boolean;
  /** Kenney sprite name(s) stacked bottom -> top, for kind "sprite". */
  sprites?: string[];
  /** Decorative item drawn on top (e.g. a mug on a desk). */
  item?: string;
  color?: string;
  facing?: "up" | "down";
  /** Pixels to raise an "img" sprite, e.g. to stand on a counter. */
  lift?: number;
}

export interface Zone {
  index: number;
  channel: DiscordChannel | null; // null for decor-only areas (pantry, lounge)
  categoryId: string;
  categoryName: string;
  kind: ChannelKind | "pantry" | "lounge";
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  closed: boolean; // has walls (voice / stage)
  seats: { x: number; y: number }[];
  label: string;
  /** office layout used for this room (see layouts.ts) */
  layout?: LayoutId;
}

export interface Wing {
  categoryId: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface World {
  w: number;
  h: number;
  tiles: Uint8Array;
  solid: Uint8Array;
  zoneAt: Int16Array;
  zones: Zone[];
  wings: Wing[];
  furniture: Furniture[];
  spawn: { x: number; y: number };
  guildName: string;
  theme: ThemeId;
}

export type ThemeId = "office" | "convention";

// Room size in tiles. The office uses bigger rooms so furniture (drawn at 1.5x) has space for real layouts.
let CELL_W = 12;
let CELL_H = 9;
let WIDE_W = CELL_W * 2 + 1;
let WIDE_H = 10;
let WING_W = 1 + 1 + WIDE_W + 1 + 1; // wall, pad, cells, pad, wall
function setCellSize(conv: boolean) {
  CELL_W = conv ? 12 : 14;
  CELL_H = conv ? 9 : 11;
  WIDE_W = CELL_W * 2 + 1;
  WIDE_H = conv ? 10 : 12;
  WING_W = 1 + 1 + WIDE_W + 1 + 1;
}
const GAP = 3; // corridor between wings
const MARGIN = 3; // grass around the building

const CONVENTION_COLORS = ["#e2465c", "#3a86ff", "#ffb703", "#8338ec", "#06d6a0", "#fb5607", "#ff006e", "#2ec4b6"];
const ZONE_COLORS = ["#7c83d6", "#8f9bb0", "#6fa8a0", "#b48ad1", "#d39a6a", "#7fb27a", "#c97b8f", "#6f97c9"];

interface CellPlan {
  channel: DiscordChannel | null;
  kind: Zone["kind"];
  wide: boolean;
}

let fillerCounter = 0;
let textCounter = 0; // rotates the team-area layouts in order down the map

function planWing(channels: DiscordChannel[], isLobby: boolean) {
  const rows: CellPlan[][] = [];
  let row: CellPlan[] = [];
  const flush = () => {
    if (row.length === 1) row.push({ channel: null, kind: isLobby || fillerCounter++ % 2 ? "pantry" : "lounge", wide: false });
    if (row.length) rows.push(row);
    row = [];
  };
  for (const ch of channels) {
    if (ch.kind === "stage") {
      flush();
      rows.push([{ channel: ch, kind: "stage", wide: true }]);
    } else {
      row.push({ channel: ch, kind: ch.kind, wide: false });
      if (row.length === 2) flush();
    }
  }
  flush();
  if (isLobby && rows.every((r) => r.every((c) => c.channel))) {
    rows.push([
      { channel: null, kind: "lounge", wide: false },
      { channel: null, kind: "pantry", wide: false },
    ]);
  }
  return rows;
}

function rowHeight(r: CellPlan[]) {
  return r.some((c) => c.wide) ? WIDE_H : CELL_H;
}

/** Big categories are split into several wings so no wing gets too tall. */
const MAX_ROWS_PER_WING = 7;

/**
 * @param layouts layout chosen by ADMIN per channel id (office theme only); others get a default by kind.
 */
export function buildWorld(snap: DiscordSnapshot, theme: ThemeId = "office", layouts: Record<string, LayoutId> = {}): World {
  const conv = theme === "convention";
  setCellSize(conv);
  const hallFloor = conv ? Tile.Expo : Tile.Wood;
  const palette = conv ? CONVENTION_COLORS : ZONE_COLORS;
  fillerCounter = 0;
  textCounter = 0;
  const cats = [...snap.categories].sort((a, b) => a.position - b.position);
  const plans = cats.flatMap((c) => {
    const isLobby = c.id === UNCATEGORIZED_ID;
    const rows = planWing(
      c.channels.slice().sort((a, b) => a.position - b.position),
      isLobby,
    );
    const parts: { cat: typeof c; isLobby: boolean; rows: CellPlan[][]; part: number }[] = [];
    for (let i = 0; i < rows.length || i === 0; i += MAX_ROWS_PER_WING)
      parts.push({ cat: c, isLobby: isLobby && i === 0, rows: rows.slice(i, i + MAX_ROWS_PER_WING), part: i / MAX_ROWS_PER_WING });
    return parts;
  });
  if (!plans.some((p) => p.isLobby)) {
    plans.unshift({
      cat: { id: UNCATEGORIZED_ID, name: "", position: -1, channels: [] },
      isLobby: true,
      part: 0,
      rows: [
        [
          { channel: null, kind: "lounge", wide: false },
          { channel: null, kind: "pantry", wide: false },
        ],
      ],
    });
  }

  const wingH = (rows: CellPlan[][]) => 1 + 2 + rows.reduce((s, r) => s + rowHeight(r) + 1, 0) + 1;

  // Wings per row: lobby alone on top, then enough per row to keep the map roughly screen-shaped.
  const restCount = plans.length - 1;
  const avgH = plans.reduce((s, p) => s + wingH(p.rows), 0) / Math.max(1, plans.length);
  const perRow = Math.min(12, Math.max(1, Math.round(Math.sqrt((restCount * avgH * 1.5) / WING_W)), Math.min(3, restCount)));
  const layoutRows: (typeof plans)[] = [];
  const lobby = plans.find((p) => p.isLobby)!;
  const rest = plans.filter((p) => !p.isLobby);
  layoutRows.push([lobby]);
  for (let i = 0; i < rest.length; i += perRow) layoutRows.push(rest.slice(i, i + perRow));

  const cols = Math.max(1, ...layoutRows.map((r) => r.length));
  const innerW = cols * WING_W + (cols - 1) * GAP;
  const W = innerW + 2 * (MARGIN + 1 + GAP);
  const H = layoutRows.reduce((s, r) => s + Math.max(...r.map((p) => wingH(p.rows))) + GAP, 0) + GAP + 2 * (MARGIN + 1);

  const tiles = new Uint8Array(W * H).fill(Tile.Grass);
  const solid = new Uint8Array(W * H);
  const zoneAt = new Int16Array(W * H).fill(-1);
  const zones: Zone[] = [];
  const wings: Wing[] = [];
  const furniture: Furniture[] = [];

  const idx = (x: number, y: number) => y * W + x;
  const set = (x: number, y: number, t: Tile) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    tiles[idx(x, y)] = t;
    solid[idx(x, y)] = t === Tile.Wall ? 1 : 0;
  };
  const fill = (x: number, y: number, w: number, h: number, t: Tile) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) set(i, j, t);
  };
  const rect = (x: number, y: number, w: number, h: number, t: Tile) => {
    for (let i = x; i < x + w; i++) {
      set(i, y, t);
      set(i, y + h - 1, t);
    }
    for (let j = y; j < y + h; j++) {
      set(x, j, t);
      set(x + w - 1, j, t);
    }
  };
  const put = (f: Furniture) => {
    furniture.push(f);
    if (f.solid) for (let j = f.y; j < f.y + f.h; j++) for (let i = f.x; i < f.x + f.w; i++) solid[idx(i, j)] = 1;
  };
  const sprite = (x: number, y: number, sprites: string[], solidFlag = true) =>
    put({ kind: "sprite", x, y, w: 1, h: 1, solid: solidFlag, sprites });

  // Building shell
  const bx = MARGIN;
  const by = MARGIN;
  const bw = W - 2 * MARGIN;
  const bh = H - 2 * MARGIN;
  fill(bx, by, bw, bh, hallFloor);
  rect(bx, by, bw, bh, Tile.Wall);
  // main entrance at the bottom + path to the edge
  const ex = Math.floor(W / 2) - 1;
  fill(ex, by + bh - 1, 3, 1, hallFloor);
  fill(ex, by + bh, 3, MARGIN, Tile.Path);
  // trees around the building
  for (let x = 1; x < W - 1; x += 4) {
    sprite(x, 1, ["tree_top"]);
    if (Math.abs(x - ex - 1) > 3) sprite(x, H - 2, ["tree_top"]);
  }
  for (let y = 5; y < H - 3; y += 4) {
    sprite(1, y, ["tree_top"]);
    sprite(W - 2, y, ["tree_top"]);
  }

  let colorI = 0;
  let cy = by + 1 + GAP;
  for (const lr of layoutRows) {
    const rowH = Math.max(...lr.map((p) => wingH(p.rows)));
    const rowW = lr.length * WING_W + (lr.length - 1) * GAP;
    let cx = Math.floor((W - rowW) / 2);
    for (const p of lr) {
      const wx = cx;
      const wy = cy;
      const ww = WING_W;
      const wh = wingH(p.rows);
      fill(wx, wy, ww, wh, p.isLobby ? Tile.Lobby : hallFloor);
      rect(wx, wy, ww, wh, Tile.Wall);
      // doorways: top, bottom, left, right (3 wide, centred)
      const mx = wx + Math.floor(ww / 2) - 1;
      const my = wy + Math.floor(wh / 2) - 1;
      const floor = p.isLobby ? Tile.Lobby : hallFloor;
      fill(mx, wy, 3, 1, floor);
      fill(mx, wy + wh - 1, 3, 1, floor);
      fill(wx, my, 1, 3, floor);
      fill(wx + ww - 1, my, 1, 3, floor);
      const wingName = p.isLobby ? snap.guild.name : p.part ? `${p.cat.name || "KÊNH CHUNG"} · ${p.part + 1}` : p.cat.name;
      wings.push({ categoryId: p.cat.id, name: wingName, x: wx, y: wy, w: ww, h: wh });

      let ry = wy + 3;
      for (const r of p.rows) {
        const h = rowHeight(r);
        let rx = wx + 2;
        for (const c of r) {
          const w = c.wide ? WIDE_W : CELL_W;
          const color = palette[colorI++ % palette.length];
          const z: Zone = {
            index: zones.length,
            channel: c.channel,
            categoryId: p.cat.id,
            categoryName: p.cat.name,
            kind: c.kind,
            x: rx,
            y: ry,
            w,
            h,
            color,
            closed: c.kind === "voice" || c.kind === "stage",
            seats: [],
            label: c.channel
              ? (c.kind === "voice" || c.kind === "stage" ? "" : "# ") + c.channel.name
              : c.kind === "pantry"
                ? "Pantry"
                : "Lounge",
          };
          zones.push(z);
          const tools = { fill, rect, set, put, sprite, solid, idx };
          if (conv) furnishConvention(z, tools);
          else {
            const chosen = (c.channel && layouts[c.channel.id]) || defaultLayout(z, z.kind === "text" ? textCounter++ : 0);
            z.layout = furnishOffice(z, tools, chosen);
          }
          for (let j = z.y; j < z.y + z.h; j++) for (let i = z.x; i < z.x + z.w; i++) zoneAt[idx(i, j)] = z.index;
          rx += w + 1;
        }
        ry += h + 1;
      }
      // a couple of plants by the wing door
      if (conv) {
        put({ kind: "banner", x: mx - 1, y: wy + 1, w: 1, h: 1, solid: true, color: palette[wings.length % palette.length] });
        put({ kind: "banner", x: mx + 3, y: wy + 1, w: 1, h: 1, solid: true, color: palette[(wings.length + 3) % palette.length] });
      } else {
        sprite(mx - 1, wy + 1, ["tree_pot", "plant"]);
        sprite(mx + 3, wy + 1, ["tree_pot", "plant"]);
      }
      cx += ww + GAP;
    }
    cy += rowH + GAP;
  }

  // Walls of closed rooms must not be part of the zone (so the label sits inside)
  // and seats must stay walkable even when furniture is solid around them.
  for (const z of zones) for (const s of z.seats) solid[idx(s.x, s.y)] = 0;

  const lobbyWing = wings[0];
  const spawn = { x: lobbyWing.x + Math.floor(lobbyWing.w / 2), y: lobbyWing.y + 2 };
  return { w: W, h: H, tiles, solid, zoneAt, zones, wings, furniture, spawn, guildName: snap.guild.name, theme };
}

export type Tools = {
  fill: (x: number, y: number, w: number, h: number, t: Tile) => void;
  rect: (x: number, y: number, w: number, h: number, t: Tile) => void;
  set: (x: number, y: number, t: Tile) => void;
  put: (f: Furniture) => void;
  sprite: (x: number, y: number, sprites: string[], solid?: boolean) => void;
  solid: Uint8Array;
  idx: (x: number, y: number) => number;
};

/** Zone of a channel id. */
const channelIndex = new WeakMap<World, Map<string, Zone>>();

/** O(1) channel → room lookup (index built once per world). */
export function zoneOfChannel(world: World, channelId: string) {
  let idx = channelIndex.get(world);
  if (!idx) {
    idx = new Map();
    for (const z of world.zones) if (z.channel) idx.set(z.channel.id, z);
    channelIndex.set(world, idx);
  }
  return idx.get(channelId) ?? null;
}

/** Free walkable tiles inside a zone, used when seats run out. */
export function standingSpots(world: World, z: Zone) {
  const out: { x: number; y: number }[] = [];
  for (let j = z.y + 1; j < z.y + z.h - 1; j++)
    for (let i = z.x + 1; i < z.x + z.w - 1; i++) if (!world.solid[j * world.w + i]) out.push({ x: i, y: j });
  return out;
}
