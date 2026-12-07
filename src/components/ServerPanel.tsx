"use client";

import { asset } from "@/lib/site";
import { useEffect, useMemo, useState } from "react";
import type { DiscordSnapshot } from "@/lib/discord/types";
import type { ChannelRules, RoleDef, Tier } from "@/lib/realtime/types";
import type { RealtimeApi } from "./useRealtime";
import { LAYOUT_LIST } from "@/game/layouts";
import { ChannelIcon } from "./ui";

type Tab = "me" | "members" | "channels" | "roles";

const TIER_LABEL: Record<Tier, string> = { ADMIN: "👑 ADMIN", MOD: "🛡 MOD", USER: "👤 USER" };

/** What each role can do, in plain words (mirrors realtime/roles.mjs). */
const ROLE_DESC: Record<string, string> = {
  owner: "Toàn quyền, không ai tác động được. Người đầu tiên nhập mã ADMIN.",
  admin: "Toàn quyền trừ cấp Admin khác. Chỉnh mọi cài đặt kênh.",
  "senior-mod": "Như Moderator + ban, @everyone, đăng kênh thông báo, cấp role USER.",
  moderator: "Xoá tin người khác, timeout, kick, slowmode, khoá kênh, ModMail.",
  helper: "Ghim tin, quản lý thread, xem khu STAFF và mod-log.",
  "jam-host": "Tổ chức game jam: ghim tin, đăng thông báo, xem khu STAFF.",
  "verified-dev": "Thành viên đã xác minh có sản phẩm. Được đăng #tuyển-dụng.",
  active: "Thành viên tích cực (cấp tay hoặc theo level sau này).",
  member: "Đầy đủ quyền thành viên: ảnh, link, thread, camera.",
  new: "Mới vào: chỉ chat chữ, reaction, nghe nói voice. Tự lên Member sau vài phút.",
};

export default function ServerPanel({ rt, snapshot, onClose }: { rt: RealtimeApi; snapshot: DiscordSnapshot; onClose: () => void }) {
  const staff = rt.self?.me.tier === "ADMIN" || rt.self?.me.tier === "MOD";
  const [tab, setTab] = useState<Tab>("me");
  const catalog = rt.self?.roleCatalog ?? [];

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal server-panel">
        <header className="sp-head">
          <strong>Server · vai trò và quyền</strong>
          <button onClick={onClose}>✕</button>
        </header>
        <nav className="sp-tabs">
          <button className={tab === "me" ? "on" : ""} onClick={() => setTab("me")}>
            Của tôi
          </button>
          {staff && (
            <button className={tab === "members" ? "on" : ""} onClick={() => setTab("members")}>
              Thành viên
            </button>
          )}
          {rt.can("MANAGE_CHANNELS") && (
            <button className={tab === "channels" ? "on" : ""} onClick={() => setTab("channels")}>
              Kênh
            </button>
          )}
          <button className={tab === "roles" ? "on" : ""} onClick={() => setTab("roles")}>
            Bảng role
          </button>
        </nav>
        <div className="sp-body">
          {tab === "me" && <MeTab rt={rt} catalog={catalog} />}
          {tab === "members" && <MembersTab rt={rt} catalog={catalog} />}
          {tab === "channels" && <ChannelsTab rt={rt} snapshot={snapshot} catalog={catalog} />}
          {tab === "roles" && <RolesTab catalog={catalog} />}
        </div>
        {rt.error && <div className="sp-msg error">{rt.error}</div>}
        {rt.notice && <div className="sp-msg">{rt.notice}</div>}
      </div>
    </div>
  );
}

function RoleChip({ role, on, onClick, disabled }: { role: RoleDef; on?: boolean; onClick?: () => void; disabled?: boolean }) {
  return (
    <button
      className={`role-chip ${on ? "on" : ""}`}
      style={{ ["--rc" as string]: role.color ?? "#99aab5" }}
      onClick={onClick}
      disabled={disabled || !onClick}
      title={ROLE_DESC[role.id] ?? role.name}
    >
      <i />
      {role.name}
    </button>
  );
}

