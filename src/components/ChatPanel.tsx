"use client";

import { asset } from "@/lib/site";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { DiscordChannel } from "@/lib/discord/types";
import type { ChatMessage, RtUser } from "@/lib/realtime/types";
import Markdown, { mentionsMe } from "./Markdown";
import type { RealtimeApi } from "./useRealtime";
import { ChannelIcon } from "./ui";

const QUICK = ["👍", "❤️", "😂", "😮", "😢", "🎉", "🔥", "👀"];
const EMOJI = ["😀", "😁", "😂", "🤣", "😊", "😍", "😎", "🤔", "😴", "😭", "😡", "👍", "👎", "👏", "🙏", "💪", "🎉", "🔥", "❤️", "💯", "✅", "❌", "👀", "🚀", "🎮", "🏆", "☕", "🍕"];
const MAX = 2000;

function time(ts: number) {
  const d = new Date(ts);
  const today = new Date();
  const hm = d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === today.toDateString() ? `Hôm nay lúc ${hm}` : `${d.toLocaleDateString("vi-VN")} ${hm}`;
}

function CharAvatar({ user, size = 40 }: { user: RtUser; size?: number }) {
  return (
    <span className="chat-avatar" style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={asset(`/assets/characters/char_${user.char}.png`)} alt="" width={size - 8} height={size - 8} />
    </span>
  );
}

function readImage(file: File): Promise<{ name: string; dataUrl: string } | null> {
  return new Promise((resolve) => {
    if (!file.type.startsWith("image/") || file.size > 1.5 * 1024 * 1024) return resolve(null);
    const r = new FileReader();
    r.onload = () => resolve({ name: file.name, dataUrl: String(r.result) });
    r.onerror = () => resolve(null);
    r.readAsDataURL(file);
  });
}

