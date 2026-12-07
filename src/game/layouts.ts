import { Tile } from "./tiles";
import type { Furniture, Tools, Zone } from "./world";

/**
 * Office room layouts.
 *
 * A layout furnishes one room. It works inside a box (the room minus its walls) and places furniture through
 * `Placer`, which skips anything that would leave the box or overlap something already placed. That keeps every
 * layout safe at any room size, so ADMIN can give any channel any layout.
 *
 * Up to 10 layouts are allowed (LAYOUT_LIMIT). To add one: write a `furnish` function, add it to LAYOUTS.
 * Furniture sprites come from public/assets/office and are drawn 1.5x (desk 3x1 tiles, sofa 2x1, round table 2x2).
 */

export const LAYOUT_LIMIT = 10;

export type LayoutId = "pods" | "workshop" | "lead" | "reception" | "library" | "meeting" | "auditorium" | "lounge" | "cafe";

export interface LayoutDef {
  id: LayoutId;
  name: string; // shown in the admin channel settings
  description: string;
  floor: Tile;
  /** only fits the double-width stage room */
  wide?: boolean;
  furnish: (p: Placer, z: Zone) => void;
}

/** Bounds-checked, overlap-checked placement inside a room. Coordinates are relative to the box. */
export class Placer {
  private used = new Set<number>();
  constructor(
    private t: Tools,
    private z: Zone,
    readonly x: number,
    readonly y: number,
    readonly w: number,
    readonly h: number,
  ) {}

  private free(ix: number, iy: number, iw: number, ih: number) {
    if (ix < 0 || iy < 0 || ix + iw > this.w || iy + ih > this.h) return false;
    for (let j = iy; j < iy + ih; j++) for (let i = ix; i < ix + iw; i++) if (this.used.has(j * 1000 + i)) return false;
    return true;
  }

  private take(ix: number, iy: number, iw: number, ih: number) {
    for (let j = iy; j < iy + ih; j++) for (let i = ix; i < ix + iw; i++) this.used.add(j * 1000 + i);
  }

  /** Place furniture; returns false (and places nothing) if it does not fit. */
  put(f: Omit<Furniture, "x" | "y"> & { x: number; y: number }) {
    if (!this.free(f.x, f.y, f.w, f.h)) return false;
    this.take(f.x, f.y, f.w, f.h);
    this.t.put({ ...f, x: this.x + f.x, y: this.y + f.y });
    return true;
  }

  img(name: string, ix: number, iy: number, iw = 1, ih = 1, solid = true, lift?: number) {
    return this.put({ kind: "img", x: ix, y: iy, w: iw, h: ih, solid, sprites: [name], lift });
  }

  seat(ix: number, iy: number, facing: "up" | "down" = "up") {
    if (!this.put({ kind: "chair", x: ix, y: iy, w: 1, h: 1, solid: false, facing })) return false;
    this.z.seats.push({ x: this.x + ix, y: this.y + iy });
    return true;
  }

  /** An armchair or sofa you can sit on. */
  sitOn(name: string, ix: number, iy: number, iw = 1) {
    if (!this.img(name, ix, iy, iw, 1, false)) return false;
    for (let i = 0; i < iw; i++) this.z.seats.push({ x: this.x + ix + i, y: this.y + iy });
    return true;
  }

  sofa(ix: number, iy: number) {
    return this.sitOn("big_sofa", ix, iy, 2);
  }

  plant(ix: number, iy: number, big = true) {
    return this.img(big ? "big_plant" : "small_plant", ix, iy);
  }

  desk(ix: number, iy: number) {
    if (!this.free(ix, iy, 3, 2)) return false;
    this.put({ kind: "desk", x: ix, y: iy, w: 3, h: 1, solid: true });
    this.seat(ix + 1, iy + 1);
    return true;
  }

  /** A long table with chairs every other tile on both sides (and at the ends if there is room). */
  table(ix: number, iy: number, iw: number, ih: number, maxSeats = Infinity, ends = true) {
    if (!this.put({ kind: "table", x: ix, y: iy, w: iw, h: ih, solid: true })) return 0;
    const spots: [number, number, "up" | "down"][] = [];
    for (let i = 1; i < iw; i += 2) spots.push([ix + i, iy - 1, "down"], [ix + i, iy + ih, "up"]);
    if (ends) spots.push([ix - 1, iy + ih - 1, "up"], [ix + iw, iy + ih - 1, "up"]);
    for (let i = 0; i < iw; i += 2) spots.push([ix + i, iy - 1, "down"], [ix + i, iy + ih, "up"]);
    let n = 0;
    for (const [sx, sy, f] of spots) if (n < maxSeats && this.seat(sx, sy, f)) n++;
    return n;
  }

