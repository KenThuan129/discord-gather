"use client";

import { asset, STATIC_DEMO } from "@/lib/site";
import { getMockSnapshot } from "@/lib/discord/mock";
import { DEFAULT_EVENT } from "@/lib/event/types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OfficeEngine } from "@/game/engine";
import { loadSprites, type SpriteMap } from "@/game/render";
import type { LayoutId } from "@/game/layouts";
import { buildWorld, type ThemeId, type Zone } from "@/game/world";
import { liveRooms, toSessions, type Session } from "@/lib/event/schedule";
import type { EventConfig } from "@/lib/event/types";
import EventPanel from "./EventPanel";
import { discordChannelUrl, validateSnapshot, type DiscordSnapshot } from "@/lib/discord/types";
import ServerPanel from "./ServerPanel";
import ChatPanel from "./ChatPanel";
import Sidebar from "./Sidebar";
import { useRealtime } from "./useRealtime";
import { useMediaQuery, useNow } from "./hooks";
import VoiceDock from "./VoiceDock";
import { Avatar, ChannelIcon, memberVoiceIcons, STATUS_LABEL } from "./ui";

const CHARACTERS = ["00", "02", "04", "06", "09"];
const EMOTES = ["👋", "❤️", "😂", "👍", "🎉", "☕"];
const PLAYER_KEY = "discord-gather:player";

type Player = { name: string; char: string };

