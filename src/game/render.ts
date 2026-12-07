import { T, Tile, type Furniture, type World, type Zone } from "./world";

/** Pixel-art renderer for the static part of the map (floors, walls, furniture). */

export type SpriteMap = Map<string, HTMLImageElement>;

export const PROP_SPRITES = [
  "bottle_bottom", "bottle_top", "bucket", "burger", "cactus_pot", "cactus_top", "candle_bottom", "candle_top",
  "chest", "coin", "crate", "cream", "donut", "door_bottom", "door_top", "gem", "glass_bottom", "glass_top", "hay",
  "heart", "mug", "mushroom", "pizza", "plant", "pumpkin", "seedling", "sign", "sprout", "sunflower_bottom",
  "sunflower_top", "sushi", "tomato", "tree_pot", "tree_top", "watering_can",
];

/** Office furniture and floors (public/assets/office): Office Furniture Pixel Art, Pixel Life Desk Essentials,
 *  and floor tiles from Office Pixel Art by Imersa Studios. See public/assets/office/CREDITS.txt. */
export const OFFICE_SPRITES = [
  "big_filing_cabinet", "big_office_printer", "big_plant", "big_round_table", "big_sofa", "big_sofa_2", "bin", "board",
  "books", "bookshelf", "boss_chair", "boss_desk", "chair", "chair_2", "coffee_machine", "desk", "desk_2",
  "filing_cabinet_small", "filing_cabinet_tall", "folders", "folders_2", "papers", "printer", "printer_furniture",
  "small_plant", "small_sofa", "small_table", "tall_bookshelf", "vending_machine", "wall_clock", "wall_graph",
  "wall_note", "wall_note_2", "wall_shelf", "water_dispenser", "wide_filing_cabinet",
  "de_desk", "de_paper", "de_pencil", "de_sticky", "de_pencil_cup", "de_paper_pile", "de_brick", "de_mug",
  "de_keyboard", "de_mouse", "de_monitor", "de_extinguisher", "de_chart", "de_tiles", "de_wall_peach", "de_door",
  "im_floor_wood", "im_floor_carpet", "im_floor_vinyl",
];

export const CHARACTER_IDS = ["00", "02", "04", "06", "09", "01", "03", "05", "07", "10"];
/** Walk frame for each idle frame (Kenney packs them in pairs). */
export const WALK_FRAME: Record<string, string> = { "00": "01", "02": "03", "04": "05", "06": "07", "09": "10", "01": "00", "03": "02", "05": "04", "07": "06", "10": "09" };

export function loadSprites(base = (process.env.NEXT_PUBLIC_BASE_PATH ?? "") + "/assets"): Promise<SpriteMap> {
  const entries: [string, string][] = [
    ...PROP_SPRITES.map((n) => [n, `${base}/props/${n}.png`] as [string, string]),
    ...OFFICE_SPRITES.map((n) => [`o:${n}`, `${base}/office/${n}.png`] as [string, string]),
    ...Object.keys(WALK_FRAME).map((id) => [`char_${id}`, `${base}/characters/char_${id}.png`] as [string, string]),
  ];
  return Promise.all(
    entries.map(
      ([name, src]) =>
        new Promise<[string, HTMLImageElement]>((resolve) => {
          const img = new Image();
          img.onload = () => resolve([name, img]);
          img.onerror = () => resolve([name, img]);
          img.src = src;
        }),
    ),
  ).then((list) => new Map(list));
}

// deterministic noise so the map looks the same on every load
function hash(x: number, y: number) {
  let h = (x * 374761393 + y * 668265263) ^ 0x5bd1e995;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v + amt * 255)));
  const r = c((n >> 16) & 255), g = c((n >> 8) & 255), b = c(n & 255);
  return `rgb(${r},${g},${b})`;
}

/** Office pack sprites are 16 px art; characters are 24 px, so furniture is drawn 1.5x. */
export const OFFICE_SCALE = 1.5;