  roundTable(ix: number, iy: number, maxSeats = 4, item = "mug") {
    if (!this.put({ kind: "tableSmall", x: ix, y: iy, w: 2, h: 2, solid: true, item })) return 0;
    const spots: [number, number][] = [
      [ix - 1, iy + 1],
      [ix + 2, iy + 1],
      [ix, iy - 1],
      [ix + 1, iy + 2],
      [ix + 1, iy - 1],
      [ix, iy + 2],
    ];
    let n = 0;
    for (const [sx, sy] of spots) if (n < maxSeats && this.seat(sx, sy, sy < iy ? "down" : "up")) n++;
    return n;
  }

  board(ix: number, iy: number, iw: number) {
    return this.put({ kind: "board", x: ix, y: iy, w: iw, h: 1, solid: true });
  }

  /** Mark tiles as used without placing anything (keeps walkways clear). */
  reserve(ix: number, iy: number, iw: number, ih: number) {
    this.take(ix, iy, iw, ih);
  }
}

// ---------------------------------------------------------------------------------------------
// Layouts

/** Rows of desk pairs with an aisle in the middle (Gather-style team area). */
const pods: LayoutDef = {
  id: "pods",
  name: "Cụm bàn làm việc",
  description: "Các cụm bàn đôi có máy tính, lối đi ở giữa",
  floor: Tile.Carpet,
  furnish(p) {
    const n = Math.floor((p.w - 2) / 3);
    const xs: number[] = [];
    const aisle = p.w - 2 >= n * 3 + 1 ? 1 : 0;
    for (let i = 0; i < n; i++) xs.push(1 + i * 3 + (i >= n / 2 ? aisle : 0));
    for (let row = 3; row + 1 < p.h - 1; row += 4) for (const dx of xs) p.desk(dx, row);
    p.plant(0, 1);
    p.plant(p.w - 1, 1);
    p.img("big_office_printer", Math.floor(p.w / 2), p.h - 1);
    p.img("water_dispenser", 0, p.h - 1);
    p.img("bin", p.w - 1, p.h - 1);
  },
};

/** One big shared table, whiteboard, bookshelf and a sofa corner. */
const workshop: LayoutDef = {
  id: "workshop",
  name: "Workshop",
  description: "Bàn dài làm chung, bảng trắng, kệ sách, góc sofa",
  floor: Tile.Carpet,
  furnish(p) {
    p.board(1, 2, 6);
    const tw = Math.min(7, p.w - 6);
    p.table(2, 5, tw, 2);
    for (let i = 0; i < 3; i++) p.img(i === 1 ? "bookshelf" : "tall_bookshelf", p.w - 3 + i, 3);
    p.sofa(1, p.h - 2);
    p.img("small_table", 3, p.h - 2);
    p.sofa(4, p.h - 2);
    p.img("wide_filing_cabinet", p.w - 3, p.h - 1);
    p.plant(p.w - 1, p.h - 1);
    p.plant(0, 1, false);
  },
};

/** A manager desk in the corner, rows of desks, files and a sofa. */
const lead: LayoutDef = {
  id: "lead",
  name: "Góc trưởng nhóm",
  description: "Bàn trưởng nhóm, dãy bàn nhân viên, tủ hồ sơ",
  floor: Tile.Carpet,
  furnish(p) {
    p.img("tall_bookshelf", 0, 1);
    p.sitOn("boss_chair", 2, 2);
    p.img("boss_desk", 1, 3, 3, 1);
    p.img("big_filing_cabinet", 4, 1);
    p.img("printer_furniture", p.w - 2, 1, 2, 1);
    for (let dx = 6; dx + 3 <= p.w; dx += 3) p.desk(dx, 3);
    for (let dx = 1; dx + 3 <= p.w; dx += 3) p.desk(dx, 7);
    p.sofa(1, p.h - 1);
    p.img("bin", 4, p.h - 1);
    p.plant(p.w - 1, p.h - 1);
  },
};

/** Notice board, front desk and waiting sofas (announcement channels). */
const reception: LayoutDef = {
  id: "reception",
  name: "Quầy lễ tân",
  description: "Bảng tin, bàn tiếp tân, dãy sofa chờ",
  floor: Tile.Carpet,
  furnish(p) {
    const mid = Math.floor(p.w / 2);
    p.board(Math.max(1, mid - 4), 2, Math.min(8, p.w - 2));
    p.sitOn("boss_chair", mid - 1, 4);
    p.img("boss_desk", mid - 2, 5, 3, 1);
    p.img("printer", mid + 1, 5);
    for (let sx = 1; sx + 2 <= p.w - 1; sx += 3) p.sofa(sx, p.h - 3);
    p.plant(0, 1);
    p.plant(p.w - 1, 1);
    p.img("water_dispenser", 1, 4);
    p.img("small_table", p.w - 2, 5);
    p.plant(0, p.h - 1, false);
    p.plant(p.w - 1, p.h - 1, false);
  },
};

