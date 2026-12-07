import { basePermissions, channelPermissions, PERM, type RawOverwrite, type RawRole } from "./permissions";
import {
  UNCATEGORIZED_ID,
  type ChannelKind,
  type DiscordCategory,
  type DiscordChannel,
  type DiscordMember,
  type DiscordSnapshot,
  type PresenceStatus,
} from "./types";

/**
 * Reads a Discord server with a bot token and turns it into a DiscordSnapshot.
 *
 * - REST: guild, roles, channels, members (members need the "Server Members Intent").
 * - Gateway (one short connection): voice states and presences, which REST cannot list.
 *   Presences need the "Presence Intent"; without it everyone shows as online-unknown.
 */

const API = "https://discord.com/api/v10";
const GATEWAY = "wss://gateway.discord.gg/?v=10&encoding=json";

interface RawChannel {
  id: string;
  type: number;
  name: string;
  position: number;
  parent_id?: string | null;
  topic?: string | null;
  user_limit?: number;
  nsfw?: boolean;
  permission_overwrites?: RawOverwrite[];
}

interface RawUser {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
  bot?: boolean;
}

interface RawMember {
  user: RawUser;
  nick?: string | null;
  avatar?: string | null;
  roles: string[];
}

interface RawVoiceState {
  user_id: string;
  channel_id: string | null;
  self_mute?: boolean;
  self_deaf?: boolean;
  mute?: boolean;
  deaf?: boolean;
  self_stream?: boolean;
}

interface RawPresence {
  user: { id: string };
  status: PresenceStatus;
  activities?: { type: number; name: string; state?: string | null; details?: string | null }[];
}

interface GatewayGuild {
  voice_states: RawVoiceState[];
  presences: RawPresence[];
  members: RawMember[];
}

const CHANNEL_KIND: Record<number, ChannelKind | undefined> = {
  0: "text",
  2: "voice",
  5: "announcement",
  13: "stage",
  15: "forum",
  16: "forum", // media channel, rendered like a forum
};

