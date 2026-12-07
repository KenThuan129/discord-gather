"use client";

import { asset } from "@/lib/site";
import { useMemo, useState, type ReactNode } from "react";
import type { ThemeId } from "@/game/world";
import { discordChannelUrl, type DiscordMember, type DiscordSnapshot } from "@/lib/discord/types";
import { Avatar, ChannelIcon, MicOff, Headphones, memberVoiceIcons, STATUS_LABEL } from "./ui";
import type { RealtimeApi } from "./useRealtime";

interface Props {
  snapshot: DiscordSnapshot;
  currentChannelId: string | null;
  player: { name: string };
  loading: boolean;
  onGoChannel: (id: string) => void;
  onGoMember: (id: string) => void;
  onRefresh: () => void;
  onImport: () => void;
  theme?: ThemeId;
  eventTab?: ReactNode;
  rt?: RealtimeApi;
}

export default function Sidebar({ snapshot, currentChannelId, player, loading, onGoChannel, onGoMember, onRefresh, onImport, theme = "office", eventTab, rt }: Props) {
  const [tab, setTab] = useState<"channels" | "members" | "event">(eventTab ? "event" : "channels");
  const conv = theme === "convention";
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState("");

  const byId = useMemo(() => new Map(snapshot.members.map((m) => [m.id, m])), [snapshot]);
  const q = query.trim().toLowerCase();

  const memberGroups = useMemo(() => {
    const filtered = snapshot.members.filter(
      (m) => !q || m.displayName.toLowerCase().includes(q) || m.username.toLowerCase().includes(q),
    );
    const groups = new Map<string, DiscordMember[]>();
    for (const m of filtered) {
      const key = m.status === "offline" ? "Ngoại tuyến" : m.topRole || "Trực tuyến";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(m);
    }
    const entries = [...groups.entries()];
    entries.sort((a, b) => (a[0] === "Ngoại tuyến" ? 1 : b[0] === "Ngoại tuyến" ? -1 : 0));
    return entries;
  }, [snapshot, q]);

  const sourceLabel = { live: "LIVE", mock: "MẪU", import: "JSON" }[snapshot.source];
  const online = snapshot.members.filter((m) => m.status !== "offline").length;

  return (
    <aside className="sidebar">
      <header className="guild-header">
        <div className="guild-title">
          {snapshot.guild.iconUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={snapshot.guild.iconUrl} alt="" className="guild-icon" />
          ) : (
            <span className="guild-icon guild-icon-fallback">{snapshot.guild.name.charAt(0)}</span>
          )}
          <span className="guild-name">{snapshot.guild.name}</span>
          <span className={`source-badge source-${snapshot.source}`}>{sourceLabel}</span>
        </div>
        <div className="guild-actions">
          <button onClick={onRefresh} disabled={loading} title="Đồng bộ lại từ Discord">
            {loading ? "Đang tải…" : "↻ Đồng bộ"}
          </button>
          <button onClick={onImport} title="Nhập/xuất JSON">
            {"{ } JSON"}
          </button>
        </div>
      </header>

      <div className="sync-card">
        <div className="sync-row">
          <strong>{conv ? "🎮 Game Convention" : "Tầng 1"}</strong>
          <span className="muted">
            {online} online · {snapshot.members.length} thành viên
          </span>
        </div>
        <div className="muted small">
          {conv
            ? "Mỗi category là một hall, mỗi kênh text là một booth game, kênh voice là phòng chơi thử, stage là sân khấu trao giải."
            : "Mỗi category là một khu, mỗi kênh là một phòng. Bấm vào kênh để đi tới."}
        </div>
      </div>

      <div className="search">
        <input
          placeholder={tab === "channels" ? "Tìm kênh" : "Tìm người"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <kbd>Ctrl K</kbd>
      </div>

      <nav className="tabs">
        {eventTab && (
          <button className={tab === "event" ? "active" : ""} onClick={() => setTab("event")}>
            Sự kiện
          </button>
        )}
        <button className={tab === "channels" ? "active" : ""} onClick={() => setTab("channels")}>
          {conv ? "Khu vực" : "Kênh"}
        </button>
        <button className={tab === "members" ? "active" : ""} onClick={() => setTab("members")}>
          {conv ? "Người tham dự" : "Thành viên"} ({online})
        </button>
      </nav>

      <div className="sidebar-scroll">
        {tab === "event" && eventTab}
        {tab === "channels" &&
          snapshot.categories
            .slice()
            .sort((a, b) => a.position - b.position)
            .map((cat) => {
              const channels = cat.channels.filter((c) => !q || c.name.toLowerCase().includes(q));
              if (!channels.length) return null;
              const isCollapsed = collapsed[cat.id];
              return (
                <section key={cat.id} className="category">
                  {cat.name && (
                    <button className="category-name" onClick={() => setCollapsed((s) => ({ ...s, [cat.id]: !s[cat.id] }))}>
                      <span className={`chev ${isCollapsed ? "closed" : ""}`}>⌄</span>
                      {cat.name}
                    </button>
                  )}
                  {channels.map((ch) => {
                    const active = ch.id === currentChannelId;
                    const unread = !!rt?.unread[ch.id] && !active;
                    const realVoice = (rt?.voiceMembers[ch.id] ?? []).map((id) =>
                      id === rt?.meId
                        ? { id, name: player.name, char: rt?.user.char ?? "06", me: true, mute: rt?.voice?.mute, deaf: rt?.voice?.deaf, speaking: rt?.voice?.speaking.has("me") }
                        : (() => {
                            const p = rt?.peers.get(id);
                            return { id, name: p?.user.name ?? "…", char: p?.user.char ?? "06", me: false, mute: p?.voice?.mute, deaf: p?.voice?.deaf, speaking: rt?.voice?.speaking.has(id) };
                          })(),
                    );
                    if (isCollapsed && !active) return null;
                    const isVoice = ch.kind === "voice" || ch.kind === "stage";
                    const voiceMembers = isVoice ? ch.memberIds.map((id) => byId.get(id)).filter(Boolean) : [];
                    return (
                      <div key={ch.id}>
                        <div
                          className={`channel ${active ? "active" : ""} ${unread ? "unread" : ""}`}
                          onClick={() => onGoChannel(ch.id)}
                          role="button"
                          title={ch.topic ?? undefined}
                        >
                          <span className="channel-icon">
                            <ChannelIcon kind={ch.kind} />
                          </span>
                          <span className="channel-name">{ch.name}</span>
                          {rt?.rules(ch.id).staffOnly && <span className="ch-flag" title="Chỉ STAFF thấy">🛡</span>}
                          {rt?.rules(ch.id).readOnly && <span className="ch-flag" title="Chỉ đọc">📢</span>}
                          {rt?.rules(ch.id).locked && <span className="ch-flag" title="Đang khoá">🔒</span>}
                          {!!rt?.rules(ch.id).slowmode && <span className="ch-flag" title="Chế độ chậm">🐢</span>}
                          {isVoice && ch.userLimit ? (
                            <span className="limit">
                              {ch.memberIds.length + realVoice.length}/{ch.userLimit}
                            </span>
                          ) : null}
                          {snapshot.source === "live" && (
                            <a
                              className="open-discord"
                              href={discordChannelUrl(snapshot.guild.id, ch.id)}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              title="Mở trong Discord"
                            >
                              ↗
                            </a>
                          )}
                        </div>
                        {isVoice && (voiceMembers.length > 0 || realVoice.length > 0) && (
                          <ul className="voice-members">
                            {voiceMembers.map((m) => (
                              <li key={m!.id} onClick={() => onGoMember(m!.id)}>
                                <Avatar id={m!.id} name={m!.displayName} url={m!.avatarUrl} size={22} />
                                <span className="vm-name">{m!.displayName}</span>
                                {memberVoiceIcons(m!)}
                              </li>
                            ))}
                            {realVoice.map((v) => (
                              <li key={v.id} className={`${v.me ? "me" : "real"} ${v.speaking ? "speaking" : ""}`} onClick={() => !v.me && onGoMember(v.id)}>
                                <span className="char-mini">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={asset(`/assets/characters/char_${v.char}.png`)} alt="" width={18} height={18} />
                                </span>
                                <span className="vm-name">{v.name}</span>
                                {v.deaf ? (
                                  <span className="muted-icon">
                                    <Headphones />
                                  </span>
                                ) : v.mute ? (
                                  <span className="muted-icon">
                                    <MicOff />
                                  </span>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </section>
              );
            })}

        {tab === "members" && rt && <RealMembers rt={rt} onGoMember={onGoMember} />}
        {tab === "members" &&
          memberGroups.map(([group, list]) => (
            <section key={group} className="member-group">
              <h4>
                {group} — {list.length}
              </h4>
              {list.map((m) => (
                <div
                  key={m.id}
                  className={`member ${m.status === "offline" ? "offline" : ""}`}
                  onClick={() => m.status !== "offline" && onGoMember(m.id)}
                  role="button"
                  title={m.status === "offline" ? "Ngoại tuyến" : "Đi tới chỗ người này"}
                >
                  <Avatar id={m.id} name={m.displayName} url={m.avatarUrl} status={m.status} size={32} />
                  <div className="member-text">
                    <span className="member-name" style={{ color: m.roleColor ?? undefined }}>
                      {m.displayName}
                      {m.bot && <span className="bot-tag">BOT</span>}
                    </span>
                    <span className="member-activity">{m.activity ?? STATUS_LABEL[m.status]}</span>
                  </div>
                  {m.voiceChannelId && <span className="in-voice">🔊</span>}
                </div>
              ))}
            </section>
          ))}
      </div>
    </aside>
  );
}

const TIER_ORDER = ["ADMIN", "MOD", "USER"] as const;
const TIER_TITLE = { ADMIN: "👑 ADMIN", MOD: "🛡 MOD", USER: "Đang trực tuyến" } as const;

/** People actually connected right now, grouped by tier like Discord's role-hoisted member list. */
function RealMembers({ rt, onGoMember }: { rt: RealtimeApi; onGoMember: (id: string) => void }) {
  const people = [
    { id: "me", user: rt.user, me: true },
    ...[...rt.peers.values()].map((p) => ({ id: p.id, user: p.user, me: false })),
  ];
  return (
    <>
      {TIER_ORDER.map((tier) => {
        const list = people.filter((p) => (p.user.tier ?? "USER") === tier);
        if (!list.length) return null;
        return (
          <section key={tier} className="member-group real">
            <h4>
              {TIER_TITLE[tier]} — {list.length}
            </h4>
            {list.map((p) => (
              <div key={p.id} className="member" role="button" onClick={() => !p.me && onGoMember(p.id)} title={p.user.topRole}>
                <span className="char-mini big">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={asset(`/assets/characters/char_${p.user.char}.png`)} alt="" width={24} height={24} />
                </span>
                <div className="member-text">
                  <span className="member-name" style={{ color: p.user.color ?? undefined }}>
                    {p.user.name}
                    {p.me && <span className="bot-tag me">BẠN</span>}
                  </span>
                  <span className="member-activity">{p.user.topRole ?? "Member"}</span>
                </div>
              </div>
            ))}
          </section>
        );
      })}
    </>
  );
}