/** A wall of shelves, reading tables and armchairs (forum channels). */
const library: LayoutDef = {
  id: "library",
  name: "Thư viện",
  description: "Kệ sách sát tường, bàn đọc, ghế bành",
  floor: Tile.Library,
  furnish(p) {
    for (let i = 0; i < p.w; i++) if (i < 4 || i > p.w - 5) p.img(i % 4 === 2 ? "bookshelf" : "tall_bookshelf", i, 2);
    const half = Math.floor(p.w / 2);
    p.table(1, 5, Math.min(5, half - 2), 1, Infinity, false);
    p.table(half + 1, 5, Math.min(5, p.w - half - 2), 1, Infinity, false);
    p.sitOn("boss_chair", 2, p.h - 2);
    p.img("small_table", 3, p.h - 2);
    p.sitOn("boss_chair", 4, p.h - 2);
    p.sofa(p.w - 5, p.h - 2);
    p.plant(p.w - 1, p.h - 1);
    p.plant(0, p.h - 1, false);
  },
};

/**
 * Meeting room. The furniture follows the room's seat count (the voice channel's user limit):
 * 2 = a 1-1 room with armchairs, up to 6 = a huddle round table, more = a long conference table.
 */
const meeting: LayoutDef = {
  id: "meeting",
  name: "Phòng họp",
  description: "Tự chọn theo số người: phòng 1-1, bàn tròn nhóm nhỏ, hoặc bàn họp dài",
  floor: Tile.RoomFloor,
  furnish(p, z) {
    const limit = z.channel?.userLimit ?? 0;
    const cx = Math.floor(p.w / 2) - 1;
    if (limit > 0 && limit <= 2) {
      p.put({ kind: "tableSmall", x: cx, y: 3, w: 2, h: 2, solid: true });
      p.sitOn("boss_chair", cx - 1, 4);
      p.sitOn("boss_chair", cx + 2, 4);
      for (let i = 1; i < 4; i++) p.img("tall_bookshelf", i, 0);
      p.sofa(1, p.h - 2);
      p.sofa(p.w - 3, p.h - 2);
    } else if (limit > 2 && limit <= 6) {
      p.roundTable(cx, 3, limit);
      p.board(1, 0, 3);
      p.img("water_dispenser", p.w - 1, 3);
      p.sofa(1, p.h - 2);
    } else {
      p.table(2, 3, p.w - 4, 2, limit > 0 ? limit : Infinity);
      p.img("printer_furniture", 1, 0);
    }
    p.plant(0, 0);
    p.plant(p.w - 1, 0);
    p.img("filing_cabinet_tall", 0, p.h - 1);
    p.img("de_extinguisher", p.w - 1, p.h - 1);
  },
};

/** Stage with podium and rows of seats (stage channels, double-width room). */
const auditorium: LayoutDef = {
  id: "auditorium",
  name: "Hội trường",
  description: "Sân khấu, bục nói, nhiều hàng ghế khán giả",
  floor: Tile.RoomFloor,
  wide: true,
  furnish(p, z) {
    const mid = Math.floor(p.w / 2) - 1;
    p.put({ kind: "podium", x: mid, y: 1, w: 2, h: 1, solid: true });
    // speakers stand on the stage
    for (const sx of [3, 7, p.w - 8, p.w - 4]) z.seats.push({ x: p.x + sx, y: p.y + 1 });
    p.reserve(mid - 1, 3, 4, p.h - 3); // centre aisle
    for (let sy = 5; sy < p.h - 1; sy += 2) for (let sx = 1; sx < p.w - 1; sx++) if (sx % 4 !== 0) p.seat(sx, sy);
    p.plant(0, 0);
    p.plant(p.w - 1, 0);
    p.img("big_office_printer", 0, p.h - 1);
    p.img("water_dispenser", p.w - 1, p.h - 1);
  },
};

