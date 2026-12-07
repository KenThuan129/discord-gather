import type { DiscordCategory, DiscordMember, DiscordSnapshot } from "./types";

/**
 * Fallback data so the office runs without a bot token.
 * Shape is identical to what /api/discord returns from a real server.
 */

const M = (
  id: string,
  displayName: string,
  status: DiscordMember["status"],
  topRole: string,
  roleColor: string,
  extra: Partial<DiscordMember> = {},
): DiscordMember => ({
  id,
  username: displayName.toLowerCase().replace(/\s+/g, "").normalize("NFD").replace(/[̀-ͯ]/g, ""),
  displayName,
  status,
  topRole,
  roleColor,
  avatarUrl: null,
  ...extra,
});

const ROLE = {
  lead: ["Lead", "#f1c40f"],
  dev: ["Developer", "#3498db"],
  design: ["Designer", "#e91e63"],
  qa: ["QA", "#2ecc71"],
  pm: ["Product", "#9b59b6"],
  guest: ["Khách", "#95a5a6"],
  bot: ["Bot", "#5865f2"],
} as const;

const members: DiscordMember[] = [
  M("u01", "Khang Thuận", "online", ...ROLE.lead, { homeChannelId: "c-general", activity: "Đang thiết kế văn phòng ảo" }),
  M("u02", "Minh Anh", "online", ...ROLE.pm, { voiceChannelId: "v-standup", activity: "Daily standup" }),
  M("u03", "Bảo Trân", "online", ...ROLE.design, { voiceChannelId: "v-standup", selfMute: true }),
  M("u04", "Quốc Huy", "online", ...ROLE.dev, { voiceChannelId: "v-standup" }),
  M("u05", "Gia Hân", "idle", ...ROLE.design, { homeChannelId: "c-design" }),
  M("u06", "Tuấn Kiệt", "dnd", ...ROLE.dev, { homeChannelId: "c-backend", activity: "Đang tập trung code" }),
  M("u07", "Thảo Vy", "online", ...ROLE.qa, { homeChannelId: "c-qa" }),
  M("u08", "Đức Long", "online", ...ROLE.dev, { voiceChannelId: "v-pair", streaming: true, activity: "Chia sẻ màn hình" }),
  M("u09", "Ngọc Mai", "online", ...ROLE.dev, { voiceChannelId: "v-pair" }),
  M("u10", "Hoàng Nam", "online", ...ROLE.dev, { homeChannelId: "c-frontend" }),
  M("u11", "Phương Linh", "online", ...ROLE.design, { homeChannelId: "c-design" }),
  M("u12", "Văn Tài", "idle", ...ROLE.dev, { homeChannelId: "c-backend" }),
  M("u13", "Hải Yến", "online", ...ROLE.pm, { voiceChannelId: "v-cafe", activity: "Cafe sáng" }),
  M("u14", "Thanh Tùng", "online", ...ROLE.qa, { voiceChannelId: "v-cafe", selfDeaf: true }),
  M("u15", "Kim Ngân", "online", ...ROLE.guest, { homeChannelId: "c-welcome" }),
  M("u16", "Trung Hiếu", "offline", ...ROLE.dev),
  M("u17", "Mỹ Duyên", "offline", ...ROLE.design),
  M("u18", "Anh Khoa", "online", ...ROLE.dev, { homeChannelId: "c-frontend" }),
  M("u19", "Lan Chi", "online", ...ROLE.qa, { voiceChannelId: "v-game", activity: "Đang chơi Stardew Valley" }),
  M("u20", "Minh Quân", "online", ...ROLE.dev, { voiceChannelId: "v-game" }),
  M("u21", "Tú Uyên", "idle", ...ROLE.guest, { homeChannelId: "c-offtopic" }),
  M("u22", "Đình Phúc", "offline", ...ROLE.guest),
  M("b01", "Stargazer Bot", "online", ...ROLE.bot, { bot: true, homeChannelId: "c-announce" }),
];

const everyone = members.map((m) => m.id);
const staff = members.filter((m) => m.topRole !== "Khách").map((m) => m.id);
const mods = members.filter((m) => m.topRole === "Lead" || m.topRole === "Product").map((m) => m.id);
const inVoice = (id: string) => members.filter((m) => m.voiceChannelId === id).map((m) => m.id);

