// Roles, tiers (ADMIN / MOD / USER) and permissions, modelled on a large community server (Brackeys).
// Permission names follow Discord's so they can later be synced with a real server.

export const P = {
  VIEW: "VIEW_CHANNEL",
  SEND: "SEND_MESSAGES",
  ATTACH: "ATTACH_FILES",
  LINKS: "EMBED_LINKS",
  REACT: "ADD_REACTIONS",
  THREADS: "CREATE_THREADS",
  CONNECT: "CONNECT",
  SPEAK: "SPEAK",
  VIDEO: "STREAM",
  PIN: "PIN_MESSAGES",
  MANAGE_THREADS: "MANAGE_THREADS",
  MANAGE_MESSAGES: "MANAGE_MESSAGES",
  MODERATE: "MODERATE_MEMBERS", // warn + timeout
  MUTE_MEMBERS: "MUTE_MEMBERS",
  KICK: "KICK_MEMBERS",
  BAN: "BAN_MEMBERS",
  TEMP_BAN: "TEMP_BAN",
  AUDIT: "VIEW_AUDIT_LOG",
  STAFF: "VIEW_STAFF",
  MODMAIL: "MODMAIL",
  ANNOUNCE: "MENTION_EVERYONE", // post in announcement channels, @everyone
  MANAGE_CHANNELS: "MANAGE_CHANNELS", // slowmode, lock
  MANAGE_ROLES: "MANAGE_ROLES", // assign USER-tier roles
  ADMIN: "ADMINISTRATOR",
};

const MEMBER_BASE = [P.VIEW, P.SEND, P.ATTACH, P.LINKS, P.REACT, P.THREADS, P.CONNECT, P.SPEAK, P.VIDEO];
const HELPER = [...MEMBER_BASE, P.PIN, P.MANAGE_THREADS, P.AUDIT, P.STAFF];
const MODERATOR = [...HELPER, P.MANAGE_MESSAGES, P.MODERATE, P.MUTE_MEMBERS, P.KICK, P.TEMP_BAN, P.MODMAIL, P.MANAGE_CHANNELS];
const SENIOR = [...MODERATOR, P.BAN, P.ANNOUNCE, P.MANAGE_ROLES];

/** Highest first. `tier` decides who may act on whom. */
export const ROLES = [
  { id: "owner", name: "Owner", tier: "ADMIN", color: "#f23f43", perms: [P.ADMIN] },
  { id: "admin", name: "Admin", tier: "ADMIN", color: "#f0883e", perms: [P.ADMIN] },
  { id: "senior-mod", name: "Senior Mod", tier: "MOD", color: "#a371f7", perms: SENIOR },
  { id: "moderator", name: "Moderator", tier: "MOD", color: "#3fb950", perms: MODERATOR },
  { id: "helper", name: "Helper", tier: "MOD", color: "#39c5cf", perms: HELPER },
  { id: "jam-host", name: "Jam Host", tier: "MOD", color: "#f2cc60", perms: [...MEMBER_BASE, P.PIN, P.ANNOUNCE, P.STAFF] },
  { id: "verified-dev", name: "Verified Dev", tier: "USER", color: "#58a6ff", perms: MEMBER_BASE },
  { id: "active", name: "Active Member", tier: "USER", color: "#9ecbff", perms: MEMBER_BASE },
  { id: "member", name: "Member", tier: "USER", color: null, perms: MEMBER_BASE },
  { id: "new", name: "New Member", tier: "USER", color: "#8b949e", perms: [P.VIEW, P.SEND, P.REACT, P.CONNECT, P.SPEAK] }, // no files, links, threads, camera until Member
  // self-assignable, no permissions of their own
  { id: "unity", name: "Unity", tier: "USER", color: null, perms: [], self: true },
  { id: "godot", name: "Godot", tier: "USER", color: null, perms: [], self: true },
  { id: "unreal", name: "Unreal", tier: "USER", color: null, perms: [], self: true },
  { id: "programmer", name: "Lập trình", tier: "USER", color: null, perms: [], self: true },
  { id: "artist", name: "Art", tier: "USER", color: null, perms: [], self: true },
  { id: "audio", name: "Audio", tier: "USER", color: null, perms: [], self: true },
  { id: "jam", name: "Jam Participant", tier: "USER", color: null, perms: [], self: true },
];

