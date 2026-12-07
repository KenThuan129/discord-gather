"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RealtimeClient } from "@/lib/realtime/client";
import type { ChannelRules, ChatMessage, MemberRecord, RtPeer, RtUser, SelfState } from "@/lib/realtime/types";
import { createVoice, type VoiceBackend, type VoiceSnapshot } from "@/lib/realtime/voice";

const USER_ID_KEY = "discord-gather:uid";
const READ_KEY = "discord-gather:read";

export interface ChannelChat {
  messages: ChatMessage[];
  more: boolean;
  loaded: boolean;
}

export interface RealtimeApi {
  status: "connecting" | "open" | "closed";
  meId: string | null;
  user: RtUser;
  peers: Map<string, RtPeer>;
  voiceMembers: Record<string, string[]>; // channelId -> peer ids
  voice: VoiceSnapshot | null;
  chats: Record<string, ChannelChat>;
  typing: Record<string, { name: string; until: number }[]>;
  unread: Record<string, number>; // channelId -> last message time (if newer than read)
  error: string | null;
  client: RealtimeClient | null;
  voiceManager: VoiceBackend | null;
  /** live peer record by short id (positions are updated in place, without re-rendering) */
  peerByN: (n: number) => RtPeer | undefined;
  loadHistory: (channelId: string, older?: boolean) => void;
  markRead: (channelId: string) => void;
  send: (channelId: string, content: string, opts?: { replyTo?: string | null; attachments?: { name: string; dataUrl: string }[] }) => void;
  // roles & permissions (decided by the server; the UI only mirrors them)
  self: SelfState | null;
  can: (perm: string) => boolean;
  rules: (channelId: string) => ChannelRules;
  sendBlock: (channelId: string) => string | null;
  members: MemberRecord[];
  notice: string | null;
  claimAdmin: (key: string) => void;
  toggleRole: (userId: string, roleId: string, on: boolean) => void;
  setChannelRules: (channelId: string, rules: ChannelRules) => void;
  requestMembers: () => void;
}

function userId() {
  let id = localStorage.getItem(USER_ID_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(USER_ID_KEY, id);
  }
  return id;
}

/**
 * Connects to the realtime hub and keeps presence, chat and voice state for the UI.
 * `getPos` returns the local avatar position for the hello packet.
 */
