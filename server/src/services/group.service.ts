import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { logChange } from './change.service';

type Actor = Parameters<typeof logChange>[1];

/** In the group now, with an account that still works. */
export const activeMember = {
  leftAt: null,
  user: { isActive: true },
} satisfies Prisma.MembershipWhereInput;

/** The groups somebody is in, in the order they joined them. */
export async function getMyGroups(userId: string) {
  const memberships = await prisma.membership.findMany({
    where: { userId, leftAt: null },
    include: { group: { select: { id: true, name: true } } },
    orderBy: { joinedAt: 'asc' },
  });
  return memberships.map(({ group, role }) => ({ ...group, role }));
}

export async function getMyInvitations(userId: string) {
  const invitations = await prisma.invitation.findMany({
    where: { userId },
    include: {
      group: { select: { id: true, name: true } },
      invitedBy: { select: { displayName: true } },
    },
    orderBy: { createdAt: 'desc' },
  });
  return invitations.map(({ id, group, invitedBy, createdAt }) => ({
    id,
    group,
    invitedBy: invitedBy.displayName,
    createdAt: createdAt.toISOString(),
  }));
}

/**
 * Holds everybody else off a group's membership until the transaction is done.
 * Without it, its last two admins leaving at the same moment would each see the
 * other still there, and nobody would take over.
 */
export async function lockGroup(tx: Prisma.TransactionClient, groupId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Group" WHERE "id" = ${groupId} FOR UPDATE`;
}

/**
 * Finds a group a new admin if it has been left without one: whoever has been
 * at the table on the most nights. A tie goes to whoever joined first. Call it
 * with the group locked, after any change that could have cost it an admin.
 */
export async function ensureGroupHasAdmin(
  tx: Prisma.TransactionClient,
  actor: Actor,
): Promise<{ id: string; displayName: string } | null> {
  const { groupId } = actor;
  const members = await tx.membership.findMany({
    where: { groupId, ...activeMember },
    include: { user: { select: { id: true, displayName: true } } },
    orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
  });
  if (members.length === 0 || members.some((member) => member.role === 'ADMIN')) return null;

  const seats = await tx.gamePlayer.groupBy({
    by: ['userId'],
    where: { game: { groupId, deletedAt: null } },
    _count: true,
  });
  const nights = new Map(seats.map((seat) => [seat.userId, seat._count]));
  const nightsOf = (member: (typeof members)[number]) => nights.get(member.userId) ?? 0;
  const next = members.reduce((best, member) => (nightsOf(member) > nightsOf(best) ? member : best));

  await tx.membership.update({ where: { id: next.id }, data: { role: 'ADMIN' } });
  await logChange(
    tx,
    actor,
    `${next.user.displayName} became the admin, having played the most nights`,
  );
  return next.user;
}

/**
 * Takes somebody out of a group, by their own choice or an admin's, and sees
 * to it that whoever is left has an admin. Their nights stay on the books.
 */
export async function endMembership(
  tx: Prisma.TransactionClient,
  actor: Actor,
  userId: string,
  summary: string,
) {
  const { groupId } = actor;
  await tx.membership.updateMany({
    where: { groupId, userId, leftAt: null },
    // Coming back later does not bring admin access back with it.
    data: { leftAt: new Date(), role: 'PLAYER' },
  });
  await logChange(tx, actor, summary);
  const newAdmin = await ensureGroupHasAdmin(tx, actor);

  // With nobody left, an old invitation would hand the whole ledger to whoever
  // got round to answering it.
  const left = await tx.membership.count({ where: { groupId, leftAt: null } });
  if (left === 0) await tx.invitation.deleteMany({ where: { groupId } });
  return newAdmin;
}
