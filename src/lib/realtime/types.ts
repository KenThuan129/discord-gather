/** Wire types shared with realtime/hub.mjs. */

export interface RtUser {
  id: string;
  name: string;
  char: string;
  roles?: string[];
  tier?: Tier;
  topRole?: string;
  color?: string | null;
}

export type Tier = "ADMIN" | "MOD" | "USER";

export interface RoleDef {
  id: string;
  name: string;
  tier: Tier;
  color: string | null;
  self: boolean;
}

export interface ChannelRules {
  staffOnly?: boolean;
  readOnly?: boolean;
  locked?: boolean;
  slowmode?: number;
  minRole?: string;
  /** Room layout override (see src/game/layouts.ts), ADMIN only. */
  layout?: string;
}

export interface SelfState {
  me: RtUser;
  perms: string[];
  roleCatalog: RoleDef[];
  hiddenChannels: string[];
  channelRules: Record<string, ChannelRules>;
}

export interface MemberRecord {
  id: string;
  name: string;
  char: string;
  roles: string[];
  tier: Tier;
  color: string | null;
  topRole: string;
  firstSeen: number;
  lastSeen: number;
  online: boolean;
}

export interface RtVoiceState {
  channelId: string;
  mute: boolean;
  deaf: boolean;
  video: boolean;
  screen: boolean;
}

export interface RtPeer {
  id: string;
  /** short numeric id used in movement batches */
  n: number;
  user: RtUser;
  space: string;
  x: number;
  y: number;
  zone: string | null;
  voice: RtVoiceState | null;
  /** client-side only: outside your area of interest, so not drawn on the map */
  away?: boolean;
}

export interface ChatAttachment {
  name: string;
  type: string;
  dataUrl: string;
}

export interface ChatMessage {
  id: string;
  channelId: string;
  author: RtUser;
  content: string;
  attachments: ChatAttachment[];
  createdAt: number;
  editedAt: number | null;
  replyTo: { id: string; authorName: string; excerpt: string } | null;
  reactions: Record<string, string[]>;
  pinned: boolean;
  nonce?: string;
}

export type ServerMsg =
  | ({ t: "welcome"; you: string; peers: RtPeer[]; voice: Record<string, string[]>; lastMessages: Record<string, number> } & SelfState)
  | ({ t: "me.update" } & SelfState)
  | { t: "channel.rules"; channelId: string; rules: ChannelRules }
  /** A new message in a channel this client doesn't have open (unread marker only). */
  | { t: "chat.ping"; channelId: string; at: number }
  | { t: "members.list"; members: MemberRecord[] }
  | { t: "notice"; message: string }
  | { t: "peer.join"; peer: RtPeer }
  | { t: "peer.update"; peer: RtPeer }
  | { t: "peer.leave"; id: string }
  /** batched movement of people near you: [n, x, y, zone] */
  | { t: "moves"; m: [number, number, number, string | null][]; o?: number[] }
  | { t: "emote"; id: string; e: string }
  | { t: "typing"; channelId: string; user: RtUser }
  | { t: "chat.history"; channelId: string; messages: ChatMessage[]; more: boolean; before: string | null }
  | { t: "chat.message"; message: ChatMessage }
  | { t: "chat.updated"; message: ChatMessage }
  | { t: "chat.deleted"; channelId: string; id: string }
  | { t: "voice.joined"; channelId: string; peers: string[] }
  /** someone moved between voice rooms (from/to null = none), or changed mute/camera (from === to) */
  | { t: "voice.state"; id: string; from: string | null; to: string | null; peer: RtPeer | null }
  | { t: "rtc.signal"; from: string; data: SignalData }
  | { t: "error"; message: string };

export type SignalData =
  | { description: RTCSessionDescriptionInit }
  | { candidate: RTCIceCandidateInit | null };