async function rest<T>(token: string, path: string): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(API + path, {
      headers: { Authorization: `Bot ${token}`, "User-Agent": "DiscordBot (discord-gather, 0.1)" },
      cache: "no-store",
    });
    if (res.status === 429) {
      const body = (await res.json().catch(() => ({}))) as { retry_after?: number };
      await new Promise((r) => setTimeout(r, Math.ceil((body.retry_after ?? 1) * 1000)));
      continue;
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      const err = new Error(`Discord ${path} -> ${res.status} ${text.slice(0, 200)}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return (await res.json()) as T;
  }
  throw new Error(`Discord ${path} -> rate limited`);
}

async function listMembers(token: string, guildId: string): Promise<RawMember[]> {
  const out: RawMember[] = [];
  let after = "0";
  // Up to 10k members; beyond that the map gets unreadable anyway.
  for (let page = 0; page < 10; page++) {
    const batch = await rest<RawMember[]>(token, `/guilds/${guildId}/members?limit=1000&after=${after}`);
    out.push(...batch);
    if (batch.length < 1000) break;
    after = batch[batch.length - 1].user.id;
  }
  return out;
}

const INTENT = { GUILDS: 1 << 0, GUILD_MEMBERS: 1 << 1, GUILD_VOICE_STATES: 1 << 7, GUILD_PRESENCES: 1 << 8 };

/** Opens one gateway session, waits for GUILD_CREATE of our guild, then closes. */
function gatewaySnapshot(token: string, guildId: string, intents: number, timeoutMs = 12000): Promise<GatewayGuild> {
  return new Promise((resolve, reject) => {
    if (typeof WebSocket === "undefined") {
      reject(new Error("WebSocket không có sẵn trong runtime này (cần Node 22+)"));
      return;
    }
    const ws = new WebSocket(GATEWAY);
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let seq: number | null = null;
    const done = (fn: () => void) => {
      clearTimeout(timer);
      if (heartbeat) clearInterval(heartbeat);
      try {
        ws.close(1000);
      } catch {}
      fn();
    };
    const timer = setTimeout(() => done(() => reject(new Error("Gateway timeout"))), timeoutMs);

    ws.addEventListener("message", (ev: MessageEvent) => {
      const msg = JSON.parse(String(ev.data)) as { op: number; t?: string; s?: number | null; d: any };
      if (msg.s != null) seq = msg.s;
      if (msg.op === 10) {
        heartbeat = setInterval(() => ws.send(JSON.stringify({ op: 1, d: seq })), msg.d.heartbeat_interval);
        ws.send(
          JSON.stringify({
            op: 2,
            d: { token, intents, properties: { os: "linux", browser: "discord-gather", device: "discord-gather" } },
          }),
        );
      } else if (msg.op === 0 && msg.t === "GUILD_CREATE" && msg.d?.id === guildId) {
        const d = msg.d as GatewayGuild;
        done(() => resolve({ voice_states: d.voice_states ?? [], presences: d.presences ?? [], members: d.members ?? [] }));
      } else if (msg.op === 9) {
        done(() => reject(new Error("Gateway invalid session")));
      }
    });
    ws.addEventListener("close", (ev: CloseEvent) => {
      const reason = ev.code === 4014 ? "disallowed-intents" : ev.code === 4004 ? "bad-token" : `close ${ev.code}`;
      done(() => reject(new Error(reason)));
    });
    ws.addEventListener("error", () => done(() => reject(new Error("Gateway error"))));
  });
}

function avatarUrl(guildId: string, m: RawMember) {
  if (m.avatar) return `https://cdn.discordapp.com/guilds/${guildId}/users/${m.user.id}/avatars/${m.avatar}.png?size=64`;
  if (m.user.avatar) return `https://cdn.discordapp.com/avatars/${m.user.id}/${m.user.avatar}.png?size=64`;
  return null;
}

function activityText(p?: RawPresence) {
  const a = p?.activities?.[0];
  if (!a) return null;
  if (a.type === 4) return a.state ?? null; // custom status
  const verb = ["Đang chơi", "Đang stream", "Đang nghe", "Đang xem", "", "Đang thi đấu"][a.type] ?? "";
  return `${verb} ${a.name}`.trim();
}

export async function fetchDiscordSnapshot(token: string, guildId: string): Promise<DiscordSnapshot> {
  const warnings: string[] = [];

  const [guild, channels] = await Promise.all([
    rest<{ id: string; name: string; icon: string | null; owner_id: string; roles: RawRole[]; approximate_member_count?: number; approximate_presence_count?: number }>(
      token,
      `/guilds/${guildId}?with_counts=true`,
    ),
    rest<RawChannel[]>(token, `/guilds/${guildId}/channels`),
  ]);

  // Gateway: try with privileged intents first, then fall back to non-privileged.
  let gw: GatewayGuild = { voice_states: [], presences: [], members: [] };
  let hasPresence = true;
  try {
    gw = await gatewaySnapshot(token, guildId, INTENT.GUILDS | INTENT.GUILD_MEMBERS | INTENT.GUILD_VOICE_STATES | INTENT.GUILD_PRESENCES);
  } catch (e) {
    hasPresence = false;
    if ((e as Error).message === "disallowed-intents") {
      warnings.push("Bot chưa bật Presence/Server Members Intent: trạng thái online sẽ không chính xác.");
      try {
        gw = await gatewaySnapshot(token, guildId, INTENT.GUILDS | INTENT.GUILD_VOICE_STATES);
      } catch (e2) {
        warnings.push(`Không đọc được voice state: ${(e2 as Error).message}`);
      }
    } else {
      warnings.push(`Không đọc được voice state: ${(e as Error).message}`);
    }
  }

  let rawMembers: RawMember[];
  try {
    rawMembers = await listMembers(token, guildId);
  } catch (e) {
    warnings.push("Không liệt kê được thành viên (cần bật Server Members Intent). Chỉ hiện người đang online/voice.");
    rawMembers = gw.members;
  }

  const roles = new Map(guild.roles.map((r) => [r.id, r]));
  const sortedRoles = [...guild.roles].sort((a, b) => b.position - a.position);
  const presence = new Map(gw.presences.map((p) => [p.user.id, p]));
  const voice = new Map(gw.voice_states.filter((v) => v.channel_id).map((v) => [v.user_id, v]));

  const members: DiscordMember[] = rawMembers.map((m) => {
    const p = presence.get(m.user.id);
    const v = voice.get(m.user.id);
    const myRoles = sortedRoles.filter((r) => m.roles.includes(r.id));
    const colored = myRoles.find((r) => r.color !== 0);
    const hoisted = myRoles.find((r) => r.hoist);
    const status: PresenceStatus = p?.status ?? (hasPresence ? "offline" : v ? "online" : "offline");
    return {
      id: m.user.id,
      username: m.user.username,
      displayName: m.nick || m.user.global_name || m.user.username,
      avatarUrl: avatarUrl(guildId, m),
      bot: !!m.user.bot,
      status: v && status === "offline" ? "online" : status,
      roleColor: colored ? `#${colored.color.toString(16).padStart(6, "0")}` : null,
      topRole: hoisted?.name ?? null,
      activity: activityText(p),
      voiceChannelId: v?.channel_id ?? null,
      selfMute: !!(v?.self_mute || v?.mute),
      selfDeaf: !!(v?.self_deaf || v?.deaf),
      streaming: !!v?.self_stream,
      homeChannelId: null,
    };
  });

  const memberRoles = new Map(rawMembers.map((m) => [m.user.id, m.roles]));
  const basePerms = new Map(
    rawMembers.map((m) => [m.user.id, basePermissions(guildId, guild.owner_id, m.user.id, m.roles, roles)]),
  );

  const canView = (ch: RawChannel, memberId: string) => {
    const r = memberRoles.get(memberId) ?? [];
    const perms = channelPermissions(basePerms.get(memberId) ?? 0n, guildId, memberId, r, ch.permission_overwrites);
    return (perms & PERM.VIEW_CHANNEL) !== 0n;
  };

  const toChannel = (ch: RawChannel): DiscordChannel | null => {
    const kind = CHANNEL_KIND[ch.type];
    if (!kind) return null;
    const memberIds =
      kind === "voice" || kind === "stage"
        ? members.filter((m) => m.voiceChannelId === ch.id).map((m) => m.id)
        : members.filter((m) => canView(ch, m.id)).map((m) => m.id);
    return {
      id: ch.id,
      name: ch.name,
      kind,
      position: ch.position,
      topic: ch.topic ?? null,
      userLimit: ch.user_limit ?? 0,
      nsfw: !!ch.nsfw,
      memberIds,
    };
  };

  const cats = channels.filter((c) => c.type === 4).sort((a, b) => a.position - b.position);
  // Discord sorts text-like channels before voice-like ones inside a category.
  const orderKey = (c: DiscordChannel) => (c.kind === "voice" || c.kind === "stage" ? 1 : 0) * 1e6 + c.position;
  const childrenOf = (parent: string | null) =>
    channels
      .filter((c) => (c.parent_id ?? null) === parent && c.type !== 4)
      .map(toChannel)
      .filter((c): c is DiscordChannel => !!c)
      .sort((a, b) => orderKey(a) - orderKey(b));

  const categories: DiscordCategory[] = [];
  const top = childrenOf(null);
  if (top.length) categories.push({ id: UNCATEGORIZED_ID, name: "", position: -1, channels: top });
  for (const c of cats) {
    const ch = childrenOf(c.id);
    if (ch.length) categories.push({ id: c.id, name: c.name.toUpperCase(), position: c.position, channels: ch });
  }

  // Each member not in voice "sits" in the first text channel of the server they can see.
  const firstText = categories.flatMap((c) => c.channels).filter((c) => c.kind === "text" || c.kind === "announcement");
  for (const m of members) {
    if (!m.voiceChannelId) m.homeChannelId = firstText.find((c) => c.memberIds.includes(m.id))?.id ?? null;
  }

  return {
    version: 1,
    source: "live",
    fetchedAt: new Date().toISOString(),
    guild: {
      id: guild.id,
      name: guild.name,
      iconUrl: guild.icon ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=128` : null,
      memberCount: guild.approximate_member_count ?? members.length,
      onlineCount: guild.approximate_presence_count,
    },
    categories,
    members,
    warnings,
  };
}
