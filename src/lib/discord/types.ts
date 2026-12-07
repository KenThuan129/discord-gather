/**
 * JSON snapshot of a Discord server, already normalised for the virtual office.
 * The same shape is returned by /api/discord (live or mock) and accepted by
 * the "Nhập JSON" import dialog, so any tool can produce it.
 */

export type ChannelKind = "text" | "voice" | "stage" | "announcement" | "forum";

export type PresenceStatus = "online" | "idle" | "dnd" | "offline";

export interface DiscordMember {
  id: string;
  username: string;
  displayName: string;
  avatarUrl?: string | null;
  status: PresenceStatus;
  bot?: boolean;
  /** Highest coloured role, e.g. "#e67e22". */
  roleColor?: string | null;
  /** Name of the highest (hoisted) role, used to group the member list like Discord. */
  topRole?: string | null;
  /** Custom status / activity text ("Đang chơi ...", "Listening to ..."). */
  activity?: string | null;
  /** Voice channel the member is connected to right now. */
  voiceChannelId?: string | null;
  selfMute?: boolean;
  selfDeaf?: boolean;
  streaming?: boolean;
  /**
   * Text channel where the avatar should sit when not in voice.
   * Optional: when missing, the first text channel the member can see is used.
   */
  homeChannelId?: string | null;
}

export interface DiscordChannel {
  id: string;
  name: string;
  kind: ChannelKind;
  position: number;
  topic?: string | null;
  /** Voice/stage only. 0 or missing = unlimited. */
  userLimit?: number;
  nsfw?: boolean;
  /**
   * Text-like channels: members that can view the channel.
   * Voice/stage: members currently connected.
   */
  memberIds: string[];
}

export interface DiscordCategory {
  /** "uncategorized" for channels without a parent (shown at the top, like Discord). */
  id: string;
  name: string;
  position: number;
  channels: DiscordChannel[];
}

export interface DiscordSnapshot {
  version: 1;
  source: "live" | "mock" | "import";
  fetchedAt: string;
  guild: {
    id: string;
    name: string;
    iconUrl?: string | null;
    memberCount?: number;
    onlineCount?: number;
  };
  categories: DiscordCategory[];
  members: DiscordMember[];
  warnings?: string[];
}

export const UNCATEGORIZED_ID = "uncategorized";

/** Minimal runtime validation for imported JSON. Returns an error message or null. */
export function validateSnapshot(data: unknown): string | null {
  if (!data || typeof data !== "object") return "JSON không phải object";
  const s = data as Partial<DiscordSnapshot>;
  if (!s.guild || typeof s.guild.name !== "string") return "Thiếu guild.name";
  if (!Array.isArray(s.categories)) return "Thiếu mảng categories";
  if (!Array.isArray(s.members)) return "Thiếu mảng members";
  for (const c of s.categories) {
    if (!c || typeof c.id !== "string" || !Array.isArray(c.channels)) return "Category không hợp lệ";
    for (const ch of c.channels) {
      if (!ch || typeof ch.id !== "string" || typeof ch.name !== "string") return "Channel không hợp lệ";
      if (!["text", "voice", "stage", "announcement", "forum"].includes(ch.kind)) {
        return `Channel ${ch.name}: kind "${String(ch.kind)}" không hỗ trợ`;
      }
      if (!Array.isArray(ch.memberIds)) return `Channel ${ch.name}: thiếu memberIds`;
    }
  }
  for (const m of s.members) {
    if (!m || typeof m.id !== "string" || typeof m.displayName !== "string") return "Member không hợp lệ";
  }
  return null;
}

export function discordChannelUrl(guildId: string, channelId: string) {
  return `https://discord.com/channels/${guildId}/${channelId}`;
}