/** Everything that does not move: floors, walls, furniture. Drawn region by region (see StaticLayer). */
function drawRegion(
  g: CanvasRenderingContext2D,
  world: World,
  sprites: SpriteMap,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  zones: Zone[],
  furniture: Furniture[],
) {
  const pattern = (name: string) => {
    const img = sprites.get(`o:${name}`);
    const p = img && img.complete && img.naturalWidth ? g.createPattern(img, "repeat") : null;
    p?.setTransform(new DOMMatrix().scale(OFFICE_SCALE));
    return p;
  };
  const woodP = pattern("im_floor_wood");
  const vinylP = pattern("im_floor_vinyl");
  const carpetP = pattern("im_floor_carpet");
  const tilesP = pattern("de_tiles");
  const brickP = pattern("de_brick");

  const tileAt = (x: number, y: number) => (x < 0 || y < 0 || x >= world.w || y >= world.h ? Tile.Grass : world.tiles[y * world.w + x]);

  // floors
  for (let y = Math.max(0, y0); y < Math.min(world.h, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(world.w, x1); x++) {
      const t = tileAt(x, y);
      const px = x * T, py = y * T;
      const zi = world.zoneAt[y * world.w + x];
      const zone = zi >= 0 ? world.zones[zi] : null;
      switch (t) {
        case Tile.Grass: {
          g.fillStyle = "#79c267";
          g.fillRect(px, py, T, T);
          for (let i = 0; i < 4; i++) {
            const r = hash(x * 4 + i, y);
            g.fillStyle = r > 0.5 ? "#6ab35a" : "#8fd47a";
            g.fillRect(px + Math.floor(r * 16), py + Math.floor(hash(y, x * 4 + i) * 16), 2, 2);
          }
          break;
        }
        case Tile.Path: {
          g.fillStyle = "#d8c3a0";
          g.fillRect(px, py, T, T);
          g.fillStyle = "#c4ad88";
          g.fillRect(px + 2, py + 3, 6, 5);
          g.fillRect(px + 10, py + 10, 6, 5);
          break;
        }
        case Tile.Wood: {
          if (woodP) {
            g.fillStyle = woodP;
            g.fillRect(px, py, T, T);
            g.fillStyle = "rgba(255,240,220,0.32)"; // lighter, so hallways stay calm next to rooms
            g.fillRect(px, py, T, T);
            break;
          }
          g.fillStyle = "#ecd3ab";
          g.fillRect(px, py, T, T);
          g.fillStyle = "#dcbd8f";
          for (let i = 0; i < 3; i++) g.fillRect(px, py + i * 6 + 5, T, 1);
          const off = (y * 7) % 18;
          g.fillRect(px + ((off + x * 5) % 18), py, 1, 5);
          g.fillRect(px + ((off + 9 + x * 5) % 18), py + 6, 1, 5);
          g.fillRect(px + ((off + 4 + x * 5) % 18), py + 12, 1, 5);
          break;
        }
        case Tile.Expo: {
          g.fillStyle = "#2f3a5c";
          g.fillRect(px, py, T, T);
          g.fillStyle = (x + y) % 2 ? "#34416a" : "#2b3554";
          g.fillRect(px + 1, py + 1, T - 2, T - 2);
          if ((x * 3 + y * 5) % 11 === 0) {
            g.fillStyle = "#4a5a8f";
            g.fillRect(px + 7, py + 7, 4, 4);
          }
          break;
        }
        case Tile.Lobby: {
          if (tilesP) {
            g.fillStyle = tilesP;
            g.fillRect(px, py, T, T);
            break;
          }
          g.fillStyle = (x + y) % 2 ? "#ebe6dc" : "#e1dbcf";
          g.fillRect(px, py, T, T);
          g.fillStyle = "#d6cfc0";
          g.fillRect(px, py + T - 1, T, 1);
          g.fillRect(px + T - 1, py, 1, T);
          break;
        }
        case Tile.Carpet: {
          const base = zone?.color ?? "#8a8fd6";
          if (carpetP) {
            // grey carpet texture tinted with the channel's colour
            g.fillStyle = base;
            g.fillRect(px, py, T, T);
            g.globalCompositeOperation = "multiply";
            g.globalAlpha = 0.45;
            g.fillStyle = carpetP;
            g.fillRect(px, py, T, T);
            g.globalAlpha = 1;
            g.globalCompositeOperation = "source-over";
            break;
          }
          g.fillStyle = base;
          g.fillRect(px, py, T, T);
          g.fillStyle = shade(base, (x + y) % 2 ? 0.05 : -0.04);
          g.fillRect(px + 1, py + 1, T - 2, T - 2);
          g.fillStyle = shade(base, -0.08);
          g.fillRect(px + 4, py + 4, 2, 2);
          g.fillRect(px + 12, py + 12, 2, 2);
          break;
        }
        case Tile.RoomFloor: {
          if (vinylP) {
            g.fillStyle = vinylP;
            g.fillRect(px, py, T, T);
            break;
          }
          g.fillStyle = "#a9b1c2";
          g.fillRect(px, py, T, T);
          g.fillStyle = (x + y) % 2 ? "#b3bbcb" : "#a2aabb";
          g.fillRect(px + 1, py + 1, T - 2, T - 2);
          break;
        }
        case Tile.Stage: {
          g.fillStyle = "#8a5a3c";
          g.fillRect(px, py, T, T);
          g.fillStyle = "#7a4c31";
          g.fillRect(px, py + 8, T, 1);
          g.fillRect(px + ((x * 7) % 18), py, 1, 8);
          break;
        }
        case Tile.Library: {
          g.fillStyle = "#c99364";
          g.fillRect(px, py, T, T);
          g.fillStyle = "#b98256";
          for (let i = 0; i < 3; i++) g.fillRect(px + i * 6, py + ((x + y + i) % 2) * 9, 5, 9);
          break;
        }
        case Tile.Wall:
          break; // drawn after, so faces can overlap floor
      }
    }
  }

  // zone borders for open areas (thin darker outline, like Gather team areas)
  for (const z of zones) {
    if (z.closed) continue;
    g.strokeStyle = shade(z.color, -0.18);
    g.lineWidth = 2;
    g.strokeRect(z.x * T + 1, z.y * T + 1, z.w * T - 2, z.h * T - 2);
  }

  // walls: top cap + front face when the tile below is open floor
  const wingTop = new Set(world.wings.map((w) => w.y));
  for (let y = Math.max(0, y0); y < Math.min(world.h, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(world.w, x1); x++) {
      if (tileAt(x, y) !== Tile.Wall) continue;
      const px = x * T, py = y * T;
      const below = tileAt(x, y + 1) !== Tile.Wall;
      g.fillStyle = "#3b4052";
      g.fillRect(px, py, T, T);
      g.fillStyle = "#4b5168";
      g.fillRect(px + 1, py + 1, T - 2, below ? 6 : T - 2);
      if (below) {
        g.fillStyle = brickP ?? "#6b728c";
        g.fillRect(px, py + 8, T, T - 8);
        g.fillStyle = "#5a6079";
        g.fillRect(px, py + T - 2, T, 2);
        // windows on outer/wing top walls
        if ((wingTop.has(y) || y === 3) && x % 3 !== 0) {
          g.fillStyle = "#2c3142";
          g.fillRect(px + 1, py + 9, T - 2, 7);
          g.fillStyle = "#9fe3dc";
          g.fillRect(px + 2, py + 10, T - 4, 5);
          g.fillStyle = "#c9f3ee";
          g.fillRect(px + 3, py + 10, 3, 5);
        }
      }
    }
  }

  // wall decor inside closed rooms: clock, chart, notes on the back wall
  for (const z of zones) {
    if (!z.closed) continue;
    const wy = z.y * T + T - 1;
    const deco = ["wall_graph", "wall_clock", "wall_note", "wall_shelf", "wall_note_2"];
    const spots = [z.x + 2, z.x + z.w - 3]; // the room's name tag sits in the middle
    spots.forEach((tx, i) => drawImg(g, sprites, deco[(z.index + i) % deco.length], tx * T + T / 2, wy));
  }

  // furniture, back to front (the list comes pre-sorted)
  for (const f of furniture) drawFurniture(g, f, sprites);
}

