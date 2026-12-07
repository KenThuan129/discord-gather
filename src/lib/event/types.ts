import type { ThemeId } from "../../game/world";

/** Most items one event config may hold (this phase plans 50-60). */
export const MAX_SCHEDULE = 120;

/** One session on the agenda. Only `time` and `title` are required (older configs have just those). */
export interface ScheduleItem {
  /** Day, YYYY-MM-DD. Missing = every day / today. */
  date?: string;
  /** Start, HH:MM (local time). */
  time: string;
  /** End, HH:MM. Missing = when the next session in the same room starts, or +60 min. */
  end?: string;
  title: string;
  channelId?: string | null;
  host?: string;
  /** Short label used as a filter chip, e.g. "Talk", "Workshop", "Game jam". */
  tag?: string;
  description?: string;
}

/** Event settings an ADMIN edits on /admin. Stored in data/event.json. */
export interface EventConfig {
  /** Which version "/" shows. /office and /convention always work directly. */
  mode: ThemeId;
  name: string;
  tagline: string;
  dates: string;
  /** Agenda shown in the "Sự kiện" tab. channelId links an item to a room on the map. */
  schedule: ScheduleItem[];
  /** Award categories. Booths = text channels; nominees are channel ids (empty = all booths). */
  awards: { id: string; title: string; nominees: string[] }[];
  votingOpen: boolean;
}

export const DEFAULT_EVENT: EventConfig = {
  mode: "office",
  name: "Stargazer Game Fest 2026",
  tagline: "Trưng bày, chơi thử và tôn vinh game indie Việt",
  dates: "12–14/12/2026",
  schedule: [
    { time: "09:00", title: "Mở cổng, check-in", channelId: "c-welcome" },
    { time: "09:30", title: "Khai mạc", channelId: "v-townhall" },
    { time: "10:00", title: "Chơi thử các booth", channelId: null },
    { time: "14:00", title: "Playtest có hướng dẫn", channelId: "v-pair" },
    { time: "16:00", title: "Góp ý cho nhà phát triển", channelId: "c-ideas" },
    { time: "19:30", title: "Lễ trao giải", channelId: "v-townhall" },
  ],
  awards: [
    { id: "goty", title: "Game của năm", nominees: [] },
    { id: "art", title: "Hình ảnh đẹp nhất", nominees: [] },
    { id: "fun", title: "Vui nhất khi chơi thử", nominees: [] },
  ],
  votingOpen: true,
};

export function validateEvent(data: unknown): string | null {
  if (!data || typeof data !== "object") return "Dữ liệu không hợp lệ";
  const e = data as Partial<EventConfig>;
  if (e.mode !== "office" && e.mode !== "convention") return "mode phải là office hoặc convention";
  if (typeof e.name !== "string" || !e.name.trim()) return "Thiếu tên sự kiện";
  if (!Array.isArray(e.schedule) || !Array.isArray(e.awards)) return "schedule/awards phải là mảng";
  if (e.schedule.length > MAX_SCHEDULE) return `Tối đa ${MAX_SCHEDULE} mục lịch trình`;
  for (const [i, it] of e.schedule.entries()) {
    if (!it || typeof it.title !== "string" || typeof it.time !== "string") return `Mục lịch #${i + 1} thiếu tiêu đề hoặc giờ`;
    if (!/^\d{1,2}:\d{2}$/.test(it.time)) return `Mục lịch #${i + 1}: giờ phải dạng HH:MM`;
    if (it.end && !/^\d{1,2}:\d{2}$/.test(it.end)) return `Mục lịch #${i + 1}: giờ kết thúc phải dạng HH:MM`;
    if (it.date && !/^\d{4}-\d{2}-\d{2}$/.test(it.date)) return `Mục lịch #${i + 1}: ngày phải dạng YYYY-MM-DD`;
  }
  return null;
}
