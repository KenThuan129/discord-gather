import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { toSessions, statusOf, liveRooms, groupByDay, parseScheduleCsv } = require("../.test-build/lib/event/schedule.js");

const day = new Date(2026, 11, 12, 8, 0);
const items = [
  { date: "2026-12-12", time: "09:00", end: "09:30", title: "Khai mạc", channelId: "stage" },
  { date: "2026-12-12", time: "10:00", title: "Workshop A", channelId: "room1" },
  { date: "2026-12-12", time: "10:30", title: "Workshop B", channelId: "room1" },
  { date: "2026-12-13", time: "09:00", title: "Ngày 2" },
];

test("sessions resolve times and default ends", () => {
  const s = toSessions(items, day);
  assert.equal(s.length, 4);
  const a = s.find((x) => x.title === "Workshop A");
  // open-ended: runs until the next session in the same room
  assert.equal(a.finish - a.start, 30 * 60_000);
  const d2 = s.find((x) => x.title === "Ngày 2");
  assert.equal(d2.finish - d2.start, 60 * 60_000);
});

test("live / soon / past and live rooms", () => {
  const s = toSessions(items, day);
  const at = (h, m) => new Date(2026, 11, 12, h, m).getTime();
  const open = s[0];
  assert.equal(statusOf(open, at(8, 50)), "soon");
  assert.equal(statusOf(open, at(9, 10)), "live");
  assert.equal(statusOf(open, at(9, 30)), "past");
  assert.equal(statusOf(open, at(7, 0)), "upcoming");
  const live = liveRooms(s, at(10, 40));
  assert.deepEqual([...live.keys()], ["room1"]);
  assert.equal(live.get("room1").title, "Workshop B");
});

test("group by day keeps order", () => {
  const g = groupByDay(toSessions(items, day));
  assert.deepEqual(g.map(([d, l]) => [d, l.length]), [["2026-12-12", 3], ["2026-12-13", 1]]);
});

test("CSV import maps rooms by name or id and reports bad lines", () => {
  const chans = [{ id: "c1", name: "townhall" }, { id: "c2", name: "workshop" }];
  const csv = "ngày,bắt đầu,kết thúc,tiêu đề,phòng\n2026-12-12,09:00,09:30,Khai mạc,townhall\n2026-12-12\t10:00\t\tGodot\tc2\tWorkshop\tMinh\nxx,yy\n,11:00,,Không phòng,nowhere";
  const r = parseScheduleCsv(csv, chans);
  assert.equal(r.items.length, 3);
  assert.equal(r.items[0].channelId, "c1");
  assert.equal(r.items[1].channelId, "c2");
  assert.equal(r.items[1].tag, "Workshop");
  assert.equal(r.items[2].channelId, null);
  assert.equal(r.errors.length, 2);
});