const CHUNK = 16; // tiles per chunk side
const PAD = 3; // furniture can be drawn up to 3 tiles above / beside its footprint

/**
 * The static map, rendered lazily in 16x16-tile chunks and cached (LRU).
 * Only chunks on screen are rendered, a few per frame, so a 500-room map never needs one giant canvas.
 * Chunks are rendered at 2x when zoomed in (so 1.5x furniture stays crisp) and at 1x when zoomed out.
 */
export class StaticLayer {
  private cache = new Map<string, HTMLCanvasElement>();
  private pixels = 0;
  private furnitureByChunk = new Map<string, Furniture[]>();
  private zonesByChunk = new Map<string, Zone[]>();
  private maxPixels: number;

  constructor(
    private world: World,
    private sprites: SpriteMap,
  ) {
    // ~96 MB of chunk bitmaps on desktop, less on small screens
    this.maxPixels = (typeof window !== "undefined" && window.innerWidth < 900 ? 10 : 24) * 1024 * 1024;
    const sorted = [...world.furniture].sort((a, b) => a.y + a.h - (b.y + b.h));
    const add = <V>(map: Map<string, V[]>, v: V, x0: number, y0: number, x1: number, y1: number) => {
      for (let cy = Math.floor(y0 / CHUNK); cy <= Math.floor(y1 / CHUNK); cy++)
        for (let cx = Math.floor(x0 / CHUNK); cx <= Math.floor(x1 / CHUNK); cx++) {
          const k = `${cx},${cy}`;
          let list = map.get(k);
          if (!list) map.set(k, (list = []));
          list.push(v);
        }
    };
    for (const f of sorted) add(this.furnitureByChunk, f, f.x - PAD, f.y - PAD, f.x + f.w + PAD, f.y + f.h + 1);
    for (const z of world.zones) add(this.zonesByChunk, z, z.x - 1, z.y - 1, z.x + z.w + 1, z.y + z.h + 1);
  }