const categories: DiscordCategory[] = [
  {
    id: "uncategorized",
    name: "",
    position: -1,
    channels: [
      { id: "c-welcome", name: "chào-mừng", kind: "text", position: 0, topic: "Giới thiệu bản thân khi mới vào nhé!", memberIds: everyone },
    ],
  },
  {
    id: "cat-info",
    name: "THÔNG TIN",
    position: 0,
    channels: [
      { id: "c-announce", name: "thông-báo", kind: "announcement", position: 0, topic: "Tin tức chính thức của studio", memberIds: everyone },
      { id: "c-rules", name: "nội-quy", kind: "text", position: 1, topic: "Đọc trước khi chat", memberIds: everyone },
    ],
  },
  {
    id: "cat-general",
    name: "CHUNG",
    position: 1,
    channels: [
      { id: "c-general", name: "chung", kind: "text", position: 0, topic: "Nói chuyện mọi thứ", memberIds: everyone },
      { id: "c-offtopic", name: "tán-gẫu", kind: "text", position: 1, topic: "Meme, ăn trưa, đi chơi", memberIds: everyone },
      { id: "c-ideas", name: "ý-tưởng", kind: "forum", position: 2, topic: "Mỗi ý tưởng là một bài viết", memberIds: everyone },
      { id: "c-hiring", name: "tuyển-dụng", kind: "text", position: 3, topic: "Đăng tin tuyển / tìm team (cần role Verified Dev)", memberIds: everyone },
    ],
  },
  {
    id: "cat-project",
    name: "DỰ ÁN",
    position: 2,
    channels: [
      { id: "c-frontend", name: "frontend", kind: "text", position: 0, topic: "Next.js, UI, pixel art", memberIds: staff },
      { id: "c-backend", name: "backend", kind: "text", position: 1, topic: "API, database, Discord bot", memberIds: staff },
      { id: "c-design", name: "thiết-kế", kind: "text", position: 2, topic: "Figma, asset, review UI", memberIds: staff },
      { id: "c-qa", name: "kiểm-thử", kind: "text", position: 3, topic: "Bug report và test plan", memberIds: staff },
    ],
  },
  {
    id: "cat-voice",
    name: "PHÒNG HỌP",
    position: 3,
    channels: [
      { id: "v-standup", name: "Daily Standup", kind: "voice", position: 0, userLimit: 8, memberIds: inVoice("v-standup") },
      { id: "v-pair", name: "Pair Programming", kind: "voice", position: 1, userLimit: 4, memberIds: inVoice("v-pair") },
      { id: "v-1on1", name: "1-1", kind: "voice", position: 2, userLimit: 2, memberIds: inVoice("v-1on1") },
      { id: "v-townhall", name: "Town Hall", kind: "stage", position: 3, memberIds: inVoice("v-townhall") },
    ],
  },
  {
    id: "cat-chill",
    name: "THƯ GIÃN",
    position: 4,
    channels: [
      { id: "v-cafe", name: "Cà phê sáng", kind: "voice", position: 0, userLimit: 6, memberIds: inVoice("v-cafe") },
      { id: "v-game", name: "Game tối", kind: "voice", position: 1, userLimit: 0, memberIds: inVoice("v-game") },
      { id: "c-music", name: "âm-nhạc", kind: "text", position: 2, topic: "Chia sẻ playlist", memberIds: everyone },
    ],
  },
  {
    // hidden from USER tier: only Helper / MOD / ADMIN see this wing
    id: "cat-staff",
    name: "STAFF",
    position: 5,
    channels: [
      { id: "c-mod-chat", name: "mod-chat", kind: "text", position: 0, topic: "Bàn việc nội bộ của đội MOD", memberIds: mods },
      { id: "c-mod-log", name: "mod-log", kind: "text", position: 1, topic: "Nhật ký kiểm duyệt", memberIds: mods },
      { id: "v-staff", name: "Phòng họp Staff", kind: "voice", position: 2, userLimit: 6, memberIds: [] },
    ],
  },
];

export function getMockSnapshot(): DiscordSnapshot {
  return {
    version: 1,
    source: "mock",
    fetchedAt: new Date().toISOString(),
    guild: {
      id: "000000000000000000",
      name: "Stargazer Studio",
      iconUrl: null,
      memberCount: members.length,
      onlineCount: members.filter((m) => m.status !== "offline").length,
    },
    categories,
    members,
    warnings: ["Đang dùng dữ liệu mẫu. Đặt DISCORD_BOT_TOKEN và DISCORD_GUILD_ID trong .env.local để đọc server thật."],
  };
}
