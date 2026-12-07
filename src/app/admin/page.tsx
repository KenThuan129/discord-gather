"use client";

import { useEffect, useState } from "react";
import type { DiscordSnapshot } from "@/lib/discord/types";
import { STATIC_DEMO } from "@/lib/site";
import { parseScheduleCsv } from "@/lib/event/schedule";
import { MAX_SCHEDULE, type EventConfig, type ScheduleItem } from "@/lib/event/types";

const KEY_STORE = "discord-gather:admin-key";

export default function AdminPage() {
  const [key, setKey] = useState("");
  const [event, setEvent] = useState<EventConfig | null>(null);
  const [snap, setSnap] = useState<DiscordSnapshot | null>(null);
  const [tally, setTally] = useState<Record<string, Record<string, number>>>({});
  const [resetVotes, setResetVotes] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [csv, setCsv] = useState("");

  useEffect(() => {
    if (STATIC_DEMO) return;
    setKey(sessionStorage.getItem(KEY_STORE) ?? "");
    fetch("/api/event").then((r) => r.json()).then(setEvent);
    fetch("/api/discord").then((r) => r.json()).then(setSnap);
    fetch("/api/event/vote").then((r) => r.json()).then(setTally);
  }, []);

  if (STATIC_DEMO)
    return (
      <div className="admin">
        <h1>Quản trị sự kiện</h1>
        <p className="muted">Bản demo trên GitHub Pages không có server nên không lưu được cấu hình. Chạy bản đầy đủ bằng `npm run dev` hoặc deploy lên một máy chủ Node.</p>
      </div>
    );
  if (!event) return <div className="admin">Đang tải…</div>;

  const channels = snap?.categories.flatMap((c) => c.channels) ?? [];
  const booths = channels.filter((c) => c.kind === "text");
  const update = (patch: Partial<EventConfig>) => setEvent({ ...event, ...patch });
  const chName = (id?: string | null) => channels.find((c) => c.id === id)?.name ?? id;

  const save = async () => {
    setSaving(true);
    setMsg(null);
    sessionStorage.setItem(KEY_STORE, key);
    const res = await fetch("/api/event", {
      method: "PUT",
      headers: { "Content-Type": "application/json", "x-admin-key": key },
      body: JSON.stringify({ ...event, resetVotes }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setMsg({ ok: false, text: data.error ?? `Lỗi ${res.status}` });
    setMsg({ ok: true, text: "Đã lưu. Trang chủ / sẽ hiện phiên bản bạn chọn." });
    if (resetVotes) setTally({});
    setResetVotes(false);
  };

  return (
    <div className="admin">
      <header>
        <h1>Quản trị sự kiện</h1>
        <p className="muted">Chọn phiên bản cho trang chủ và cấu hình Game Convention. Cần ADMIN_KEY trong .env.local.</p>
      </header>

      <section>
        <h2>Mã admin</h2>
        <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="ADMIN_KEY" />
      </section>

      <section>
        <h2>Phiên bản hiển thị ở trang chủ</h2>
        <div className="mode-pick">
          {(
            [
              ["office", "🏢 Văn phòng ảo", "Làm việc hằng ngày: bàn làm việc, phòng họp, pantry."],
              ["convention", "🎮 Game Convention", "Lễ hội game: booth trưng bày, phòng chơi thử, sân khấu trao giải, bình chọn."],
            ] as const
          ).map(([id, title, desc]) => (
            <label key={id} className={event.mode === id ? "picked" : ""}>
              <input type="radio" name="mode" checked={event.mode === id} onChange={() => update({ mode: id })} />
              <strong>{title}</strong>
              <span className="muted">{desc}</span>
              <a href={`/${id}`} target="_blank" rel="noreferrer">
                Xem thử ↗
              </a>
            </label>
          ))}
        </div>
      </section>

      <section>
        <h2>Thông tin sự kiện</h2>
        <div className="grid2">
          <label>
            Tên sự kiện
            <input value={event.name} onChange={(e) => update({ name: e.target.value })} />
          </label>
          <label>
            Thời gian
            <input value={event.dates} onChange={(e) => update({ dates: e.target.value })} />
          </label>
        </div>
        <label>
          Khẩu hiệu
          <input value={event.tagline} onChange={(e) => update({ tagline: e.target.value })} />
        </label>
        <label className="check">
          <input type="checkbox" checked={event.votingOpen} onChange={(e) => update({ votingOpen: e.target.checked })} />
          Mở cổng bình chọn
        </label>
      </section>

      <section>
        <h2>
          Lịch trình <span className="muted small">· {event.schedule.length}/{MAX_SCHEDULE} phiên</span>
        </h2>
        <p className="muted small">
          Phiên có phòng sẽ hiện nhãn 🔴 LIVE trên bản đồ khi đang diễn ra và báo cho mọi người lúc bắt đầu. Bỏ trống ngày nghĩa là diễn ra hằng ngày.
        </p>
        <datalist id="room-list">
          {channels.map((c) => (
            <option key={c.id} value={c.name} />
          ))}
        </datalist>
        <div className="sched-head">
          <span>Ngày</span>
          <span>Bắt đầu</span>
          <span>Kết thúc</span>
          <span>Tiêu đề</span>
          <span>Phòng</span>
          <span>Nhãn</span>
          <span>Diễn giả</span>
          <span />
        </div>
        {event.schedule.map((s, i) => {
          const set = (patch: Partial<ScheduleItem>) => update({ schedule: event.schedule.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
          return (
            <div className="sched-row" key={i}>
              <input type="date" value={s.date ?? ""} onChange={(e) => set({ date: e.target.value || undefined })} />
              <input className="time" placeholder="09:00" value={s.time} onChange={(e) => set({ time: e.target.value })} />
              <input className="time" placeholder="10:00" value={s.end ?? ""} onChange={(e) => set({ end: e.target.value || undefined })} />
              <input value={s.title} onChange={(e) => set({ title: e.target.value })} />
              <input
                list="room-list"
                placeholder="(không gắn phòng)"
                defaultValue={chName(s.channelId) ?? ""}
                key={s.channelId ?? "none"}
                onBlur={(e) => {
                  const v = e.target.value.trim().replace(/^[#🔊]\s*/u, "");
                  const ch = channels.find((c) => c.name === v || c.id === v);
                  set({ channelId: ch?.id ?? null });
                  if (v && !ch) e.target.value = "";
                }}
              />
              <input placeholder="Talk" value={s.tag ?? ""} onChange={(e) => set({ tag: e.target.value || undefined })} />
              <input value={s.host ?? ""} onChange={(e) => set({ host: e.target.value || undefined })} />
              <button onClick={() => update({ schedule: event.schedule.filter((_, j) => j !== i) })} title="Xoá">
                ✕
              </button>
            </div>
          );
        })}
        <div className="row">
          <button disabled={event.schedule.length >= MAX_SCHEDULE} onClick={() => update({ schedule: [...event.schedule, { time: "", title: "", channelId: null }] })}>
            + Thêm phiên
          </button>
          <button onClick={() => setCsvOpen((v) => !v)}>⇪ Nhập hàng loạt (CSV)</button>
          <button
            onClick={() =>
              update({ schedule: [...event.schedule].sort((a, b) => `${a.date ?? ""} ${a.time.padStart(5, "0")}`.localeCompare(`${b.date ?? ""} ${b.time.padStart(5, "0")}`)) })
            }
          >
            ↕ Sắp xếp theo giờ
          </button>
        </div>
        {csvOpen && (
          <div className="csv-box">
            <p className="muted small">
              Mỗi dòng một phiên: <code>ngày, bắt đầu, kết thúc, tiêu đề, phòng, nhãn, diễn giả</code>. Dán thẳng từ Google Sheets cũng được (cách nhau bằng tab).
              Phòng ghi id hoặc tên kênh.
            </p>
            <textarea rows={8} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={"2026-12-12, 09:00, 09:30, Khai mạc, townhall, Keynote, BTC\n2026-12-12, 10:00, 11:00, Làm game với Godot, workshop, Workshop, Minh"} />
            <div className="row">
              <button
                onClick={() => {
                  const r = parseScheduleCsv(csv, channels);
                  const merged = [...event.schedule, ...r.items].slice(0, MAX_SCHEDULE);
                  update({ schedule: merged });
                  setMsg({ ok: !r.errors.length, text: `Đã thêm ${r.items.length} phiên.${r.errors.length ? " " + r.errors.slice(0, 5).join(" · ") : ""}` });
                  if (!r.errors.length) setCsv("");
                }}
                disabled={!csv.trim()}
              >
                Thêm vào lịch
              </button>
            </div>
          </div>
        )}
      </section>

      <section>
        <h2>Hạng mục giải</h2>
        <p className="muted small">Mỗi kênh text là một booth game. Không chọn đề cử nào nghĩa là mọi booth đều được bình chọn.</p>
        {event.awards.map((a, i) => (
          <div className="award" key={a.id}>
            <div className="row">
              <input value={a.title} onChange={(e) => update({ awards: event.awards.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} />
              <button onClick={() => update({ awards: event.awards.filter((_, j) => j !== i) })}>✕</button>
            </div>
            <div className="chips">
              {booths.map((b) => {
                const on = a.nominees.includes(b.id);
                return (
                  <button
                    key={b.id}
                    className={on ? "on" : ""}
                    onClick={() =>
                      update({
                        awards: event.awards.map((x, j) =>
                          j === i ? { ...x, nominees: on ? x.nominees.filter((n) => n !== b.id) : [...x.nominees, b.id] } : x,
                        ),
                      })
                    }
                  >
                    🎮 {b.name} {tally[a.id]?.[b.id] ? `· ❤ ${tally[a.id][b.id]}` : ""}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <button onClick={() => update({ awards: [...event.awards, { id: `award-${Date.now()}`, title: "Hạng mục mới", nominees: [] }] })}>
          + Thêm hạng mục
        </button>
      </section>

      <section>
        <h2>Kết quả bình chọn</h2>
        {event.awards.map((a) => {
          const rows = Object.entries(tally[a.id] ?? {}).sort((x, y) => y[1] - x[1]);
          return (
            <div key={a.id} className="result">
              <strong>{a.title}</strong>
              {rows.length ? (
                <ol>
                  {rows.map(([ch, n]) => (
                    <li key={ch}>
                      {chName(ch)} · {n} phiếu
                    </li>
                  ))}
                </ol>
              ) : (
                <span className="muted small"> chưa có phiếu</span>
              )}
            </div>
          );
        })}
        <label className="check">
          <input type="checkbox" checked={resetVotes} onChange={(e) => setResetVotes(e.target.checked)} />
          Xoá toàn bộ phiếu khi lưu
        </label>
      </section>

      <footer>
        {msg && <span className={msg.ok ? "ok" : "error"}>{msg.text}</span>}
        <button className="primary" onClick={save} disabled={saving}>
          {saving ? "Đang lưu…" : "Lưu cấu hình"}
        </button>
      </footer>
    </div>
  );
}