  private render(cx: number, cy: number, res: number) {
    const size = CHUNK * T;
    const cv = document.createElement("canvas");
    cv.width = cv.height = size * res;
    const g = cv.getContext("2d")!;
    g.imageSmoothingEnabled = false;
    g.setTransform(res, 0, 0, res, -cx * size * res, -cy * size * res);
    const k = `${cx},${cy}`;
    const x0 = cx * CHUNK, y0 = cy * CHUNK;
    drawRegion(g, this.world, this.sprites, x0 - 1, y0 - 1, x0 + CHUNK + 1, y0 + CHUNK + 2, this.zonesByChunk.get(k) ?? [], this.furnitureByChunk.get(k) ?? []);
    return cv;
  }

  private get(cx: number, cy: number, res: number, allowRender: boolean) {
    const key = `${cx},${cy},${res}`;
    const hit = this.cache.get(key);
    if (hit) {
      this.cache.delete(key); // refresh LRU order
      this.cache.set(key, hit);
      return hit;
    }
    if (!allowRender) return null;
    const cv = this.render(cx, cy, res);
    this.cache.set(key, cv);
    this.pixels += cv.width * cv.height;
    while (this.pixels > this.maxPixels && this.cache.size > 1) {
      const [oldKey, old] = this.cache.entries().next().value as [string, HTMLCanvasElement];
      this.cache.delete(oldKey);
      this.pixels -= old.width * old.height;
      old.width = old.height = 0; // free the bitmap now
    }
    return cv;
  }

  /**
   * Draw the part of the map inside the view (world px). The context must already be in world coordinates.
   * Returns true when some chunks are still missing (the caller can keep drawing frames until it is complete).
   */
  draw(g: CanvasRenderingContext2D, view: { x: number; y: number; w: number; h: number }, zoom: number, budget = 4) {
    const size = CHUNK * T;
    const res = zoom >= 1.5 ? 2 : 1;
    const cx0 = Math.max(0, Math.floor(view.x / size)), cy0 = Math.max(0, Math.floor(view.y / size));
    const cx1 = Math.min(Math.ceil(this.world.w / CHUNK) - 1, Math.floor((view.x + view.w) / size));
    const cy1 = Math.min(Math.ceil(this.world.h / CHUNK) - 1, Math.floor((view.y + view.h) / size));
    let missing = false;
    for (let cy = cy0; cy <= cy1; cy++)
      for (let cx = cx0; cx <= cx1; cx++) {
        const cached = this.cache.has(`${cx},${cy},${res}`);
        let cv = this.get(cx, cy, res, cached || budget > 0);
        if (!cached && cv) budget--;
        if (!cv) {
          // not rendered yet at this resolution: use the other resolution if cached, else a placeholder
          cv = this.get(cx, cy, res === 2 ? 1 : 2, false);
          missing = true;
        }
        if (cv) g.drawImage(cv, cx * size, cy * size, size, size);
        else {
          g.fillStyle = "#3a3d4a";
          g.fillRect(cx * size, cy * size, size, size);
        }
      }
    return missing;
  }

  /** Render every chunk around a point ahead of time (e.g. after a teleport). */
  warm(x: number, y: number, radiusChunks = 1, res = 2) {
    const size = CHUNK * T;
    const cx = Math.floor(x / size), cy = Math.floor(y / size);
    for (let dy = -radiusChunks; dy <= radiusChunks; dy++)
      for (let dx = -radiusChunks; dx <= radiusChunks; dx++) {
        const X = cx + dx, Y = cy + dy;
        if (X >= 0 && Y >= 0 && X * CHUNK < this.world.w && Y * CHUNK < this.world.h) this.get(X, Y, res, true);
      }
  }

  dispose() {
    for (const cv of this.cache.values()) cv.width = cv.height = 0;
    this.cache.clear();
    this.pixels = 0;
  }
}

function drawSprite(g: CanvasRenderingContext2D, sprites: SpriteMap, name: string, x: number, y: number, size = T) {
  const img = sprites.get(name);
  if (img && img.complete && img.naturalWidth) g.drawImage(img, x, y, size, size);
}

/** Draw an office sprite at native size, centred on cx with its bottom edge on `bottom`. */
function drawImg(g: CanvasRenderingContext2D, sprites: SpriteMap, name: string, cx: number, bottom: number) {
  const img = sprites.get(`o:${name}`);
  if (!img || !img.complete || !img.naturalWidth) return false;
  const w = img.naturalWidth * OFFICE_SCALE;
  const h = img.naturalHeight * OFFICE_SCALE;
  const snap = (v: number) => Math.round(v * 2) / 2; // half-pixel grid = whole pixels in 2x chunks
  g.drawImage(img, snap(cx - w / 2), snap(bottom - h), w, h);
  return true;
}

