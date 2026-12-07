import { Tile, type Tools, type Zone } from "./world";

/**
 * Game convention furnishing. Same Discord -> zone mapping as the office,
 * different props:
 *
 *   text channel         -> game booth (backdrop + demo kiosks, seats = playtest spots)
 *   announcement channel -> info desk with the schedule board
 *   forum channel        -> feedback wall (sticky notes) with tables
 *   voice channel        -> closed playtest lab (rows of PCs)
 *   stage channel        -> awards stage with red carpet and trophies
 *   filler areas         -> food court / merch shop
 */
export function furnishConvention(z: Zone, t: Tools) {
  const { x, y, w, h } = z;
  const seat = (sx: number, sy: number, facing: "up" | "down" = "up") => {
    t.put({ kind: "chair", x: sx, y: sy, w: 1, h: 1, solid: false, facing });
    z.seats.push({ x: sx, y: sy });
  };
  const stand = (sx: number, sy: number) => z.seats.push({ x: sx, y: sy });

  switch (z.kind) {
    case "text": {
      t.fill(x, y, w, h, Tile.Carpet);
      // backdrop wall of the booth with a big game screen
      t.put({ kind: "booth", x: x + 1, y: y + 1, w: w - 2, h: 2, solid: true, color: z.color });
      // demo kiosks: players stand in front of each one
      for (const kx of [1, 5, 9]) {
        t.put({ kind: "kiosk", x: x + kx, y: y + 4, w: 2, h: 1, solid: true, color: z.color });
        stand(x + kx, y + 5);
        stand(x + kx + 1, y + 5);
      }
      t.put({ kind: "arcade", x: x + 1, y: y + 7, w: 1, h: 1, solid: true });
      t.put({ kind: "arcade", x: x + w - 2, y: y + 7, w: 1, h: 1, solid: true });
      t.sprite(x + 5, y + 7, ["chest"]);
      t.sprite(x + 6, y + 7, ["coin"], false);
      for (const sx of [x + 3, x + 8]) stand(sx, y + 7);
      break;
    }
    case "announcement": {
      t.fill(x, y, w, h, Tile.Lobby);
      t.put({ kind: "board", x: x + 2, y: y + 1, w: 8, h: 2, solid: true });
      t.put({ kind: "counter", x: x + 3, y: y + 4, w: 6, h: 1, solid: true });
      t.sprite(x + 4, y + 4, ["sign"]);
      t.sprite(x + 7, y + 4, ["mug"]);
      for (let sx = x + 3; sx < x + 9; sx += 2) stand(sx, y + 6);
      t.put({ kind: "banner", x: x, y: y + 1, w: 1, h: 1, solid: true, color: z.color });
      t.put({ kind: "banner", x: x + w - 1, y: y + 1, w: 1, h: 1, solid: true, color: z.color });
      break;
    }
    case "forum": {
      t.fill(x, y, w, h, Tile.Carpet);
      t.put({ kind: "board", x: x + 1, y: y + 1, w: w - 2, h: 2, solid: true });
      for (const tx of [2, 7]) {
        t.put({ kind: "tableSmall", x: x + tx, y: y + 5, w: 2, h: 1, solid: true, item: "candle_top" });
        seat(x + tx - 1, y + 5);
        seat(x + tx + 2, y + 5);
      }
      stand(x + 4, y + 3);
      stand(x + 7, y + 3);
      break;
    }
    case "voice": {
      t.fill(x, y, w, h, Tile.RoomFloor);
      t.rect(x, y, w, h, Tile.Wall);
      t.fill(x + 5, y + h - 1, 2, 1, Tile.RoomFloor);
      const limit = z.channel?.userLimit ?? 0;
      const spots: [number, number][] = [];
      for (const dy of [2, 5]) {
        for (const dx of [1, 4, 7]) {
          t.put({ kind: "pc", x: x + dx, y: y + dy, w: 3, h: 1, solid: true });
          spots.push([x + dx + 1, y + dy + 1]);
        }
      }
      const n = limit > 0 ? Math.min(limit, spots.length) : spots.length;
      for (const [sx, sy] of spots.slice(0, n)) seat(sx, sy);
      t.sprite(x + w - 2, y + 1, ["tree_pot", "plant"]);
      break;
    }
    case "stage": {
      t.fill(x, y, w, h, Tile.RoomFloor);
      t.fill(x + 1, y + 1, w - 2, 3, Tile.Stage);
      t.rect(x, y, w, h, Tile.Wall);
      const mid = x + Math.floor(w / 2) - 1;
      t.fill(mid, y + h - 1, 3, 1, Tile.RoomFloor);
      t.put({ kind: "rug", x: mid, y: y + 4, w: 3, h: h - 5, solid: false, color: "#c1121f" });
      t.put({ kind: "podium", x: mid, y: y + 2, w: 2, h: 1, solid: true });
      for (const tx of [x + 3, x + 6, x + w - 7, x + w - 4]) t.put({ kind: "trophy", x: tx, y: y + 1, w: 1, h: 1, solid: true });
      for (const sx of [x + 5, x + 9, x + w - 10, x + w - 6]) z.seats.push({ x: sx, y: y + 2 });
      for (const sy of [5, 7]) for (let sx = x + 2; sx < x + w - 2; sx++) if (sx < mid - 1 || sx > mid + 3) seat(sx, y + sy);
      t.put({ kind: "banner", x: x + 1, y: y + 1, w: 1, h: 1, solid: true, color: "#ffb703" });
      t.put({ kind: "banner", x: x + w - 2, y: y + 1, w: 1, h: 1, solid: true, color: "#ffb703" });
      break;
    }
    case "pantry": {
      // food court
      t.fill(x, y, w, h, Tile.Lobby);
      t.put({ kind: "counter", x: x + 1, y: y + 1, w: 10, h: 1, solid: true });
      ["pizza", "burger", "sushi", "donut", "cream", "mug", "bottle_top", "pizza", "burger", "donut"].forEach((f, i) =>
        t.sprite(x + 1 + i, y + 1, [f], true),
      );
      for (const [tx, ty] of [
        [2, 4],
        [7, 4],
        [2, 7],
        [7, 7],
      ]) {
        t.put({ kind: "tableSmall", x: x + tx, y: y + ty, w: 2, h: 1, solid: true, item: ["pizza", "mug", "burger", "sushi"][(tx + ty) % 4] });
        seat(x + tx - 1, y + ty);
        seat(x + tx + 2, y + ty);
      }
      break;
    }
    case "lounge": {
      // merch shop
      t.fill(x, y, w, h, Tile.Carpet);
      t.put({ kind: "counter", x: x + 1, y: y + 1, w: 4, h: 1, solid: true });
      t.put({ kind: "counter", x: x + 7, y: y + 1, w: 4, h: 1, solid: true });
      ["chest", "gem", "heart", "coin"].forEach((s, i) => t.sprite(x + 1 + i, y + 1, [s], true));
      ["crate", "pumpkin", "chest", "gem"].forEach((s, i) => t.sprite(x + 7 + i, y + 1, [s], true));
      t.put({ kind: "counter", x: x + 4, y: y + 5, w: 4, h: 1, solid: true });
      t.sprite(x + 5, y + 5, ["coin"]);
      t.sprite(x + 6, y + 5, ["heart"]);
      for (const sx of [x + 2, x + 9]) stand(sx, y + 4);
      stand(x + 5, y + 7);
      stand(x + 6, y + 7);
      t.put({ kind: "arcade", x: x + 1, y: y + 7, w: 1, h: 1, solid: true });
      t.put({ kind: "arcade", x: x + w - 2, y: y + 7, w: 1, h: 1, solid: true });
      break;
    }
  }
}