function MeTab({ rt, catalog }: { rt: RealtimeApi; catalog: RoleDef[] }) {
  const me = rt.self?.me;
  const [key, setKey] = useState("");
  if (!me) return <p className="muted">Đang kết nối máy chủ…</p>;
  const mine = new Set(me.roles ?? []);
  return (
    <>
      <section>
        <h4>Bậc của bạn</h4>
        <div className="sp-tier">
          <span className={`tier-pill ${me.tier?.toLowerCase()}`}>{TIER_LABEL[me.tier ?? "USER"]}</span>
          <span>{me.topRole}</span>
        </div>
        <div className="role-list">
          {catalog
            .filter((r) => mine.has(r.id) && !r.self)
            .map((r) => (
              <RoleChip key={r.id} role={r} on />
            ))}
        </div>
      </section>
      <section>
        <h4>Tự chọn role (giống kênh #chọn-role)</h4>
        <p className="muted">Cho mọi người biết bạn dùng engine gì, làm mảng nào. Bấm để bật hoặc tắt.</p>
        <div className="role-list">
          {catalog
            .filter((r) => r.self)
            .map((r) => (
              <RoleChip key={r.id} role={r} on={mine.has(r.id)} onClick={() => rt.toggleRole(me.id, r.id, !mine.has(r.id))} />
            ))}
        </div>
      </section>
      {me.tier !== "ADMIN" && (
        <section>
          <h4>Nhận quyền ADMIN</h4>
          <p className="muted">Nhập ADMIN_KEY đặt trong .env.local của máy chủ. Người đầu tiên thành Owner, người sau thành Admin.</p>
          <form
            className="sp-row"
            onSubmit={(e) => {
              e.preventDefault();
              rt.claimAdmin(key);
              setKey("");
            }}
          >
            <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="ADMIN_KEY" autoComplete="off" />
            <button className="primary" disabled={!key}>
              Xác nhận
            </button>
          </form>
        </section>
      )}
    </>
  );
}

function MembersTab({ rt, catalog }: { rt: RealtimeApi; catalog: RoleDef[] }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    rt.requestMembers();
    const t = setInterval(rt.requestMembers, 15000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const list = rt.members.filter((m) => m.name.toLowerCase().includes(q.toLowerCase()));
  const ranked = catalog.filter((r) => !r.self);
  const canManage = rt.can("MANAGE_ROLES");
  return (
    <>
      <input className="sp-search" placeholder="Tìm thành viên…" value={q} onChange={(e) => setQ(e.target.value)} />
      {!canManage && <p className="muted">Bạn xem được danh sách. Cấp role cần Senior Mod trở lên.</p>}
      <ul className="sp-members">
        {list.map((m) => (
          <li key={m.id}>
            <div className="sp-member" onClick={() => setOpen(open === m.id ? null : m.id)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={asset(`/assets/characters/char_${m.char}.png`)} alt="" width={20} height={20} />
              <span className={`dot ${m.online ? "online" : "offline"}`} />
              <strong style={m.color ? { color: m.color } : undefined}>{m.name}</strong>
              <span className={`tier-pill ${m.tier.toLowerCase()}`}>{m.tier}</span>
              <span className="muted">{m.topRole}</span>
              <span className="sp-caret">{open === m.id ? "▾" : "▸"}</span>
            </div>
            {open === m.id && (
              <div className="role-list">
                {ranked.map((r) => {
                  const on = m.roles.includes(r.id);
                  return (
                    <RoleChip
                      key={r.id}
                      role={r}
                      on={on}
                      disabled={!canManage || r.id === "owner" || r.id === "new"}
                      onClick={() => rt.toggleRole(m.id, r.id, !on)}
                    />
                  );
                })}
              </div>
            )}
          </li>
        ))}
        {!list.length && <li className="muted">Chưa có ai.</li>}
      </ul>
    </>
  );
}

const SLOW = [0, 5, 10, 30, 60, 300, 900, 3600];

function ChannelsTab({ rt, snapshot, catalog }: { rt: RealtimeApi; snapshot: DiscordSnapshot; catalog: RoleDef[] }) {
  const admin = rt.can("ADMINISTRATOR");
  const [q, setQ] = useState("");
  const all = useMemo(() => snapshot.categories.flatMap((c) => c.channels.map((ch) => ({ ...ch, cat: c.name }))), [snapshot]);
  const channels = useMemo(() => {
    const k = q.trim().toLowerCase();
    const list = k ? all.filter((ch) => ch.name.toLowerCase().includes(k) || (ch.cat ?? "").toLowerCase().includes(k)) : all;
    return list.slice(0, 200); // 500+ channels: search narrows the list
  }, [all, q]);
  const set = (id: string, r: ChannelRules) => rt.setChannelRules(id, r);
  return (
    <>
      <p className="muted">
        MOD chỉnh được chế độ chậm và khoá kênh. ADMIN chỉnh thêm chỉ đọc, ẩn khỏi USER (chỉ STAFF thấy), role tối thiểu và bố cục phòng trên bản đồ.
      </p>
      <input className="sp-search" placeholder={`Tìm trong ${all.length} kênh…`} value={q} onChange={(e) => setQ(e.target.value)} />
      {channels.length === 200 && <p className="muted">Đang hiện 200 kênh đầu, gõ để lọc thêm.</p>}
      <div className="sp-table-wrap">
      <table className="sp-table">
        <thead>
          <tr>
            <th>Kênh</th>
            <th>Chậm</th>
            <th>Khoá</th>
            {admin && <th>Chỉ đọc</th>}
            {admin && <th>Chỉ STAFF</th>}
            {admin && <th>Role tối thiểu</th>}
            {admin && <th>Bố cục phòng</th>}
          </tr>
        </thead>
        <tbody>
          {channels.map((ch) => {
            const r = rt.rules(ch.id);
            const chat = ch.kind !== "voice" && ch.kind !== "stage";
            return (
              <tr key={ch.id}>
                <td>
                  <ChannelIcon kind={ch.kind} /> {ch.name}
                  <span className="muted"> · {ch.cat || "—"}</span>
                </td>
                {!chat && <td colSpan={admin ? 5 : 2} className="muted">Kênh thoại</td>}
                {chat && <td>
                  <select value={r.slowmode ?? 0} onChange={(e) => set(ch.id, { slowmode: Number(e.target.value) })}>
                    {SLOW.map((s) => (
                      <option key={s} value={s}>
                        {s === 0 ? "Tắt" : s < 60 ? `${s}s` : s < 3600 ? `${s / 60}p` : `${s / 3600}h`}
                      </option>
                    ))}
                  </select>
                </td>}
                {chat && <td>
                  <input type="checkbox" checked={!!r.locked} onChange={(e) => set(ch.id, { locked: e.target.checked })} />
                </td>}
                {chat && admin && (
                  <td>
                    <input type="checkbox" checked={!!r.readOnly} onChange={(e) => set(ch.id, { readOnly: e.target.checked })} />
                  </td>
                )}
                {chat && admin && (
                  <td>
                    <input type="checkbox" checked={!!r.staffOnly} onChange={(e) => set(ch.id, { staffOnly: e.target.checked })} />
                  </td>
                )}
                {chat && admin && (
                  <td>
                    <select value={r.minRole ?? ""} onChange={(e) => set(ch.id, { minRole: e.target.value })}>
                      <option value="">—</option>
                      {catalog
                        .filter((x) => x.tier === "USER" && !x.self)
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                          </option>
                        ))}
                    </select>
                  </td>
                )}
                {admin && (
                  <td>
                    <select value={r.layout ?? ""} onChange={(e) => set(ch.id, { layout: e.target.value })} title="Đổi cách bày trí phòng của kênh này trên bản đồ">
                      <option value="">Tự động</option>
                      {LAYOUT_LIST.map((l) => (
                        <option key={l.id} value={l.id} title={l.description}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </>
  );
}

function RolesTab({ catalog }: { catalog: RoleDef[] }) {
  const tiers: Tier[] = ["ADMIN", "MOD", "USER"];
  return (
    <>
      {tiers.map((t) => (
        <section key={t}>
          <h4>{TIER_LABEL[t]}</h4>
          <ul className="sp-roles">
            {catalog
              .filter((r) => r.tier === t && !r.self)
              .map((r) => (
                <li key={r.id}>
                  <RoleChip role={r} on />
                  <span>{ROLE_DESC[r.id]}</span>
                </li>
              ))}
          </ul>
        </section>
      ))}
      <section>
        <h4>Role tự chọn</h4>
        <div className="role-list">
          {catalog
            .filter((r) => r.self)
            .map((r) => (
              <RoleChip key={r.id} role={r} />
            ))}
        </div>
      </section>
    </>
  );
}