export default function Office({ theme = "office" }: { theme?: ThemeId }) {
  const conv = theme === "convention";
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<OfficeEngine | null>(null);
  const [sprites, setSprites] = useState<SpriteMap | null>(null);
  const [snapshot, setSnapshot] = useState<DiscordSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [player, setPlayer] = useState<Player | null>(null);
  const [showJoin, setShowJoin] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showSwitcher, setShowSwitcher] = useState(false);
  const [showServer, setShowServer] = useState(false);
  const [zone, setZone] = useState<Zone | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [chatChannelId, setChatChannelId] = useState<string | null>(null);
  const [emoteOpen, setEmoteOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  // phones and small tablets: the sidebar becomes a drawer over the map
  const narrow = useMediaQuery("(max-width: 900px)");
  useEffect(() => setSidebarOpen(!narrow), [narrow]);
  const [dismissedWarn, setDismissedWarn] = useState(false);
  const [event, setEvent] = useState<EventConfig | null>(null);
  const [tally, setTally] = useState<Record<string, Record<string, number>>>({});
  const [voteMsg, setVoteMsg] = useState<string | null>(null);

  // ---- event agenda (both versions) + convention votes ----
  useEffect(() => {
    if (STATIC_DEMO) return setEvent(DEFAULT_EVENT);
    const loadEvent = () => fetch("/api/event").then((r) => r.json()).then(setEvent).catch(() => {});
    loadEvent();
    const id = setInterval(() => !document.hidden && loadEvent(), 5 * 60_000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (!conv || STATIC_DEMO) return;
    const load = () => fetch("/api/event/vote").then((r) => r.json()).then(setTally).catch(() => {});
    load();
    // 1000 people polling: keep it light, and skip background tabs
    const id = setInterval(() => !document.hidden && load(), 15_000);
    return () => clearInterval(id);
  }, [conv]);

  // sessions running now: marked on the map, plus a toast when one starts
  const now = useNow(30_000);
  const sessions = useMemo(() => (event ? toSessions(event.schedule) : []), [event]);
  const live = useMemo(() => liveRooms(sessions, now), [sessions, now]);
  const liveKey = [...live.values()].map((s) => s.key).join(",");
  const [liveToast, setLiveToast] = useState<Session | null>(null);
  const prevLive = useRef<Set<string> | null>(null);
  useEffect(() => {
    engineRef.current?.setLiveRooms(new Map([...live].map(([id, s]) => [id, s.title])));
    const keys = new Set([...live.values()].map((s) => s.key));
    const fresh = prevLive.current ? [...live.values()].find((s) => !prevLive.current!.has(s.key)) : undefined;
    prevLive.current = keys;
    if (fresh) {
      setLiveToast(fresh);
      const t = setTimeout(() => setLiveToast(null), 12_000);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveKey]);

  useEffect(() => {
    const totals: Record<string, number> = {};
    for (const byCh of Object.values(tally)) for (const [ch, n] of Object.entries(byCh)) totals[ch] = (totals[ch] ?? 0) + n;
    engineRef.current?.setVotes(totals);
  }, [tally]);

  const vote = async (awardId: string, channelId: string) => {
    if (STATIC_DEMO) {
      // no server in the demo: count locally so the flow can still be tried
      setTally((t) => ({ ...t, [awardId]: { ...(t[awardId] ?? {}), [channelId]: (t[awardId]?.[channelId] ?? 0) + 1 } }));
      setVoteMsg("Bản demo: phiếu chỉ lưu trên máy bạn");
      setTimeout(() => setVoteMsg(null), 2500);
      return;
    }
    let voter = localStorage.getItem("discord-gather:voter");
    if (!voter) {
      voter = crypto.randomUUID();
      localStorage.setItem("discord-gather:voter", voter);
    }
    const res = await fetch("/api/event/vote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ awardId, channelId, voterId: voter }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setVoteMsg(data.error ?? "Không bình chọn được");
    else {
      setTally(data);
      setVoteMsg("Đã ghi nhận phiếu bầu ❤");
      engineRef.current?.emote("❤️");
    }
    setTimeout(() => setVoteMsg(null), 2500);
  };

  // ---- data ----
  const fetchSnapshot = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const data = STATIC_DEMO
        ? getMockSnapshot()
        : ((await (await fetch(`/api/discord${refresh ? "?refresh=1" : ""}`, { cache: "no-store" })).json()) as DiscordSnapshot);
      const err = validateSnapshot(data);
      if (err) throw new Error(err);
      setSnapshot(data);
      setDismissedWarn(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSnapshot();
    loadSprites().then(setSprites);
    try {
      const saved = localStorage.getItem(PLAYER_KEY);
      if (saved) setPlayer(JSON.parse(saved));
      else setShowJoin(true);
    } catch {
      setShowJoin(true);
    }
  }, [fetchSnapshot]);

  // ---- engine lifecycle ----
  useEffect(() => {
    if (!sprites || !canvasRef.current) return;
    const eng = new OfficeEngine(
      canvasRef.current,
      sprites,
      {
        onZoneChange: setZone,
        onSelectMember: setSelected,
        onPlayerMove: (pos) => rtRef.current?.client?.send({ t: "move", ...pos }),
      },
      miniRef.current,
    );
    engineRef.current = eng;
    eng.start();
    return () => {
      eng.destroy();
      engineRef.current = null;
    };
  }, [sprites]);

  // ---- realtime: presence, chat, voice ----
  const rt = useRealtime({
    enabled: !!player && !STATIC_DEMO,
    name: player?.name ?? "Bạn",
    char: player?.char ?? "06",
    space: theme,
    getPos: () => engineRef.current?.getPlayer() ?? { x: 0, y: 0 },
  });
  const rtRef = useRef(rt);
  rtRef.current = rt;

  // other real people on the map
  const shownPeers = useRef(new Set<string>());
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    const now = new Set<string>();
    for (const p of rt.peers.values()) {
      if (p.space !== theme || p.away) continue;
      now.add(p.id);
      eng.upsertRemote(p.id, { name: p.user.name, char: p.user.char, x: p.x, y: p.y, mute: p.voice?.mute, deaf: p.voice?.deaf, color: p.user.color });
    }
    for (const id of shownPeers.current) if (!now.has(id)) eng.removeRemote(id);
    shownPeers.current = now;
  }, [rt.peers, theme, snapshot]);

  useEffect(() => {
    if (!rt.client) return;
    return rt.client.on((m) => {
      const eng = engineRef.current;
      if (!eng) return;
      if (m.t === "emote") eng.remoteEmote(m.id, m.e);
      else if (m.t === "moves") {
        for (const [n, x, y] of m.m) {
          const p = rtRef.current.peerByN(n);
          if (!p || p.space !== theme) continue;
          if (!eng.moveRemote(p.id, x, y))
            eng.upsertRemote(p.id, { name: p.user.name, char: p.user.char, x, y, mute: p.voice?.mute, deaf: p.voice?.deaf, color: p.user.color });
        }
        for (const n of m.o ?? []) {
          const p = rtRef.current.peerByN(n);
          if (p) eng.removeRemote(p.id);
        }
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rt.client, theme]);

  useEffect(() => {
    if (rt.voice) engineRef.current?.setSpeaking(rt.voice.speaking);
  }, [rt.voice]);

  const doEmote = useCallback((e: string) => {
    engineRef.current?.emote(e);
    rtRef.current?.client?.send({ t: "emote", e });
  }, []);

  // entering a room = joining its Discord channel: voice rooms connect audio, every room opens its chat
  useEffect(() => {
    const ch = zone?.channel;
    const vm = rt.voiceManager;
    if (ch) setChatChannelId(ch.id);
    if (!vm) return;
    if (ch && (ch.kind === "voice" || ch.kind === "stage")) vm.join(ch.id);
    else if (vm.current) vm.leave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zone, rt.voiceManager]);

  // channels the server says this user cannot see (STAFF wing etc.) are left out of the map and lists
  const hiddenKey = rt.self ? rt.self.hiddenChannels.join(",") : null;
  const visible = useMemo(() => {
    if (!snapshot) return null;
    const hidden = hiddenKey !== null ? new Set(hiddenKey.split(",")) : null;
    const guess = (catName: string, chName: string) => /staff|mod/i.test(catName) || /^mod[-_ ]|staff/i.test(chName);
    const categories = snapshot.categories
      .map((c) => ({ ...c, channels: c.channels.filter((ch) => (hidden ? !hidden.has(ch.id) : !guess(c.name, ch.name))) }))
      .filter((c) => c.channels.length);
    return { ...snapshot, categories };
  }, [snapshot, hiddenKey]);

  // ADMIN-chosen room layouts; a string key so unrelated rule changes don't rebuild the map
  const layoutKey = rt.self
    ? Object.entries(rt.self.channelRules)
        .filter(([, r]) => r.layout)
        .map(([id, r]) => `${id}=${r.layout}`)
        .sort()
        .join("&")
    : "";
  const world = useMemo(() => {
    if (!visible) return null;
    const layouts = Object.fromEntries(layoutKey ? layoutKey.split("&").map((kv) => kv.split("=")) : []) as Record<string, LayoutId>;
    return buildWorld(visible, theme, layouts);
  }, [visible, theme, layoutKey]);
  const playerName = player?.name ?? "Bạn";

  useEffect(() => {
    if (!world || !visible || !engineRef.current) return;
    engineRef.current.load(world, visible, player ?? { name: "Bạn", char: "06" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world, sprites]);

  useEffect(() => {
    if (player) engineRef.current?.setPlayer(player);
  }, [player]);

  // ---- shortcuts ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowSwitcher((v) => !v);
      } else if (e.key === "Escape") {
        setShowSwitcher(false);
        setEmoteOpen(false);
        setSelected(null);
        engineRef.current?.select(null);
      } else if (!(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) {
        const n = Number(e.key);
        if (n >= 1 && n <= EMOTES.length) doEmote(EMOTES[n - 1]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const goChannel = (id: string) => {
    engineRef.current?.goToChannel(id, true);
    setChatChannelId(id);
    canvasRef.current?.focus();
  };
  const goMember = (id: string) => {
    engineRef.current?.goToMember(id, false);
    engineRef.current?.select(id);
    setSelected(id);
  };

  const savePlayer = (p: Player) => {
    setPlayer(p);
    localStorage.setItem(PLAYER_KEY, JSON.stringify(p));
    setShowJoin(false);
  };

  const selectedMember = selected ? visible?.members.find((m) => m.id === selected) : null;
  const currentChannel = zone?.channel ?? null;
  const isVoice = zone?.kind === "voice" || zone?.kind === "stage";
  const chatChannel = chatChannelId ? visible?.categories.flatMap((c) => c.channels).find((c) => c.id === chatChannelId) ?? null : null;

  return (
    <div className={`app theme-${theme} ${narrow ? "narrow" : ""} ${narrow && sidebarOpen ? "drawer-open" : ""}`}>
      <nav className="rail">
        <div className="rail-logo" title="Discord Gather">
          <svg viewBox="0 0 24 24" width="26" height="26">
            <path
              fill="#fff"
              d="M19.3 5.3A16.6 16.6 0 0 0 15.2 4l-.5 1a15.4 15.4 0 0 0-5.4 0l-.5-1a16.6 16.6 0 0 0-4.1 1.3C2.1 9.2 1.4 13 1.7 16.7a16.7 16.7 0 0 0 5 2.6l1.1-1.7a10.8 10.8 0 0 1-1.7-.8l.4-.3a11.9 11.9 0 0 0 10.2 0l.4.3c-.5.3-1.1.6-1.7.8l1.1 1.7a16.6 16.6 0 0 0 5-2.6c.4-4.3-.7-8-3-11.4ZM8.7 14.5c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Zm6.6 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Z"
            />
          </svg>
        </div>
        <button className="rail-btn" title="Tìm kênh (Ctrl K)" onClick={() => setShowSwitcher(true)}>
          🔍
        </button>
        <button className={`rail-btn ${sidebarOpen ? "on" : ""}`} title="Bản đồ & kênh" onClick={() => setSidebarOpen((v) => !v)}>
          🗺
        </button>
        <button className="rail-btn" title="Nhập/xuất JSON" onClick={() => setShowImport(true)}>
          {"{}"}
        </button>
        <div className="rail-spacer" />
        <button className="rail-btn" title="Đổi tên / nhân vật" onClick={() => setShowJoin(true)}>
          ⚙
        </button>
      </nav>

      {narrow && sidebarOpen && <div className="drawer-backdrop" onClick={() => setSidebarOpen(false)} />}
      {sidebarOpen && visible && (
        <Sidebar
          snapshot={visible}
          currentChannelId={currentChannel?.id ?? null}
          player={{ name: playerName }}
          loading={loading}
          onGoChannel={(id) => {
            goChannel(id);
            if (narrow) setSidebarOpen(false);
          }}
          onGoMember={(id) => {
            goMember(id);
            if (narrow) setSidebarOpen(false);
          }}
          rt={rt}
          onRefresh={() => fetchSnapshot(true)}
          onImport={() => setShowImport(true)}
          theme={theme}
          eventTab={
            event && (conv || event.schedule.length) ? (
              <EventPanel
                event={event}
                snapshot={visible}
                tally={tally}
                currentChannelId={currentChannel?.id ?? null}
                onGoChannel={(id) => {
                  goChannel(id);
                  if (narrow) setSidebarOpen(false);
                }}
                onVote={vote}
                showAwards={conv}
              />
            ) : null
          }
        />
      )}

      <main className="stage">
        <canvas ref={canvasRef} className="map" tabIndex={0} />
        <button className="menu-btn" onClick={() => setSidebarOpen(true)} aria-label="Mở danh sách kênh">
          ☰
        </button>

        {rt.voice?.channelId && (
          <VoiceDock
            voice={rt.voice}
            peers={rt.peers}
            myName={playerName}
            channelName={visible?.categories.flatMap((c) => c.channels).find((c) => c.id === rt.voice?.channelId)?.name ?? ""}
          />
        )}
        <div className={`rt-status ${rt.status}`} title="Kết nối máy chủ realtime">
          {STATIC_DEMO ? "● Bản demo: chưa có server chat/voice" : rt.status === "open" ? `● ${rt.peers.size + 1} người đang online` : rt.status === "connecting" ? "● Đang kết nối…" : "● Mất kết nối, đang thử lại"}
        </div>
        {rt.error && !showServer && <div className="vote-toast">{rt.error}</div>}
        {rt.notice && !showServer && <div className="vote-toast notice">{rt.notice}</div>}

        {!visible && <div className="loading">{error ? `Lỗi: ${error}` : "Đang dựng văn phòng…"}</div>}

        {zone && (
          <div className={`zone-banner ${isVoice ? "voice" : ""}`}>
            {currentChannel ? (
              <>
                <ChannelIcon kind={currentChannel.kind} />
                <div>
                  <div className="zb-title">
                    {currentChannel.name}
                    {zone.categoryName && <span className="zb-cat"> · {zone.categoryName}</span>}
                  </div>
                  <div className="zb-sub">
                    {isVoice
                      ? rt.voice?.channelId === currentChannel.id
                        ? `Đã kết nối thoại · ${(rt.voiceMembers[currentChannel.id] ?? []).length} người thật đang nói chuyện`
                        : "Đang kết nối thoại…"
                      : currentChannel.topic || `${currentChannel.memberIds.length} người xem được kênh này`}
                  </div>
                </div>
                {conv && currentChannel.kind === "text" && event?.votingOpen && event.awards[0] && (
                  <button className="zb-vote" onClick={() => vote(event.awards[0].id, currentChannel.id)} title={`Bình chọn: ${event.awards[0].title}`}>
                    ❤ Bình chọn
                  </button>
                )}
                {visible?.source === "live" && (
                  <a className="zb-link" href={discordChannelUrl(visible.guild.id, currentChannel.id)} target="_blank" rel="noreferrer">
                    Mở trong Discord ↗
                  </a>
                )}
              </>
            ) : (
              <div className="zb-title">{zone.label}</div>
            )}
          </div>
        )}

        {voteMsg && <div className="vote-toast">{voteMsg}</div>}
        {liveToast && (
          <div className="live-toast" role="status">
            <span className="badge live">LIVE</span>
            <span className="lt-text">
              <strong>{liveToast.title}</strong>
              {liveToast.channelId && <span className="muted"> · {visible?.categories.flatMap((c) => c.channels).find((c) => c.id === liveToast.channelId)?.name}</span>}
            </span>
            {liveToast.channelId && (
              <button
                onClick={() => {
                  goChannel(liveToast.channelId!);
                  setLiveToast(null);
                }}
              >
                Đi tới
              </button>
            )}
            <button className="ghost" onClick={() => setLiveToast(null)} aria-label="Đóng">
              ✕
            </button>
          </div>
        )}

        {visible?.warnings?.length && !dismissedWarn ? (
          <div className="warn">
            {visible.warnings.map((w) => (
              <div key={w}>{w}</div>
            ))}
            <button onClick={() => setDismissedWarn(true)}>✕</button>
          </div>
        ) : null}

        {selectedMember && (
          <div className="member-card">
            <div className="mc-banner" style={{ background: selectedMember.roleColor ?? "#5865f2" }} />
            <div className="mc-body">
              <Avatar id={selectedMember.id} name={selectedMember.displayName} url={selectedMember.avatarUrl} status={selectedMember.status} size={56} />
              <div className="mc-name">
                {selectedMember.displayName} {memberVoiceIcons(selectedMember)}
              </div>
              <div className="muted small">@{selectedMember.username}</div>
              {selectedMember.topRole && (
                <div className="role-chip">
                  <span style={{ background: selectedMember.roleColor ?? "#99aab5" }} />
                  {selectedMember.topRole}
                </div>
              )}
              <div className="mc-activity">{selectedMember.activity ?? STATUS_LABEL[selectedMember.status]}</div>
              {selectedMember.voiceChannelId && (
                <div className="small">
                  🔊 Đang ở{" "}
                  {visible?.categories.flatMap((c) => c.channels).find((c) => c.id === selectedMember.voiceChannelId)?.name}
                </div>
              )}
              <div className="mc-actions">
                <button onClick={() => engineRef.current?.goToMember(selectedMember.id)}>Đi tới</button>
                {visible?.source === "live" && (
                  <a href={`https://discord.com/users/${selectedMember.id}`} target="_blank" rel="noreferrer">
                    Hồ sơ Discord ↗
                  </a>
                )}
                <button
                  className="ghost"
                  onClick={() => {
                    setSelected(null);
                    engineRef.current?.select(null);
                  }}
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        )}

        <canvas ref={miniRef} className="minimap" title="Bấm để dịch chuyển" />

        <div className="zoom">
          <button onClick={() => engineRef.current?.zoom(1)} title="Phóng to">
            +
          </button>
          <button onClick={() => engineRef.current?.zoom(-1)} title="Thu nhỏ">
            −
          </button>
        </div>

        <div className="toolbar">
          <button className="tb-me" onClick={() => setShowJoin(true)} title="Đổi tên / nhân vật">
            <Avatar id="__self__" name={playerName} status="online" size={34} />
          </button>
          <span className="tb-sep" />
          <button
            className={`tb-btn ${rt.voice?.mute ? "off" : ""}`}
            onClick={() => rt.voiceManager?.setMute(!rt.voice?.mute)}
            title={rt.voice?.mute ? "Bật mic" : "Tắt mic"}
          >
            {rt.voice?.mute ? "🔇" : "🎙"}
          </button>
          <button
            className={`tb-btn ${rt.voice?.deaf ? "off" : ""}`}
            onClick={() => rt.voiceManager?.setDeaf(!rt.voice?.deaf)}
            title={rt.voice?.deaf ? "Bật âm thanh" : "Tắt âm thanh (deafen)"}
          >
            {rt.voice?.deaf ? "🔕" : "🎧"}
          </button>
          <button
            className={`tb-btn ${rt.voice?.video ? "on" : ""}`}
            disabled={!rt.voice?.channelId}
            onClick={() => rt.voiceManager?.toggleCamera()}
            title={rt.voice?.channelId ? "Camera" : "Vào một phòng voice để bật camera"}
          >
            📷
          </button>
          <button
            className={`tb-btn ${rt.voice?.screen ? "on" : ""}`}
            disabled={!rt.voice?.channelId}
            onClick={() => rt.voiceManager?.toggleScreen()}
            title={rt.voice?.channelId ? "Chia sẻ màn hình" : "Vào một phòng voice để chia sẻ màn hình"}
          >
            🖥
          </button>
          <button className={`tb-btn ${chatChannelId ? "on" : ""}`} onClick={() => setChatChannelId(chatChannelId ? null : currentChannel?.id ?? visible?.categories[0]?.channels[0]?.id ?? null)} title="Chat">
            💬
          </button>
          <div className="tb-emote">
            <button className="tb-btn" onClick={() => setEmoteOpen((v) => !v)} title="Biểu cảm (phím 1-6)">
              🙂
            </button>
            {emoteOpen && (
              <div className="emote-pop">
                {EMOTES.map((e, i) => (
                  <button
                    key={e}
                    onClick={() => {
                      doEmote(e);
                      setEmoteOpen(false);
                    }}
                    title={`Phím ${i + 1}`}
                  >
                    {e}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button className="tb-btn" onClick={() => setShowSwitcher(true)} title="Chuyển kênh (Ctrl K)">
            #
          </button>
          <button className={`tb-btn tier-${(rt.self?.me.tier ?? "USER").toLowerCase()}`} onClick={() => setShowServer(true)} title="Vai trò và quyền">
            {rt.self?.me.tier === "ADMIN" ? "👑" : rt.self?.me.tier === "MOD" ? "🛡" : "🏷"}
          </button>
          <span className="tb-sep" />
          <button
            className="tb-btn leave"
            title="Về sảnh"
            onClick={() => {
              const first = visible?.categories[0]?.channels[0];
              if (first) engineRef.current?.goToChannel(first.id, true);
            }}
          >
            ⏏
          </button>
        </div>

        <div className="help">
          WASD / phím mũi tên để đi · bấm chuột để đi tới · Ctrl K chuyển kênh · Asset: Kenney,{" "}
          <a href="https://imersastudios.itch.io/office-pixel-art" target="_blank" rel="noreferrer">
            Office Pixel Art by Imersa Studios
          </a>
        </div>
      </main>

      {chatChannel && (
        <ChatPanel
          channel={chatChannel}
          rt={rt}
          memberNames={visible?.members.map((m) => m.displayName) ?? []}
          onClose={() => setChatChannelId(null)}
        />
      )}

      {showJoin && (
        <JoinModal
          initial={player}
          onSave={savePlayer}
          onClose={player ? () => setShowJoin(false) : undefined}
          guildName={visible?.guild.name ?? "văn phòng"}
        />
      )}
      {showImport && snapshot && (
        <ImportModal
          snapshot={snapshot}
          onClose={() => setShowImport(false)}
          onLoad={(s) => {
            setSnapshot(s);
            setShowImport(false);
          }}
          onReset={() => {
            fetchSnapshot(true);
            setShowImport(false);
          }}
        />
      )}
      {showServer && visible && <ServerPanel rt={rt} snapshot={visible} onClose={() => setShowServer(false)} />}
      {showSwitcher && visible && (
        <QuickSwitcher
          snapshot={visible}
          onPick={(kind, id) => {
            setShowSwitcher(false);
            if (kind === "channel") goChannel(id);
            else goMember(id);
          }}
          onClose={() => setShowSwitcher(false)}
        />
      )}
    </div>
  );
}

function JoinModal({
  initial,
  onSave,
  onClose,
  guildName,
}: {
  initial: Player | null;
  onSave: (p: Player) => void;
  onClose?: () => void;
  guildName: string;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [char, setChar] = useState(initial?.char ?? "06");
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        className="modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onSave({ name: name.trim().slice(0, 24), char });
        }}
      >
        <h2>Vào {guildName}</h2>
        <p className="muted">Chọn tên và nhân vật pixel của bạn.</p>
        <div className="char-grid">
          {CHARACTERS.map((c) => (
            <button type="button" key={c} className={c === char ? "picked" : ""} onClick={() => setChar(c)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={asset(`/assets/characters/char_${c}.png`)} alt="" width={48} height={48} />
            </button>
          ))}
        </div>
        <input autoFocus placeholder="Tên hiển thị" value={name} onChange={(e) => setName(e.target.value)} maxLength={24} />
        <button className="primary" type="submit" disabled={!name.trim()}>
          Vào văn phòng
        </button>
      </form>
    </div>
  );
}

function ImportModal({
  snapshot,
  onClose,
  onLoad,
  onReset,
}: {
  snapshot: DiscordSnapshot;
  onClose: () => void;
  onLoad: (s: DiscordSnapshot) => void;
  onReset: () => void;
}) {
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const tryLoad = (raw: string) => {
    try {
      const data = JSON.parse(raw);
      const e = validateSnapshot(data);
      if (e) return setErr(e);
      onLoad({ ...data, source: "import" });
    } catch (e) {
      setErr(`JSON lỗi: ${(e as Error).message}`);
    }
  };
  const download = () => {
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `discord-snapshot-${snapshot.guild.id}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h2>Dữ liệu Discord dạng JSON</h2>
        <p className="muted">
          Bản đồ được dựng hoàn toàn từ JSON này. Tải bản hiện tại về để xem cấu trúc, hoặc dán/tải lên một file khác để dựng lại văn phòng.
        </p>
        <div className="row">
          <button onClick={download}>⬇ Tải JSON hiện tại</button>
          <label className="file-btn">
            ⬆ Chọn file .json
            <input
              type="file"
              accept="application/json,.json"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) tryLoad(await f.text());
              }}
            />
          </label>
          <button onClick={onReset}>↺ Dùng lại dữ liệu từ server</button>
        </div>
        <textarea
          placeholder='{"version":1,"guild":{...},"categories":[...],"members":[...]}'
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={10}
        />
        {err && <div className="error">{err}</div>}
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            Đóng
          </button>
          <button className="primary" onClick={() => tryLoad(text)} disabled={!text.trim()}>
            Dựng bản đồ
          </button>
        </div>
      </div>
    </div>
  );
}

function QuickSwitcher({
  snapshot,
  onPick,
  onClose,
}: {
  snapshot: DiscordSnapshot;
  onPick: (kind: "channel" | "member", id: string) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const items = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/^[#@]/, "");
    const wantMembers = q.startsWith("@");
    const wantChannels = q.startsWith("#");
    const chans = wantMembers
      ? []
      : snapshot.categories.flatMap((c) =>
          c.channels.map((ch) => ({ kind: "channel" as const, id: ch.id, label: ch.name, sub: c.name, ch })),
        );
    const mems = wantChannels
      ? []
      : snapshot.members
          .filter((m) => m.status !== "offline")
          .map((m) => ({ kind: "member" as const, id: m.id, label: m.displayName, sub: m.topRole ?? "", m }));
    return [...chans, ...mems].filter((x) => !s || x.label.toLowerCase().includes(s)).slice(0, 12);
  }, [q, snapshot]);

  return (
    <div className="modal-backdrop top" onClick={onClose}>
      <div className="switcher" onClick={(e) => e.stopPropagation()}>
        <input
          autoFocus
          placeholder="Bạn muốn đến đâu?  (# kênh, @ người)"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setI(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") setI((v) => Math.min(items.length - 1, v + 1));
            else if (e.key === "ArrowUp") setI((v) => Math.max(0, v - 1));
            else if (e.key === "Enter" && items[i]) onPick(items[i].kind, items[i].id);
            else if (e.key === "Escape") onClose();
          }}
        />
        <ul>
          {items.map((it, idx) => (
            <li key={it.kind + it.id} className={idx === i ? "active" : ""} onMouseEnter={() => setI(idx)} onClick={() => onPick(it.kind, it.id)}>
              {it.kind === "channel" ? (
                <span className="channel-icon">
                  <ChannelIcon kind={it.ch.kind} />
                </span>
              ) : (
                <Avatar id={it.id} name={it.label} url={it.m.avatarUrl} status={it.m.status} size={22} />
              )}
              <span>{it.label}</span>
              <span className="muted small">{it.sub}</span>
            </li>
          ))}
          {!items.length && <li className="muted">Không tìm thấy</li>}
        </ul>
        <div className="muted small switcher-tip">Mẹo: gõ # để lọc kênh, @ để tìm người. Enter để dịch chuyển.</div>
      </div>
    </div>
  );
}
