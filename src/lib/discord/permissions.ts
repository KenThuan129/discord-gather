/** Discord permission math (subset) used to know who can see a text channel. */

export const PERM = {
  ADMINISTRATOR: 1n << 3n,
  VIEW_CHANNEL: 1n << 10n,
  CONNECT: 1n << 20n,
} as const;

export interface RawRole {
  id: string;
  name: string;
  color: number;
  position: number;
  permissions: string;
  hoist?: boolean;
}

export interface RawOverwrite {
  id: string;
  /** 0 = role, 1 = member */
  type: 0 | 1;
  allow: string;
  deny: string;
}

export function basePermissions(guildId: string, ownerId: string, memberId: string, memberRoles: string[], roles: Map<string, RawRole>) {
  if (memberId === ownerId) return ~0n;
  let perms = BigInt(roles.get(guildId)?.permissions ?? "0"); // @everyone role id == guild id
  for (const r of memberRoles) perms |= BigInt(roles.get(r)?.permissions ?? "0");
  if (perms & PERM.ADMINISTRATOR) return ~0n;
  return perms;
}

/** Standard overwrite resolution order: @everyone, then roles (deny then allow), then member. */
export function channelPermissions(
  base: bigint,
  guildId: string,
  memberId: string,
  memberRoles: string[],
  overwrites: RawOverwrite[] = [],
) {
  if (base === ~0n) return base;
  let perms = base;
  const everyone = overwrites.find((o) => o.id === guildId);
  if (everyone) {
    perms &= ~BigInt(everyone.deny);
    perms |= BigInt(everyone.allow);
  }
  let allow = 0n;
  let deny = 0n;
  for (const o of overwrites) {
    if (o.type === 0 && memberRoles.includes(o.id)) {
      allow |= BigInt(o.allow);
      deny |= BigInt(o.deny);
    }
  }
  perms &= ~deny;
  perms |= allow;
  const own = overwrites.find((o) => o.type === 1 && o.id === memberId);
  if (own) {
    perms &= ~BigInt(own.deny);
    perms |= BigInt(own.allow);
  }
  return perms;
}