export default function ChatPanel({
  channel,
  rt,
  memberNames,
  onClose,
}: {
  channel: DiscordChannel;
  rt: RealtimeApi;
  memberNames: string[];
  onClose: () => void;
}) {
  const chat = rt.chats[channel.id];
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [files, setFiles] = useState<{ name: string; dataUrl: string }[]>([]);
  const [view, setView] = useState<"chat" | "pins" | "search">("chat");
  const [query, setQuery] = useState("");
  const [picker, setPicker] = useState<string | null>(null); // message id or "input"
  const [warn, setWarn] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastTyping = useRef(0);
  const stick = useRef(true);
  const prevHeight = useRef(0);

  const me = rt.user;
  const rules = rt.rules(channel.id);
  const block = rt.sendBlock(channel.id);
  const names = useMemo(() => [...new Set([...memberNames, ...[...rt.peers.values()].map((p) => p.user.name), me.name])], [memberNames, rt.peers, me.name]);

  useEffect(() => {
    rt.loadHistory(channel.id);
    setReplyTo(null);
    setEditing(null);
    setText("");
    setView("chat");
    stick.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel.id, rt.status]);

  const messages = chat?.messages ?? [];
  useEffect(() => {
    rt.markRead(channel.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel.id, messages.length]);

  // keep scrolled to bottom on new messages, keep position when older ones load
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (stick.current) el.scrollTop = el.scrollHeight;
    else if (prevHeight.current && el.scrollHeight > prevHeight.current && el.scrollTop < 50) el.scrollTop += el.scrollHeight - prevHeight.current;
    prevHeight.current = el.scrollHeight;
  }, [messages, view]);

  const typingNames = (rt.typing[channel.id] ?? []).filter((t) => t.until > Date.now() && t.name !== me.name).map((t) => t.name);

  const mention = /@([\p{L}\p{N}_.-]*)$/u.exec(text);
  const mentionList = mention ? names.filter((n) => n.toLowerCase().startsWith(mention[1].toLowerCase())).slice(0, 6) : [];

  const submit = () => {
    const content = text.trim();
    if (editing) {
      if (content) rt.client?.send({ t: "chat.edit", channelId: channel.id, id: editing.id, content });
      setEditing(null);
      setText("");
      return;
    }
    if (!content && !files.length) return;
    if (content.length > MAX) return setWarn(`Tin nhắn dài quá ${MAX} ký tự`);
    rt.send(channel.id, content, { replyTo: replyTo?.id, attachments: files });
    setText("");
    setFiles([]);
    setReplyTo(null);
    stick.current = true;
  };

  const addFiles = async (list: FileList | File[]) => {
    if (!rt.can("ATTACH_FILES")) return setWarn("New Member chưa gửi được ảnh. Ở lại thêm chút để lên Member nhé.");
    const read = await Promise.all([...list].slice(0, 4).map(readImage));
    const ok = read.filter((x): x is { name: string; dataUrl: string } => !!x);
    if (ok.length < read.length) setWarn("Chỉ nhận ảnh dưới 1.5 MB");
    setFiles((f) => [...f, ...ok].slice(0, 4));
  };

  const shown =
    view === "pins"
      ? messages.filter((m) => m.pinned)
      : view === "search" && query.trim()
        ? messages.filter((m) => m.content.toLowerCase().includes(query.toLowerCase()) || m.author.name.toLowerCase().includes(query.toLowerCase()))
        : messages;

  return (
    <aside className="chat-panel" onDragOver={(e) => e.preventDefault()} onDrop={(e) => (e.preventDefault(), addFiles(e.dataTransfer.files))}>
      <header className="chat-head">
        <span className="channel-icon">
          <ChannelIcon kind={channel.kind} />
        </span>
        <strong>{channel.name}</strong>
        {channel.topic && <span className="chat-topic">{channel.topic}</span>}
        <span className="chat-head-spacer" />
        {rules.slowmode ? <span className="chat-flag" title="Chế độ chậm">🐢 {rules.slowmode}s</span> : null}
        {rules.locked && <span className="chat-flag" title="Kênh bị khoá">🔒</span>}
        {rules.readOnly && <span className="chat-flag" title="Chỉ đọc">📢</span>}
        {rules.staffOnly && <span className="chat-flag staff" title="Chỉ đội STAFF thấy kênh này">🛡 STAFF</span>}
        <button className={view === "pins" ? "on" : ""} title="Tin đã ghim" onClick={() => setView(view === "pins" ? "chat" : "pins")}>
          📌
        </button>
        <button className={view === "search" ? "on" : ""} title="Tìm trong kênh" onClick={() => setView(view === "search" ? "chat" : "search")}>
          🔍
        </button>
        <button title="Đóng" onClick={onClose}>
          ✕
        </button>
      </header>
      {view === "search" && (
        <input className="chat-search" autoFocus placeholder="Tìm tin nhắn hoặc người gửi…" value={query} onChange={(e) => setQuery(e.target.value)} />
      )}
      {view === "pins" && <div className="chat-banner">Tin nhắn đã ghim ({shown.length})</div>}
      {rt.status !== "open" && <div className="chat-banner warn">Đang kết nối lại máy chủ chat…</div>}

      <div
        className="chat-list"
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
      >
        {chat?.more && view === "chat" && (
          <button className="chat-more" onClick={() => rt.loadHistory(channel.id, true)}>
            Tải tin nhắn cũ hơn
          </button>
        )}
        {view === "chat" && chat?.loaded && !chat.more && (
          <div className="chat-welcome">
            <div className="chat-welcome-icon">
              <ChannelIcon kind={channel.kind} />
            </div>
            <h3>Chào mừng đến với #{channel.name}!</h3>
            <p>Đây là khởi đầu của kênh #{channel.name}.</p>
          </div>
        )}
        {!chat?.loaded && <div className="muted small chat-loading">Đang tải…</div>}
        {shown.map((m, i) => {
          const prev = shown[i - 1];
          const grouped = !!prev && prev.author.id === m.author.id && m.createdAt - prev.createdAt < 5 * 60_000 && !m.replyTo && view === "chat";
          const mine = m.author.id === me.id;
          const pinged = !mine && mentionsMe(m.content, me.name);
          return (
            <div key={m.id} className={`msg ${grouped ? "grouped" : ""} ${pinged ? "pinged" : ""} ${editing?.id === m.id ? "editing" : ""}`}>
              {m.replyTo && (
                <div className="msg-reply">
                  ↱ <strong>@{m.replyTo.authorName}</strong> {m.replyTo.excerpt}
                </div>
              )}
              {!grouped ? <CharAvatar user={m.author} /> : <span className="msg-time-side">{new Date(m.createdAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</span>}
              <div className="msg-body">
                {!grouped && (
                  <div className="msg-head">
                    <span className="msg-author" style={m.author.color ? { color: m.author.color } : undefined}>
                      {m.author.name}
                    </span>
                    <TierBadge user={m.author} />
                    <span className="msg-time">{time(m.createdAt)}</span>
                    {m.pinned && <span className="msg-pin">📌</span>}
                  </div>
                )}
                {m.content && (
                  <div className="msg-content">
                    <Markdown text={m.content} names={names} />
                    {m.editedAt && <span className="msg-edited"> (đã chỉnh sửa)</span>}
                  </div>
                )}
                {m.attachments?.map((a, j) => (
                  <a key={j} href={a.dataUrl} target="_blank" rel="noreferrer" className="msg-img">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={a.dataUrl} alt={a.name} />
                  </a>
                ))}
                {Object.keys(m.reactions).length > 0 && (
                  <div className="reactions">
                    {Object.entries(m.reactions).map(([e, ids]) => (
                      <button
                        key={e}
                        className={ids.includes(me.id) ? "on" : ""}
                        onClick={() => rt.client?.send({ t: "chat.react", channelId: channel.id, id: m.id, emoji: e })}
                      >
                        {e} {ids.length}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="msg-actions">
                {QUICK.slice(0, 3).map((e) => (
                  <button key={e} title={`Thả ${e}`} onClick={() => rt.client?.send({ t: "chat.react", channelId: channel.id, id: m.id, emoji: e })}>
                    {e}
                  </button>
                ))}
                <button title="Thêm biểu cảm" onClick={() => setPicker(picker === m.id ? null : m.id)}>
                  😀
                </button>
                <button title="Trả lời" onClick={() => (setReplyTo(m), inputRef.current?.focus())}>
                  ↩
                </button>
                {mine && (
                  <button title="Sửa" onClick={() => (setEditing(m), setText(m.content), inputRef.current?.focus())}>
                    ✏️
                  </button>
                )}
                {rt.can("PIN_MESSAGES") && (
                  <button title={m.pinned ? "Bỏ ghim" : "Ghim"} onClick={() => rt.client?.send({ t: "chat.pin", channelId: channel.id, id: m.id })}>
                    📌
                  </button>
                )}
                {(mine || rt.can("MANAGE_MESSAGES")) && (
                  <button title="Xoá" className="danger" onClick={() => rt.client?.send({ t: "chat.delete", channelId: channel.id, id: m.id })}>
                    🗑
                  </button>
                )}
                {picker === m.id && (
                  <div className="emoji-grid">
                    {EMOJI.map((e) => (
                      <button
                        key={e}
                        onClick={() => {
                          rt.client?.send({ t: "chat.react", channelId: channel.id, id: m.id, emoji: e });
                          setPicker(null);
                        }}
                      >
                        {e}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {block ? (
        <div className="chat-compose blocked">{block}</div>
      ) : (
      <div className="chat-compose">
        {replyTo && (
          <div className="compose-bar">
            Đang trả lời <strong>@{replyTo.author.name}</strong>
            <button onClick={() => setReplyTo(null)}>✕</button>
          </div>
        )}
        {editing && (
          <div className="compose-bar">
            Đang sửa tin nhắn · Esc để huỷ
            <button onClick={() => (setEditing(null), setText(""))}>✕</button>
          </div>
        )}
        {files.length > 0 && (
          <div className="compose-files">
            {files.map((f, i) => (
              <span key={i}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={f.dataUrl} alt="" />
                <button onClick={() => setFiles(files.filter((_, j) => j !== i))}>✕</button>
              </span>
            ))}
          </div>
        )}
        {mentionList.length > 0 && (
          <ul className="mention-list">
            {mentionList.map((n) => (
              <li key={n} onMouseDown={(e) => (e.preventDefault(), setText(text.replace(/@[\p{L}\p{N}_.-]*$/u, `@${n} `)))}>
                @{n}
              </li>
            ))}
          </ul>
        )}
        <div className="compose-box">
          {rt.can("ATTACH_FILES") ? (
            <label className="compose-attach" title="Gửi ảnh">
              +
              <input type="file" accept="image/*" multiple onChange={(e) => e.target.files && addFiles(e.target.files)} />
            </label>
          ) : (
            <span className="compose-attach off" title="New Member chưa gửi được ảnh">
              +
            </span>
          )}
          <textarea
            ref={inputRef}
            rows={1}
            value={text}
            placeholder={`Nhắn #${channel.name}`}
            onPaste={(e) => {
              const imgs = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
              if (imgs.length) {
                e.preventDefault();
                addFiles(imgs);
              }
            }}
            onChange={(e) => {
              setText(e.target.value);
              if (Date.now() - lastTyping.current > 3000 && e.target.value) {
                lastTyping.current = Date.now();
                rt.client?.send({ t: "typing", channelId: channel.id });
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (mentionList.length && mention) setText(text.replace(/@[\p{L}\p{N}_.-]*$/u, `@${mentionList[0]} `));
                else submit();
              } else if (e.key === "Escape") {
                setEditing(null);
                setReplyTo(null);
                if (editing) setText("");
              } else if (e.key === "ArrowUp" && !text) {
                const last = [...messages].reverse().find((m) => m.author.id === me.id);
                if (last) {
                  e.preventDefault();
                  setEditing(last);
                  setText(last.content);
                }
              }
            }}
          />
          <button className="compose-emoji" title="Biểu cảm" onClick={() => setPicker(picker === "input" ? null : "input")}>
            😀
          </button>
          {picker === "input" && (
            <div className="emoji-grid input">
              {EMOJI.map((e) => (
                <button
                  key={e}
                  onClick={() => {
                    setText((t) => t + e);
                    setPicker(null);
                    inputRef.current?.focus();
                  }}
                >
                  {e}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="compose-foot">
          <span className="typing">{typingNames.length ? `${typingNames.slice(0, 3).join(", ")} đang gõ…` : ""}</span>
          {warn ? (
            <span className="error" onAnimationEnd={() => setWarn(null)}>
              {warn}
            </span>
          ) : (
            text.length > MAX - 200 && <span className={text.length > MAX ? "error" : "muted"}>{MAX - text.length}</span>
          )}
        </div>
      </div>
      )}
    </aside>
  );
}

export function TierBadge({ user }: { user: RtUser }) {
  if (!user.tier || user.tier === "USER") return user.roles?.includes("verified-dev") ? <span className="tier-badge dev" title="Verified Dev">✔</span> : null;
  return (
    <span className={`tier-badge ${user.tier.toLowerCase()}`} title={user.topRole}>
      {user.tier === "ADMIN" ? "👑" : "🛡"} {user.topRole}
    </span>
  );
}