const TABLE_ITEMS = ["de_paper", "de_mug", "de_keyboard", "de_sticky", "de_paper", "de_mug"];

function drawFurniture(g: CanvasRenderingContext2D, f: Furniture, sprites: SpriteMap) {
  const x = f.x * T, y = f.y * T, w = f.w * T, h = f.h * T;
  const cx = x + w / 2;
  const fh = hash(f.x, f.y);
  switch (f.kind) {
    case "img": {
      drawImg(g, sprites, f.sprites?.[0] ?? "", cx, y + h - 1 - (f.lift ?? 0));
      return;
    }
    case "desk": {
      if (drawImg(g, sprites, fh > 0.5 ? "desk" : "desk_2", cx, y + T)) return;
      g.fillStyle = "rgba(0,0,0,0.15)";
      g.fillRect(x + 1, y + 4, w - 2, h - 2);
      g.fillStyle = "#f4f5f8";
      g.fillRect(x + 1, y + 1, w - 2, 11);
      g.fillStyle = "#c9ccd6";
      g.fillRect(x + 1, y + 12, w - 2, 4);
      g.fillStyle = "#8d93a3";
      g.fillRect(x + 3, y + 13, 10, 1);
      // monitor
      g.fillStyle = "#2b2f3a";
      g.fillRect(x + w / 2 - 7, y - 4, 14, 9);
      g.fillStyle = "#5ab4e5";
      g.fillRect(x + w / 2 - 6, y - 3, 12, 6);
      g.fillStyle = "#2b2f3a";
      g.fillRect(x + w / 2 - 1, y + 5, 2, 3);
      // keyboard
      g.fillStyle = "#d9dce4";
      g.fillRect(x + w / 2 - 5, y + 8, 10, 2);
      if (f.item) drawSprite(g, sprites, f.item, x + w - 12, y - 1, 10);
      break;
    }
    case "chair": {
      if (drawImg(g, sprites, "chair", cx, y + T - 1)) return;
      g.fillStyle = "rgba(0,0,0,0.18)";
      g.beginPath();
      g.ellipse(x + 9, y + 13, 7, 4, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#3a4160";
      g.beginPath();
      g.ellipse(x + 9, y + 9, 6, 5, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#252a40";
      if (f.facing === "down") g.fillRect(x + 3, y + 2, 12, 4);
      else g.fillRect(x + 3, y + 12, 12, 4);
      break;
    }
    case "table":
    case "tableSmall": {
      if (f.kind === "tableSmall" && f.w === 2 && f.h === 2 && drawImg(g, sprites, "big_round_table", cx, y + h - 1)) {
        if (f.item) drawImg(g, sprites, f.item === "pizza" ? "de_paper_pile" : "de_mug", cx, y + h / 2);
        return;
      }
      if (sprites.get("o:de_mug")?.naturalWidth) {
        // slate meeting table matching the furniture pack
        g.fillStyle = "rgba(0,0,0,0.18)";
        g.fillRect(x + 2, y + 5, w - 2, h - 2);
        g.fillStyle = "#3d4256";
        g.fillRect(x + 1, y + 1, w - 2, h - 2);
        g.fillStyle = "#5d6480";
        g.fillRect(x + 1, y + 1, w - 2, h - 6);
        g.fillStyle = "#6e7694";
        g.fillRect(x + 2, y + 2, w - 4, 2);
        if (f.kind === "table") for (let i = 0; i < f.w; i += 2) drawImg(g, sprites, TABLE_ITEMS[(i + f.x) % TABLE_ITEMS.length], x + i * T + T / 2, y + Math.min(h - 6, 14));
        else if (f.item) drawSprite(g, sprites, f.item, cx - 6, y + h / 2 - 8, 12);
        else drawImg(g, sprites, "de_mug", cx, y + h - 6);
        return;
      }
      g.fillStyle = "rgba(0,0,0,0.15)";
      g.fillRect(x + 2, y + 4, w - 2, h - 2);
      g.fillStyle = "#b7834f";
      g.fillRect(x + 1, y + 1, w - 2, h - 3);
      g.fillStyle = "#d29d63";
      g.fillRect(x + 2, y + 2, w - 4, h - 6);
      g.fillStyle = "#9a6a3c";
      g.fillRect(x + 1, y + h - 3, w - 2, 2);
      if (f.item) {
        if (f.kind === "table") for (let i = 1; i < f.w; i += 2) drawSprite(g, sprites, f.item, x + i * T - 4, y + 3, 10);
        else drawSprite(g, sprites, f.item, x + w / 2 - 6, y + h / 2 - 7, 12);
      }
      break;
    }
    case "sofa": {
      const sofa = sprites.get("o:big_sofa");
      if (sofa?.naturalWidth) {
        const n = Math.max(1, Math.round(w / (sofa.naturalWidth * OFFICE_SCALE)));
        const step = w / n;
        for (let i = 0; i < n; i++) drawImg(g, sprites, "big_sofa", x + step * i + step / 2, y + T + 2);
        return;
      }
      const c = f.color ?? "#e7a07a";
      g.fillStyle = "rgba(0,0,0,0.15)";
      g.fillRect(x + 1, y + 5, w - 2, h - 3);
      g.fillStyle = shade(c, -0.15);
      g.fillRect(x, y + 1, w, h - 2);
      g.fillStyle = c;
      g.fillRect(x + 3, y + 5, w - 6, h - 8);
      g.fillStyle = shade(c, 0.08);
      for (let i = 0; i < f.w; i++) g.fillRect(x + 4 + i * T, y + 6, T - 6, 5);
      break;
    }
    case "bookshelf": {
      const bs = sprites.get("o:tall_bookshelf");
      if (bs?.naturalWidth) {
        const bw = bs.naturalWidth * OFFICE_SCALE;
        const n = Math.floor(w / bw);
        const left = x + (w - n * bw) / 2;
        for (let i = 0; i < n; i++) drawImg(g, sprites, i % 3 === 1 ? "bookshelf" : "tall_bookshelf", left + i * bw + bw / 2, y + h - 2);
        return;
      }
      g.fillStyle = "#5c3b24";
      g.fillRect(x, y - 6, w, h + 4);
      g.fillStyle = "#3f2818";
      const shelves = 3;
      for (let s = 0; s < shelves; s++) {
        const sy = y - 4 + s * 11;
        g.fillRect(x + 2, sy, w - 4, 9);
        for (let b = 0; b < (w - 6) / 4; b++) {
          const hue = Math.floor(hash(f.x * 13 + b, f.y * 7 + s) * 6);
          g.fillStyle = ["#d9534f", "#5bc0de", "#f0ad4e", "#5cb85c", "#9b59b6", "#ecf0f1"][hue];
          g.fillRect(x + 3 + b * 4, sy + 1 + (b % 3 === 0 ? 2 : 0), 3, 8 - (b % 3 === 0 ? 2 : 0));
        }
        g.fillStyle = "#3f2818";
      }
      break;
    }
    case "tv": {
      g.fillStyle = "#1f2230";
      g.fillRect(x + 2, y + 4, w - 4, 12);
      g.fillStyle = "#3a6ea5";
      g.fillRect(x + 4, y + 6, w - 8, 8);
      g.fillStyle = "#79b8ff";
      g.fillRect(x + 6, y + 7, 10, 2);
      g.fillRect(x + 6, y + 10, 18, 1);
      break;
    }
    case "board": {
      if (f.h === 1 && sprites.get("o:wall_note")?.naturalWidth) {
        // whiteboard on legs with sticky notes and a chart
        g.fillStyle = "rgba(0,0,0,0.18)";
        g.fillRect(x + 3, y + 14, w - 6, 3);
        g.fillStyle = "#3d4256";
        g.fillRect(x + 4, y + 8, 2, 8);
        g.fillRect(x + w - 6, y + 8, 2, 8);
        g.fillStyle = "#5d6480";
        g.fillRect(x + 1, y - 12, w - 2, 22);
        g.fillStyle = "#eef1f6";
        g.fillRect(x + 3, y - 10, w - 6, 17);
        g.fillStyle = "#9aa3b8";
        g.fillRect(x + 3, y + 6, w - 6, 1);
        g.fillStyle = "#5aa0e5";
        g.fillRect(x + 8, y - 6, Math.min(30, w - 20), 1);
        g.fillStyle = "#e5675a";
        g.fillRect(x + 8, y - 2, Math.min(22, w - 24), 1);
        const deco = ["wall_note", "de_chart", "wall_note_2", "wall_graph"];
        const n = Math.max(1, Math.floor((w - 30) / 26));
        for (let i = 0; i < n; i++) drawImg(g, sprites, deco[(i + f.x) % deco.length], x + 30 + i * 26, y + 6);
        break;
      }
      g.fillStyle = "#6d4c33";
      g.fillRect(x, y - 4, w, h + 2);
      g.fillStyle = "#c9935b";
      g.fillRect(x + 3, y - 1, w - 6, h - 4);
      const notes = ["#fff6a5", "#a5f0ff", "#ffc4e1", "#c8ffb0", "#ffffff"];
      for (let i = 0; i < 7; i++) {
        g.fillStyle = notes[i % notes.length];
        const nx = x + 6 + ((i * 15) % (w - 18));
        const ny = y + 1 + (i % 2) * 14;
        g.fillRect(nx, ny, 10, 10);
        g.fillStyle = "#d9534f";
        g.fillRect(nx + 4, ny, 2, 2);
      }
      break;
    }
    case "counter": {
      g.fillStyle = "#3d4256";
      g.fillRect(x, y + 4, w, h - 2);
      g.fillStyle = "#6e7694";
      g.fillRect(x, y, w, 10);
      g.fillStyle = "#565d78";
      g.fillRect(x, y + 10, w, 2);
      break;
    }
    case "podium": {
      g.fillStyle = "#4e3423";
      g.fillRect(x + 4, y, w - 8, h);
      g.fillStyle = "#7a5236";
      g.fillRect(x + 5, y + 1, w - 10, 6);
      break;
    }
    case "beanbag": {
      const c = f.color ?? "#3b82f6";
      g.fillStyle = "rgba(0,0,0,0.18)";
      g.beginPath();
      g.ellipse(x + 9, y + 13, 8, 4, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = c;
      g.beginPath();
      g.ellipse(x + 9, y + 9, 8, 7, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "rgba(255,255,255,0.35)";
      g.fillRect(x + 5, y + 5, 4, 3);
      break;
    }
    case "rug": {
      if (f.color) {
        g.fillStyle = f.color;
        g.fillRect(x + 2, y, w - 4, h);
        g.fillStyle = "#ffd166";
        g.fillRect(x + 2, y, 1, h);
        g.fillRect(x + w - 3, y, 1, h);
        break;
      }
      g.fillStyle = "#f4e7d3";
      g.fillRect(x, y, w, h);
      g.fillStyle = "#e0a96d";
      g.fillRect(x + 3, y + 3, w - 6, h - 6);
      g.fillStyle = "#f4e7d3";
      g.fillRect(x + 6, y + 6, w - 12, h - 12);
      break;
    }
    case "fridge": {
      if (drawImg(g, sprites, "vending_machine", cx, y + h - 1)) return;
      g.fillStyle = "#e9edf2";
      g.fillRect(x + 1, y - 6, w - 2, h + 4);
      g.fillStyle = "#b7bfcc";
      g.fillRect(x + 1, y + 8, w - 2, 1);
      g.fillRect(x + w - 5, y - 2, 2, 6);
      g.fillRect(x + w - 5, y + 12, 2, 8);
      break;
    }
    case "water": {
      if (drawImg(g, sprites, "water_dispenser", cx, y + h - 1)) return;
      g.fillStyle = "#e9edf2";
      g.fillRect(x + 4, y + 6, 10, 11);
      g.fillStyle = "#4fb3f6";
      g.fillRect(x + 5, y - 3, 8, 9);
      g.fillStyle = "#9ad6ff";
      g.fillRect(x + 6, y - 2, 2, 6);
      break;
    }
    case "arcade": {
      g.fillStyle = "#2a1f4a";
      g.fillRect(x + 1, y - 8, w - 2, h + 6);
      g.fillStyle = "#ff5c8a";
      g.fillRect(x + 2, y - 7, w - 4, 3);
      g.fillStyle = "#59e0ff";
      g.fillRect(x + 3, y - 3, w - 6, 7);
      g.fillStyle = "#ffd166";
      g.fillRect(x + 4, y + 7, 3, 3);
      g.fillStyle = "#ef476f";
      g.fillRect(x + 10, y + 7, 3, 3);
      break;
    }
    case "booth": {
      const c = f.color ?? "#e2465c";
      g.fillStyle = "rgba(0,0,0,0.2)";
      g.fillRect(x, y + 4, w, h);
      g.fillStyle = shade(c, -0.25);
      g.fillRect(x, y - 8, w, h + 6);
      g.fillStyle = c;
      g.fillRect(x + 2, y - 6, w - 4, h + 2);
      // stripes
      g.fillStyle = shade(c, 0.12);
      for (let i = 0; i < w; i += 12) g.fillRect(x + 2 + i, y - 6, 5, h + 2);
      // big screen
      const sw = Math.min(w - 40, 90);
      const sx = x + (w - sw) / 2;
      g.fillStyle = "#14161f";
      g.fillRect(sx, y - 4, sw, h - 4);
      g.fillStyle = "#3a86ff";
      g.fillRect(sx + 2, y - 2, sw - 4, h - 8);
      g.fillStyle = "#8ecae6";
      g.fillRect(sx + 6, y + 2, 14, 10);
      g.fillStyle = "#ffb703";
      g.fillRect(sx + sw - 22, y + 6, 12, 6);
      g.fillStyle = "#06d6a0";
      g.fillRect(sx + 26, y + 10, sw - 56, 3);
      // light bulbs on top
      for (let i = 4; i < w - 2; i += 8) {
        g.fillStyle = "#fff3b0";
        g.fillRect(x + i, y - 8, 2, 2);
      }
      break;
    }
    case "kiosk": {
      const c = f.color ?? "#3a86ff";
      g.fillStyle = "rgba(0,0,0,0.2)";
      g.fillRect(x + 1, y + 6, w - 2, h - 4);
      g.fillStyle = "#e9edf2";
      g.fillRect(x + 2, y + 4, w - 4, h - 4);
      g.fillStyle = c;
      g.fillRect(x + 2, y + h - 4, w - 4, 3);
      g.fillStyle = "#14161f";
      g.fillRect(x + 4, y - 8, w - 8, 13);
      g.fillStyle = "#59e0ff";
      g.fillRect(x + 5, y - 7, w - 10, 10);
      g.fillStyle = "#ff5c8a";
      g.fillRect(x + 8, y - 4, 5, 4);
      // controller
      g.fillStyle = "#3a3f55";
      g.fillRect(x + w / 2 - 5, y + 7, 10, 4);
      break;
    }
    case "pc": {
      g.fillStyle = "rgba(0,0,0,0.18)";
      g.fillRect(x + 1, y + 4, w - 2, h - 2);
      g.fillStyle = "#2d3142";
      g.fillRect(x + 1, y + 1, w - 2, 11);
      g.fillStyle = "#1c1f2b";
      g.fillRect(x + 1, y + 12, w - 2, 4);
      g.fillStyle = "#14161f";
      g.fillRect(x + w / 2 - 9, y - 6, 18, 11);
      g.fillStyle = "#ff006e";
      g.fillRect(x + w / 2 - 8, y - 5, 16, 8);
      g.fillStyle = "#ffbe0b";
      g.fillRect(x + w / 2 - 5, y - 2, 4, 3);
      g.fillStyle = "#8338ec";
      g.fillRect(x + 4, y + 7, 4, 3);
      g.fillStyle = "#c8cbd6";
      g.fillRect(x + w / 2 - 6, y + 8, 12, 2);
      break;
    }
    case "trophy": {
      g.fillStyle = "rgba(0,0,0,0.2)";
      g.fillRect(x + 4, y + 14, 10, 3);
      g.fillStyle = "#6d4c33";
      g.fillRect(x + 5, y + 11, 8, 5);
      g.fillStyle = "#e0a800";
      g.fillRect(x + 8, y + 7, 2, 4);
      g.fillStyle = "#ffcf33";
      g.fillRect(x + 4, y - 2, 10, 9);
      g.fillRect(x + 2, y, 2, 4);
      g.fillRect(x + 14, y, 2, 4);
      g.fillStyle = "#fff3b0";
      g.fillRect(x + 6, y - 1, 2, 5);
      break;
    }
    case "banner": {
      const c = f.color ?? "#ff006e";
      g.fillStyle = "#5a6079";
      g.fillRect(x + 8, y - 12, 2, 28);
      g.fillStyle = c;
      g.fillRect(x + 2, y - 12, 14, 20);
      g.fillStyle = shade(c, 0.2);
      g.fillRect(x + 5, y - 8, 8, 3);
      g.fillRect(x + 5, y - 2, 8, 3);
      g.fillStyle = shade(c, -0.2);
      g.fillRect(x + 2, y + 8, 6, 3);
      g.fillRect(x + 10, y + 8, 6, 3);
      break;
    }
    case "sprite": {
      const first = f.sprites?.[0];
      if (first === "tree_pot" && drawImg(g, sprites, fh > 0.45 ? "big_plant" : "small_plant", cx, y + T - 1)) return;
      (f.sprites ?? []).forEach((s, i) => drawSprite(g, sprites, s, x, y - i * (T - 6)));
      break;
    }
  }
}

/** One pixel per tile overview, used by the minimap. */
export function renderMinimap(world: World): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = world.w;
  cv.height = world.h;
  const g = cv.getContext("2d")!;
  const img = g.createImageData(world.w, world.h);
  const col: Record<number, [number, number, number]> = {
    [Tile.Grass]: [36, 52, 40],
    [Tile.Path]: [70, 70, 60],
    [Tile.Wood]: [58, 58, 70],
    [Tile.Lobby]: [62, 62, 74],
    [Tile.Expo]: [40, 48, 78],
    [Tile.Wall]: [150, 156, 176],
    [Tile.Carpet]: [80, 84, 120],
    [Tile.RoomFloor]: [72, 78, 96],
    [Tile.Stage]: [90, 64, 52],
    [Tile.Library]: [90, 70, 56],
  };
  for (let i = 0; i < world.w * world.h; i++) {
    const c = col[world.tiles[i]] ?? [0, 0, 0];
    img.data.set([c[0], c[1], c[2], 255], i * 4);
  }
  g.putImageData(img, 0, 0);
  return cv;
}
