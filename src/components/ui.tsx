"use client";

import type { ChannelKind, DiscordMember, PresenceStatus } from "@/lib/discord/types";

export const STATUS_COLOR: Record<PresenceStatus, string> = {
  online: "#23a55a",
  idle: "#f0b232",
  dnd: "#f23f43",
  offline: "#80848e",
};

export const STATUS_LABEL: Record<PresenceStatus, string> = {
  online: "Trực tuyến",
  idle: "Chờ",
  dnd: "Không làm phiền",
  offline: "Ngoại tuyến",
};

const PALETTE = ["#5865f2", "#3ba55c", "#faa61a", "#ed4245", "#eb459e", "#1abc9c", "#9b59b6", "#e67e22"];

export function colorFor(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function Avatar({
  id,
  name,
  url,
  status,
  size = 32,
}: {
  id: string;
  name: string;
  url?: string | null;
  status?: PresenceStatus;
  size?: number;
}) {
  const dot = Math.max(10, Math.round(size * 0.36));
  return (
    <span className="avatar" style={{ width: size, height: size }}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" width={size} height={size} />
      ) : (
        <span className="avatar-fallback" style={{ background: colorFor(id), fontSize: size * 0.42 }}>
          {name.trim().charAt(0).toUpperCase()}
        </span>
      )}
      {status && (
        <span
          className="avatar-status"
          style={{ width: dot, height: dot, background: STATUS_COLOR[status], opacity: status === "offline" ? 0.9 : 1 }}
        />
      )}
    </span>
  );
}

export function ChannelIcon({ kind }: { kind: ChannelKind }) {
  switch (kind) {
    case "voice":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
          <path fill="currentColor" d="M12 3a1 1 0 0 0-1.7-.7L6.6 6H4a2 2 0 0 0-2 2v8c0 1.1.9 2 2 2h2.6l3.7 3.7A1 1 0 0 0 12 21V3ZM15.1 20.8a1 1 0 0 1-.5-1.9 7 7 0 0 0 0-13.8 1 1 0 1 1 .5-1.9 9 9 0 0 1 0 17.6ZM15.2 16.8a1 1 0 0 1-.4-1.9 3 3 0 0 0 0-5.8 1 1 0 1 1 .4-1.9 5 5 0 0 1 0 9.6Z" />
        </svg>
      );
    case "stage":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
          <path fill="currentColor" d="M12 2a4 4 0 0 0-4 4v5a4 4 0 0 0 8 0V6a4 4 0 0 0-4-4Zm-7 9a1 1 0 1 1 2 0 5 5 0 0 0 10 0 1 1 0 1 1 2 0 7 7 0 0 1-6 6.9V21h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3v-3.1A7 7 0 0 1 5 11Z" />
        </svg>
      );
    case "announcement":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
          <path fill="currentColor" d="M19.6 2.2A1 1 0 0 1 21 3v16a1 1 0 0 1-1.4.9L13 17H8l1.5 4.2a1 1 0 0 1-1.9.6L5.9 17H5a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3h8l6.6-3.8Z" />
        </svg>
      );
    case "forum":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
          <path fill="currentColor" d="M18 2a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-6.6l-4.8 3.8A1 1 0 0 1 5 20v-3H5a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3h13ZM7 8a1 1 0 0 0 0 2h9a1 1 0 1 0 0-2H7Zm0 4a1 1 0 1 0 0 2h5a1 1 0 1 0 0-2H7Z" />
        </svg>
      );
    default:
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
          <path
            fill="currentColor"
            d="M10.99 3.16A1 1 0 1 0 9 2.84L8.15 8H4a1 1 0 0 0 0 2h3.82l-.67 4H3a1 1 0 1 0 0 2h3.82l-.8 4.84a1 1 0 0 0 1.97.32L8.85 16h4.97l-.8 4.84a1 1 0 0 0 1.97.32l.86-5.16H20a1 1 0 1 0 0-2h-3.82l.67-4H21a1 1 0 1 0 0-2h-3.82l.8-4.84a1 1 0 1 0-1.97-.32L15.15 8h-4.97l.8-4.84ZM14.15 14l.67-4H9.85l-.67 4h4.97Z"
          />
        </svg>
      );
  }
}

export function MicOff({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Tắt mic">
      <path fill="currentColor" d="M2.7 21.7a1 1 0 0 1-1.4-1.4l18-18a1 1 0 1 1 1.4 1.4l-18 18ZM12 2a4 4 0 0 1 4 4v3.2l-7.5 7.5A4 4 0 0 1 8 11V6a4 4 0 0 1 4-4Zm6.5 10.2 1.6-1.6c.2.7-.1 1.4-.1 1.4a8 8 0 0 1-7 6.9V21h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3v-2.1a8 8 0 0 1-2.3-.7l1.5-1.5a6 6 0 0 0 8.3-4.5Z" />
    </svg>
  );
}

export function Headphones({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Tắt tiếng">
      <path fill="currentColor" d="M12 3a9 9 0 0 0-9 9v7a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2H5a7 7 0 0 1 14 0h-1a2 2 0 0 0-2 2v4c0 1.1.9 2 2 2h1a2 2 0 0 0 2-2v-7a9 9 0 0 0-9-9Z" />
      <path stroke="#f23f43" strokeWidth="2.5" d="M3 3l18 18" />
    </svg>
  );
}

export function memberVoiceIcons(m: DiscordMember) {
  return (
    <>
      {m.streaming && <span className="live-badge">LIVE</span>}
      {m.selfDeaf ? (
        <span className="muted-icon">
          <Headphones />
        </span>
      ) : m.selfMute ? (
        <span className="muted-icon">
          <MicOff />
        </span>
      ) : null}
    </>
  );
}