const BY_ID = new Map(ROLES.map((r, i) => [r.id, { ...r, position: ROLES.length - i }]));
export const ROLE_POS = Object.fromEntries([...BY_ID].map(([id, r]) => [id, r.position]));
export const TIER_RANK = { USER: 1, MOD: 2, ADMIN: 3 };

export const NEW_MEMBER_MINUTES = Number(process.env.NEW_MEMBER_MINUTES ?? 10);

/** Effective roles: stored ones + automatic New Member / Member by account age. */
export function effectiveRoles(stored = [], firstSeen = Date.now()) {
  const ids = stored.filter((r) => BY_ID.has(r));
  const ranked = ids.some((r) => !BY_ID.get(r).self && r !== "new");
  if (!ranked) ids.push(Date.now() - firstSeen >= NEW_MEMBER_MINUTES * 60_000 ? "member" : "new");
  return ids.sort((a, b) => BY_ID.get(b).position - BY_ID.get(a).position);
}

export function roleInfo(ids) {
  const roles = ids.map((r) => BY_ID.get(r)).filter(Boolean);
  const top = roles.find((r) => !r.self) ?? BY_ID.get("member");
  const colored = roles.find((r) => r.color);
  const perms = new Set(roles.flatMap((r) => r.perms));
  return {
    roles: roles.map((r) => r.id),
    tier: roles.reduce((t, r) => (TIER_RANK[r.tier] > TIER_RANK[t] ? r.tier : t), "USER"),
    topRole: top.name,
    position: top.position,
    color: colored?.color ?? null,
    perms,
  };
}

export function has(info, perm) {
  return info.perms.has(P.ADMIN) || info.perms.has(perm);
}

/** Can `actor` act on `target`? Must have a strictly higher top role, never on the owner. */
export function outranks(actor, target) {
  if (target.roles.includes("owner")) return false;
  if (actor.roles.includes("owner")) return true;
  return actor.position > target.position;
}

/** Which roles may `actor` give or take away? */
export function canAssign(actor, roleId) {
  const r = BY_ID.get(roleId);
  if (!r) return false;
  if (r.id === "owner") return false;
  if (r.self) return true;
  if (actor.perms.has(P.ADMIN)) return actor.roles.includes("owner") || r.id !== "admin";
  return actor.perms.has(P.MANAGE_ROLES) && r.tier === "USER";
}

/**
 * Channel rules, keyed by channel id, editable by ADMIN/MOD at runtime:
 *   staffOnly  - hidden unless VIEW_STAFF (the STAFF category)
 *   readOnly   - only ANNOUNCE can post (announcements, rules)
 *   locked     - only MANAGE_CHANNELS can post (a MOD "lock")
 *   slowmode   - seconds between messages for users below MOD
 *   minRole    - e.g. "verified-dev" for #tuyen-dung
 */
export function channelAllows(info, rules = {}, action) {
  if (rules.staffOnly && !has(info, P.STAFF)) return false;
  if (action === "view") return true;
  if (action === "send") {
    if (!has(info, P.SEND)) return false;
    if (rules.readOnly && !has(info, P.ANNOUNCE)) return false;
    if (rules.locked && !has(info, P.MANAGE_CHANNELS)) return false;
    if (rules.minRole && !info.roles.includes(rules.minRole) && TIER_RANK[info.tier] < TIER_RANK.MOD) return false;
    return true;
  }
  if (action === "voice") return has(info, P.CONNECT);
  return false;
}

export function publicRoles() {
  return ROLES.map(({ id, name, tier, color, self }) => ({ id, name, tier, color, self: !!self }));
}

/** Default rules for well-known channel kinds / names; ADMIN can change them. */
export function defaultChannelRules(channel, categoryName = "") {
  const n = (channel.name ?? "").toLowerCase();
  if (/staff|mod/i.test(categoryName)) return { staffOnly: true };
  if (channel.kind === "announcement" || /n[oộ]i-?quy|rules|th[oô]ng-?b[aá]o/.test(n)) return { readOnly: true };
  if (/^mod[-_ ]|staff/.test(n)) return { staffOnly: true };
  if (/tuy[eể]n|hiring/.test(n)) return { minRole: "verified-dev" };
  return {};
}