/** Sofas around a rug, arcade machines, bookshelf, beanbags. */
const lounge: LayoutDef = {
  id: "lounge",
  name: "Lounge",
  description: "Sofa quanh thảm, máy arcade, ghế lười",
  floor: Tile.Carpet,
  furnish(p, z) {
    const cx = Math.floor(p.w / 2);
    p.put({ kind: "rug", x: cx - 4, y: 4, w: 8, h: 4, solid: false });
    p.reserve(cx - 4, 5, 8, 2);
    p.sofa(cx - 3, 3);
    p.sofa(cx + 1, 3);
    p.sofa(cx - 3, 8);
    p.sofa(cx + 1, 8);
    p.put({ kind: "tableSmall", x: cx - 1, y: 5, w: 2, h: 2, solid: true, item: "cream" });
    for (const [bx, by, c] of [
      [1, 4, "#3b82f6"],
      [1, 7, "#a855f7"],
      [p.w - 2, 4, "#3b82f6"],
      [p.w - 2, 7, "#ec4899"],
    ] as [number, number, string][])
      if (p.put({ kind: "beanbag", x: bx, y: by, w: 1, h: 1, solid: false, color: c })) z.seats.push({ x: p.x + bx, y: p.y + by });
    p.put({ kind: "arcade", x: p.w - 2, y: 1, w: 1, h: 1, solid: true });
    p.put({ kind: "arcade", x: p.w - 3, y: 1, w: 1, h: 1, solid: true });
    for (let i = 1; i < 4; i++) p.img("tall_bookshelf", i, 1);
    p.plant(0, 1);
    p.plant(0, p.h - 1);
    p.plant(p.w - 1, p.h - 1);
  },
};

/** Coffee counter, vending machines, round dining tables. */
const cafe: LayoutDef = {
  id: "cafe",
  name: "Pantry / quán cà phê",
  description: "Quầy cà phê, máy bán nước, bàn tròn",
  floor: Tile.Lobby,
  furnish(p) {
    p.put({ kind: "counter", x: 1, y: 1, w: 7, h: 1, solid: true });
    ["coffee_machine", "de_mug", "printer", "de_paper_pile", "de_mug", "small_plant", "coffee_machine"].forEach((s, i) =>
      p.img(s, 1 + i, 1, 1, 1, true, 9),
    );
    p.img("vending_machine", 9, 1, 2, 1);
    p.put({ kind: "water", x: 11, y: 1, w: 1, h: 1, solid: true });
    p.img("vending_machine", 12, 1, 2, 1);
    for (const [tx, ty] of [
      [2, 5],
      [8, 5],
      [5, 8],
    ])
      p.roundTable(tx, ty, 2);
    p.img("bin", p.w - 1, p.h - 1);
    p.plant(0, p.h - 1);
  },
};

export const LAYOUTS: Record<LayoutId, LayoutDef> = { pods, workshop, lead, reception, library, meeting, auditorium, lounge, cafe };
if (Object.keys(LAYOUTS).length > LAYOUT_LIMIT) throw new Error(`At most ${LAYOUT_LIMIT} layouts`);

export const LAYOUT_LIST = Object.values(LAYOUTS).map(({ id, name, description, wide }) => ({ id, name, description, wide: !!wide }));

const TEXT_ROTATION: LayoutId[] = ["pods", "workshop", "lead"];

/** Default layout for a room when ADMIN has not chosen one. */
export function defaultLayout(z: Zone, textIndex: number): LayoutId {
  switch (z.kind) {
    case "announcement":
      return "reception";
    case "forum":
      return "library";
    case "voice":
      return "meeting";
    case "stage":
      return "auditorium";
    case "pantry":
      return "cafe";
    case "lounge":
      return "lounge";
    default:
      return TEXT_ROTATION[textIndex % TEXT_ROTATION.length];
  }
}

/** Furnish one office room with the given layout (falls back to the default if it does not suit the room). */
export function furnishOffice(z: Zone, t: Tools, id: LayoutId) {
  let def = LAYOUTS[id] ?? LAYOUTS.pods;
  if (!!def.wide !== z.w > 20) def = z.w > 20 ? LAYOUTS.auditorium : LAYOUTS.pods;
  const { x, y, w, h } = z;
  t.fill(x, y, w, h, def.floor);
  if (z.kind === "stage") t.fill(x + 1, y + 1, w - 2, 3, Tile.Stage);
  if (z.closed) {
    t.rect(x, y, w, h, Tile.Wall);
    const dw = z.kind === "stage" ? 3 : 2;
    t.fill(x + Math.floor((w - dw) / 2), y + h - 1, dw, 1, def.floor);
  }
  const inset = z.closed ? 1 : 0;
  const p = new Placer(t, z, x + inset, y + inset, w - 2 * inset, h - 2 * inset);
  if (z.closed) p.reserve(Math.floor((w - 2) / 2) - 1, h - 3, 2, 1); // keep the doorway clear
  def.furnish(p, z);
  return def.id;
}
