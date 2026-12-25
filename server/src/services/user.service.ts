import type { User } from '@prisma/client';

/**
 * The shape of a person as the app sees them - never includes the hash.
 *
 * Role and isActive are about one group: pass their place in it. Without one
 * they are a player with no particular powers, and only the account counts.
 */
export function serializeUser(user: User, seat?: { role: string; leftAt: Date | null } | null) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    email: user.email,
    phone: user.phone,
    role: seat?.role === 'ADMIN' ? ('ADMIN' as const) : ('PLAYER' as const),
    isSuperAdmin: user.isSuperAdmin,
    isActive: user.isActive && !seat?.leftAt,
    mustChangePassword: user.mustChangePassword,
    /**
     * Derived rather than stored: the app needs a number it can send a game
     * summary to, and the only thing that settles that is whether there is
     * one. A column would be a second answer to the same question.
     */
    mustAddPhone: user.phone === null || user.phone.trim() === '',
    avatarColor: user.avatarColor,
    createdAt: user.createdAt.toISOString(),
  };
}

export type PublicUser = ReturnType<typeof serializeUser>;

const PALETTE = [
  '#E4572E', '#17BEBB', '#FFC914', '#2E282A', '#76B041',
  '#8367C7', '#EF476F', '#118AB2', '#06D6A0', '#F78C6B',
];

/** Stable colour per player so avatars don't change between sessions. */
export function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  }
  return PALETTE[hash % PALETTE.length] ?? '#17BEBB';
}

/** Blank strings from form inputs should clear the column, not store "". */
export function emptyToNull(value: string | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** What an admin sees on adding somebody whose username exists already. */
export const USERNAME_TAKEN =
  'That username is already taken. If it is theirs, invite them to the group instead.';
