import type { ScheduleItem } from "./types";

/** Pure helpers for the agenda: times, live status, grouping, CSV import. Used by the client, the admin page and tests. */

export type SessionStatus = "live" | "soon" | "upcoming" | "past";

export interface Session extends ScheduleItem {
  /** Stable key (index in the config). */
  key: string;
  start: number; // epoch ms
  finish: number;
  day: string; // YYYY-MM-DD
}

const SOON_MS = 15 * 60_000;
const DEFAULT_LEN_MS = 60 * 60_000;

const pad = (n: number) => String(n).padStart(2, "0");
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function at(day: string, hhmm: string) {
  const [y, m, d] = day.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  return new Date(y, m - 1, d, hh, mm).getTime();
}

/** Resolve every item to absolute times (local time zone). Items without a date are placed on `today`. */
export function toSessions(items: ScheduleItem[], today = new Date()): Session[] {
  const base = dayKey(today);
  const list = items
    .map((it, i) => {
      const day = it.date || base;
      const start = at(day, it.time || "00:00");
      return { ...it, key: String(i), day, start, finish: it.end ? at(day, it.end) : NaN };
    })
    .sort((a, b) => a.start - b.start);
  // open-ended sessions run until the next one in the same room (or the next one at all), max 60 min
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (!Number.isNaN(s.finish) && s.finish > s.start) continue;
    const next = list.slice(i + 1).find((n) => n.start > s.start && (!s.channelId || n.channelId === s.channelId));
    s.finish = Math.min(s.start + DEFAULT_LEN_MS, next?.start ?? Infinity);
  }
  return list;
}

export function statusOf(s: Session, now: number): SessionStatus {
  if (now >= s.finish) return "past";
  if (now >= s.start) return "live";
  if (s.start - now <= SOON_MS) return "soon";
  return "upcoming";
}

/** Rooms with a session running now: channelId → session (shown on the map). */
export function liveRooms(sessions: Session[], now: number) {
  const out = new Map<string, Session>();
  for (const s of sessions) if (s.channelId && statusOf(s, now) === "live") out.set(s.channelId, s);
  return out;
}

export function groupByDay(sessions: Session[]) {
  const days = new Map<string, Session[]>();
  for (const s of sessions) {
    let list = days.get(s.day);
    if (!list) days.set(s.day, (list = []));
    list.push(s);
  }
  return [...days.entries()];
}

export function dayLabel(day: string, today = new Date()) {
  const t = dayKey(today);
  const tomorrow = dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1));
  if (day === t) return "Hôm nay";
  if (day === tomorrow) return "Ngày mai";
  const [y, m, d] = day.split("-").map(Number);
  const wd = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"][new Date(y, m - 1, d).getDay()];
  return `${wd}, ${d}/${m}`;
}

export function relTime(ms: number) {
  const min = Math.round(ms / 60_000);
  if (min < 1) return "sắp bắt đầu";
  if (min < 60) return `${min} phút nữa`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} giờ ${min % 60 ? `${min % 60} phút ` : ""}nữa`;
  return `${Math.round(h / 24)} ngày nữa`;
}

/**
 * Bulk import for admins: one session per line,
 *   date, time, end, title, room, tag, host
 * (comma or tab separated; room = channel id or name; empty cells allowed). A header line is skipped.
 */
export function parseScheduleCsv(text: string, channels: { id: string; name: string }[]): { items: ScheduleItem[]; errors: string[] } {
  const items: ScheduleItem[] = [];
  const errors: string[] = [];
  const byName = new Map(channels.map((c) => [c.name.toLowerCase(), c.id]));
  const ids = new Set(channels.map((c) => c.id));
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const cells = (line.includes("\t") ? line.split("\t") : line.split(",")).map((c) => c.trim());
    if (i === 0 && /title|tiêu đề|tên/i.test(line)) return;
    const [date, time, end, title, room, tag, host] = cells;
    if (!title || !/^\d{1,2}:\d{2}$/.test(time ?? "")) return errors.push(`Dòng ${i + 1}: cần ít nhất giờ (HH:MM) và tiêu đề`);
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return errors.push(`Dòng ${i + 1}: ngày phải dạng YYYY-MM-DD`);
    const r = (room ?? "").replace(/^#/, "");
    const channelId = !r ? null : ids.has(r) ? r : byName.get(r.toLowerCase()) ?? null;
    if (r && !channelId) errors.push(`Dòng ${i + 1}: không tìm thấy phòng "${room}", để trống phòng`);
    items.push({
      date: date || undefined,
      time,
      end: end && /^\d{1,2}:\d{2}$/.test(end) ? end : undefined,
      title,
      channelId,
      tag: tag || undefined,
      host: host || undefined,
    });
  });
  return { items, errors };
}
