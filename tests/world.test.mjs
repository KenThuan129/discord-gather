import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { LAYOUT_IDS } from "../realtime/layouts.mjs";
const require = createRequire(import.meta.url);
const { buildWorld } = require("../.test-build/game/world.js");
const { LAYOUTS, LAYOUT_LIMIT } = require("../.test-build/game/layouts.js");
const { getMockSnapshot } = require("../.test-build/lib/discord/mock.js");

/** A server the size this phase targets: 520 channels in 40 categories. */
function bigSnapshot() {
  const s = getMockSnapshot();
  let id = 0;
  const categories = [];
  for (let c = 0; c < 40; c++) {
    const channels = [];
    for (let i = 0; i < 13; i++) {
      const kind = i % 6 === 5 ? "voice" : i % 9 === 8 ? "forum" : i === 0 && c % 5 === 0 ? "stage" : "text";
      channels.push({ id: "ch" + id++, name: "kenh-" + id, kind, position: i, memberIds: [], userLimit: kind === "voice" ? 6 : undefined });
    }
    categories.push({ id: "cat" + c, name: "CAT " + c, position: c, channels });
  }
  return { ...s, categories };
}

test("server and client agree on layout ids, within the limit", () => {
  assert.deepEqual([...LAYOUT_IDS].sort(), Object.keys(LAYOUTS).sort());
  assert.ok(LAYOUT_IDS.length <= LAYOUT_LIMIT);
  const src = readFileSync(new URL("../src/game/layouts.ts", import.meta.url), "utf8");
  const union = /export type LayoutId =([^;]+);/.exec(src)[1].match(/"(\w+)"/g).map((x) => x.slice(1, -1));
  assert.deepEqual(union.sort(), [...LAYOUT_IDS].sort());
});

for (const theme of ["office", "convention"]) {
  test(`${theme}: mock server builds, every channel gets a room`, () => {
    const snap = getMockSnapshot();
    const w = buildWorld(snap, theme);
    const ids = snap.categories.flatMap((c) => c.channels.map((ch) => ch.id));
    for (const id of ids) assert.ok(w.zones.some((z) => z.channel?.id === id), `room for ${id}`);
  });

  test(`${theme}: 520 channels build fast, stay roughly square, no overlapping rooms`, () => {
    const snap = bigSnapshot();
    const t0 = performance.now();
    const w = buildWorld(snap, theme);
    const ms = performance.now() - t0;
    assert.ok(ms < 1000, `built in ${ms.toFixed(0)}ms`);
    assert.equal(w.zones.filter((z) => z.channel).length, 520);
    const ratio = w.w / w.h;
    assert.ok(ratio > 0.5 && ratio < 2, `aspect ${ratio.toFixed(2)}`);
    const owner = new Int32Array(w.w * w.h).fill(-1);
    for (const z of w.zones)
      for (let y = z.y; y < z.y + z.h; y++)
        for (let x = z.x; x < z.x + z.w; x++) {
          assert.ok(x >= 0 && y >= 0 && x < w.w && y < w.h, "inside map");
          assert.equal(owner[y * w.w + x], -1, `zones ${owner[y * w.w + x]} and ${z.index} overlap`);
          owner[y * w.w + x] = z.index;
        }
  });
}

test("admin layout override is applied, unknown ids fall back", () => {
  const snap = getMockSnapshot();
  const text = snap.categories.flatMap((c) => c.channels).find((c) => c.kind === "text");
  const w = buildWorld(snap, "office", { [text.id]: "library" });
  assert.equal(w.zones.find((z) => z.channel?.id === text.id).layout, "library");
  const w2 = buildWorld(snap, "office", { [text.id]: "nope" });
  assert.notEqual(w2.zones.find((z) => z.channel?.id === text.id).layout, "nope");
});
