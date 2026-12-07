"use client";

import { useMemo, useState } from "react";
import { useNow } from "./hooks";
import type { DiscordChannel, DiscordSnapshot } from "@/lib/discord/types";
import { dayLabel, groupByDay, relTime, statusOf, toSessions, type SessionStatus } from "@/lib/event/schedule";
import type { EventConfig } from "@/lib/event/types";

type Filter = "next" | "live" | "all";
const STATUS_TEXT: Record<SessionStatus, string> = { live: "Đang diễn ra", soon: "Sắp bắt đầu", upcoming: "", past: "Đã kết thúc" };

/** Searchable agenda grouped by day, built for 50-100 sessions. */
function Agenda({
  event,
  channels,
  currentChannelId,
  onGoChannel,
}: {
  event: EventConfig;
  channels: DiscordChannel[];
  currentChannelId: string | null;
  onGoChannel: (id: string) => void;
}) {
  const now = useNow();
  const [filter, setFilter] = useState<Filter>("next");
  const [tag, setTag] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const sessions = useMemo(() => toSessions(event.schedule), [event.schedule]);
  const tags = useMemo(() => [...new Set(sessions.map((s) => s.tag).filter(Boolean))] as string[], [sessions]);
  const chName = useMemo(() => new Map(channels.map((c) => [c.id, c.name])), [channels]);
  const liveCount = sessions.filter((s) => statusOf(s, now) === "live").length;

  const shown = useMemo(() => {
    const k = q.trim().toLowerCase();
    return sessions.filter((s) => {
      const st = statusOf(s, now);
      if (filter === "live" && st !== "live") return false;
      if (filter === "next" && st === "past") return false;
      if (tag && s.tag !== tag) return false;
      if (k && !`${s.title} ${s.host ?? ""} ${s.tag ?? ""} ${chName.get(s.channelId ?? "") ?? ""}`.toLowerCase().includes(k)) return false;
      return true;
    });
  }, [sessions, now, filter, tag, q, chName]);

  return (
    <section className="agenda-wrap">
      <h4>
        Lịch sự kiện <span className="muted">· {sessions.length} phiên</span>
      </h4>
      <input className="agenda-search" placeholder="Tìm phiên, diễn giả, phòng…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="chip-row">
        {(
          [
            ["next", "Sắp tới"],
            ["live", `🔴 Đang diễn ra${liveCount ? ` (${liveCount})` : ""}`],
            ["all", "Tất cả"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} className={filter === id ? "on" : ""} onClick={() => setFilter(id)}>
            {label}
          </button>
        ))}
        {tags.map((t) => (
          <button key={t} className={`tag ${tag === t ? "on" : ""}`} onClick={() => setTag(tag === t ? null : t)}>
            {t}
          </button>
        ))}
      </div>
      {!shown.length && <div className="muted small">Không có phiên nào khớp.</div>}
      {groupByDay(shown).map(([day, list]) => (
        <div key={day} className="agenda-day">
          <div className="agenda-day-head">{dayLabel(day)}</div>
          <ul className="agenda">
            {list.map((s) => {
              const st = statusOf(s, now);
              const room = s.channelId ? chName.get(s.channelId) : null;
              return (
                <li
                  key={s.key}
                  className={`st-${st} ${room ? "link" : ""} ${s.channelId && s.channelId === currentChannelId ? "here" : ""}`}
                  onClick={() => s.channelId && room && onGoChannel(s.channelId)}
                  title={s.description ?? (room ? `Đi tới ${room}` : undefined)}
                >
                  <span className="agenda-time">
                    {s.time}
                    {s.end && <span className="muted">–{s.end}</span>}
                  </span>
                  <span className="agenda-main">
                    <span className="agenda-title">{s.title}</span>
                    <span className="agenda-meta">
                      {st === "live" || st === "past" ? <span className={`badge ${st}`}>{STATUS_TEXT[st]}</span> : null}
                      {st === "soon" || st === "upcoming" ? (s.start - now < 24 * 3600_000 ? <span className={`badge ${st}`}>{relTime(s.start - now)}</span> : null) : null}
                      {s.tag && <span className="badge tag">{s.tag}</span>}
                      {s.host && <span className="muted">🎤 {s.host}</span>}
                    </span>
                  </span>
                  {room && <span className="agenda-room">{room} →</span>}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

interface Props {
  event: EventConfig | null;
  snapshot: DiscordSnapshot;
  tally: Record<string, Record<string, number>>;
  currentChannelId: string | null;
  onGoChannel: (id: string) => void;
  onVote: (awardId: string, channelId: string) => void;
  /** Awards and voting belong to the convention version. */
  showAwards?: boolean;
}

/** "Sự kiện" tab of the convention version: header, agenda, awards with live votes. */
export default function EventPanel({ event, snapshot, tally, currentChannelId, onGoChannel, onVote, showAwards = true }: Props) {
  const [awardId, setAwardId] = useState<string | null>(null);
  if (!event) return <div className="muted small">Đang tải sự kiện…</div>;

  const channels = snapshot.categories.flatMap((c) => c.channels);
  const booths = channels.filter((c) => c.kind === "text");
  const active = event.awards.find((a) => a.id === awardId) ?? event.awards[0];

  return (
    <div className="event-panel">
      <div className="event-hero">
        <div className="event-name">{event.name}</div>
        <div className="event-tag">{event.tagline}</div>
        <div className="event-dates">📅 {event.dates}</div>
      </div>

      <Agenda event={event} channels={channels} currentChannelId={currentChannelId} onGoChannel={onGoChannel} />

      {showAwards && active && (
        <>
          <h4>
            Bình chọn {event.votingOpen ? "" : "(đã đóng)"}
          </h4>
          <div className="award-tabs">
            {event.awards.map((a) => (
              <button key={a.id} className={a.id === active.id ? "on" : ""} onClick={() => setAwardId(a.id)}>
                🏆 {a.title}
              </button>
            ))}
          </div>
          <ul className="nominees">
            {(active.nominees.length ? booths.filter((b) => active.nominees.includes(b.id)) : booths)
              .map((b) => ({ b, n: tally[active.id]?.[b.id] ?? 0 }))
              .sort((x, y) => y.n - x.n)
              .map(({ b, n }, i) => (
                <li key={b.id} className={b.id === currentChannelId ? "here" : ""}>
                  <span className="rank">{i + 1}</span>
                  <span className="nominee-name" onClick={() => onGoChannel(b.id)} title="Đi tới booth">
                    🎮 {b.name}
                  </span>
                  <span className="votes">❤ {n}</span>
                  {event.votingOpen && (
                    <button onClick={() => onVote(active.id, b.id)} title="Mỗi người 1 phiếu cho mỗi hạng mục">
                      Bầu
                    </button>
                  )}
                </li>
              ))}
          </ul>
        </>
      )}
      <a className="admin-link" href="/admin">
        ⚙ Trang quản trị (ADMIN)
      </a>
    </div>
  );
}