export function useRealtime(opts: {
  enabled: boolean;
  name: string;
  char: string;
  space: string;
  getPos: () => { x: number; y: number };
}): RealtimeApi {
  const [status, setStatus] = useState<RealtimeApi["status"]>("connecting");
  const [peers, setPeers] = useState<Map<string, RtPeer>>(new Map());
  const [voiceMembers, setVoiceMembers] = useState<Record<string, string[]>>({});
  const [voice, setVoice] = useState<VoiceSnapshot | null>(null);
  const [chats, setChats] = useState<Record<string, ChannelChat>>({});
  const [typing, setTyping] = useState<RealtimeApi["typing"]>({});
  const [lastMsg, setLastMsg] = useState<Record<string, number>>({});
  const [read, setRead] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [meId, setMeId] = useState<string | null>(null);
  const [self, setSelf] = useState<SelfState | null>(null);
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const clientRef = useRef<RealtimeClient | null>(null);
  /** short id -> live peer record; movement batches mutate these records in place */
  const byNRef = useRef(new Map<number, RtPeer>());
  const voiceRef = useRef<VoiceBackend | null>(null);
  const userRef = useRef<RtUser>({ id: "", name: opts.name, char: opts.char });
  const optsRef = useRef(opts);
  optsRef.current = opts;

  userRef.current = { ...userRef.current, name: opts.name, char: opts.char };

  useEffect(() => {
    if (!opts.enabled) return;
    userRef.current.id = userId();
    try {
      setRead(JSON.parse(localStorage.getItem(READ_KEY) ?? "{}"));
    } catch {}
    const client = new RealtimeClient(() => ({ user: userRef.current, space: optsRef.current.space, ...optsRef.current.getPos() }));
    clientRef.current = client;
    const vm = createVoice(client);
    voiceRef.current = vm;
    const offVoice = vm.subscribe(setVoice);
    const offStatus = client.onStatus(setStatus);

    const byN = byNRef.current;
    const off = client.on((m) => {
      switch (m.t) {
        case "welcome":
          byN.clear();
          // positions arrive with the first movement batch, for people near you only
          for (const p of m.peers) byN.set(p.n, Object.assign(p, { away: true }));
          setMeId(m.you);
          setSelf({ me: m.me, perms: m.perms, roleCatalog: m.roleCatalog, hiddenChannels: m.hiddenChannels, channelRules: m.channelRules });
          setPeers(new Map(m.peers.map((p) => [p.id, p])));
          setVoiceMembers(m.voice);
          setLastMsg(m.lastMessages);
          // re-join voice after a reconnect
          if (vm.current) {
            const ch = vm.current;
            vm.leave();
            vm.join(ch);
          }
          break;
        case "peer.join":
        case "peer.update": {
          const old = byN.get(m.peer.n);
          // keep the freshest position we have (movement batches update records in place)
          const peer = old ? { ...m.peer, x: old.x, y: old.y, zone: old.zone, away: old.away } : { ...m.peer, away: true };
          byN.set(peer.n, peer);
          setPeers((prev) => new Map(prev).set(peer.id, peer));
          break;
        }
        case "peer.leave":
          for (const [n, p] of byN) if (p.id === m.id) byN.delete(n);
          setPeers((prev) => {
            const n = new Map(prev);
            n.delete(m.id);
            return n;
          });
          break;
        case "moves":
          // high-frequency: update positions in place, no React re-render (the map reads them directly)
          for (const [n, x, y, zone] of m.m) {
            const p = byN.get(n);
            if (p) (p.x = x), (p.y = y), (p.zone = zone), (p.away = false);
          }
          for (const n of m.o ?? []) {
            const p = byN.get(n);
            if (p) p.away = true;
          }
          break;
        case "voice.state": {
          const { id, from, to, peer } = m;
          if (from !== to)
            setVoiceMembers((prev) => {
              const next = { ...prev };
              if (from) {
                next[from] = (next[from] ?? []).filter((x) => x !== id);
                if (!next[from].length) delete next[from];
              }
              if (to) next[to] = [...(next[to] ?? []).filter((x) => x !== id), id];
              return next;
            });
          if (peer) {
            const old = byN.get(peer.n);
            const merged = old ? { ...peer, x: old.x, y: old.y, zone: old.zone, away: old.away } : { ...peer, away: true };
            byN.set(merged.n, merged);
            setPeers((prev) => (prev.has(merged.id) ? new Map(prev).set(merged.id, merged) : prev));
          }
          break;
        }
        case "chat.history":
          setChats((prev) => {
            const cur = prev[m.channelId];
            const messages = m.before && cur ? [...m.messages, ...cur.messages] : m.messages;
            return { ...prev, [m.channelId]: { messages, more: m.more, loaded: true } };
          });
          break;
        case "chat.message":
          setChats((prev) => {
            const cur = prev[m.message.channelId];
            if (!cur) return prev;
            return { ...prev, [m.message.channelId]: { ...cur, messages: [...cur.messages, m.message] } };
          });
          setLastMsg((prev) => ({ ...prev, [m.message.channelId]: m.message.createdAt }));
          setTyping((prev) => ({
            ...prev,
            [m.message.channelId]: (prev[m.message.channelId] ?? []).filter((t) => t.name !== m.message.author.name),
          }));
          break;
        case "chat.ping":
          // the server stopped streaming this channel to us: drop the stale copy so it reloads on open
          setChats((prev) => (prev[m.channelId] ? { ...prev, [m.channelId]: { ...prev[m.channelId], loaded: false } } : prev));
          setLastMsg((prev) => ({ ...prev, [m.channelId]: m.at }));
          break;
        case "chat.updated":
          setChats((prev) => {
            const cur = prev[m.message.channelId];
            if (!cur) return prev;
            return { ...prev, [m.message.channelId]: { ...cur, messages: cur.messages.map((x) => (x.id === m.message.id ? m.message : x)) } };
          });
          break;
        case "chat.deleted":
          setChats((prev) => {
            const cur = prev[m.channelId];
            if (!cur) return prev;
            return { ...prev, [m.channelId]: { ...cur, messages: cur.messages.filter((x) => x.id !== m.id) } };
          });
          break;
        case "typing":
          setTyping((prev) => {
            const list = (prev[m.channelId] ?? []).filter((t) => t.name !== m.user.name && t.until > Date.now());
            return { ...prev, [m.channelId]: [...list, { name: m.user.name, until: Date.now() + 6000 }] };
          });
          break;
        case "error":
          setError(m.message);
          setTimeout(() => setError(null), 4000);
          break;
        case "me.update":
          setSelf({ me: m.me, perms: m.perms, roleCatalog: m.roleCatalog, hiddenChannels: m.hiddenChannels, channelRules: m.channelRules });
          break;
        case "channel.rules":
          setSelf((s) => (s ? { ...s, channelRules: { ...s.channelRules, [m.channelId]: m.rules } } : s));
          break;
        case "members.list":
          setMembers(m.members);
          break;
        case "notice":
          setNotice(m.message);
          setTimeout(() => setNotice(null), 5000);
          break;
      }
    });
    client.connect();
    const sweep = setInterval(() => {
      setTyping((prev) => {
        let changed = false;
        const out: RealtimeApi["typing"] = {};
        for (const [k, v] of Object.entries(prev)) {
          const keep = v.filter((t) => t.until > Date.now());
          if (keep.length !== v.length) changed = true;
          out[k] = keep;
        }
        return changed ? out : prev;
      });
    }, 2000);
    return () => {
      off();
      offStatus();
      offVoice();
      vm.destroy();
      client.close();
      clearInterval(sweep);
      clientRef.current = null;
      voiceRef.current = null;
    };
  }, [opts.enabled]);

  // push profile changes (name / character)
  useEffect(() => {
    if (status === "open") clientRef.current?.send({ t: "profile", user: userRef.current });
  }, [opts.name, opts.char, status]);

  const loadHistory = useCallback(
    (channelId: string, older = false) => {
      const cur = chats[channelId];
      if (!older && cur?.loaded) return;
      clientRef.current?.send({ t: "chat.history", channelId, before: older ? cur?.messages[0]?.id : undefined });
    },
    [chats],
  );

  const markRead = useCallback((channelId: string) => {
    setRead((prev) => {
      const next = { ...prev, [channelId]: Date.now() };
      localStorage.setItem(READ_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const send: RealtimeApi["send"] = useCallback((channelId, content, o) => {
    clientRef.current?.send({
      t: "chat.send",
      channelId,
      content,
      replyTo: o?.replyTo ?? undefined,
      attachments: o?.attachments,
      nonce: crypto.randomUUID(),
    });
  }, []);

  const perms = useMemo(() => new Set(self?.perms ?? []), [self]);
  const can = useCallback((perm: string) => perms.has("ADMINISTRATOR") || perms.has(perm), [perms]);
  const rules = useCallback((channelId: string) => self?.channelRules[channelId] ?? {}, [self]);
  const sendBlock = useCallback(
    (channelId: string) => {
      const r = self?.channelRules[channelId] ?? {};
      const roles = self?.me.roles ?? [];
      const staff = self?.me.tier === "ADMIN" || self?.me.tier === "MOD";
      if (r.readOnly && !can("MENTION_EVERYONE")) return "Kênh chỉ đọc. Chỉ ADMIN và MOD cấp cao được đăng ở đây.";
      if (r.locked && !can("MANAGE_CHANNELS")) return "🔒 Kênh đang bị MOD khoá tạm thời.";
      if (r.minRole && !roles.includes(r.minRole) && !staff) {
        const name = self?.roleCatalog.find((x) => x.id === r.minRole)?.name ?? r.minRole;
        return `Kênh này cần role ${name}.`;
      }
      return null;
    },
    [self, can],
  );
  const claimAdmin = useCallback((key: string) => clientRef.current?.send({ t: "admin.claim", key }), []);
  const toggleRole = useCallback((userId: string, roleId: string, on: boolean) => clientRef.current?.send({ t: "role.toggle", userId, roleId, on }), []);
  const setChannelRules = useCallback((channelId: string, r: ChannelRules) => clientRef.current?.send({ t: "channel.rules", channelId, rules: r }), []);
  const requestMembers = useCallback(() => clientRef.current?.send({ t: "members.list" }), []);

  const unread: Record<string, number> = {};
  for (const [ch, t] of Object.entries(lastMsg)) if (t > (read[ch] ?? 0)) unread[ch] = t;

  return {
    status,
    meId,
    user: self ? { ...self.me, name: userRef.current.name, char: userRef.current.char } : userRef.current,
    peers,
    voiceMembers,
    voice,
    chats,
    typing,
    unread,
    error,
    client: clientRef.current,
    voiceManager: voiceRef.current,
    peerByN: (n: number) => byNRef.current.get(n),
    loadHistory,
    markRead,
    send,
    self,
    can,
    rules,
    sendBlock,
    members,
    notice,
    claimAdmin,
    toggleRole,
    setChannelRules,
    requestMembers,
  };
}
