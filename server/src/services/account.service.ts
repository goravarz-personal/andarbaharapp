import { randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { hashPassword } from '../lib/password';
import { endMembership, lockGroup } from './group.service';

/**
 * How an account that was deleted is told apart. Nobody can sign up with one of
 * these: a colon is not allowed in a username.
 */
const DELETED_PREFIX = 'deleted:';

export const isDeletedAccount = (user: { username: string }): boolean =>
  user.username.startsWith(DELETED_PREFIX);

export const notDeletedAccount = {
  NOT: { username: { startsWith: DELETED_PREFIX } },
} satisfies Prisma.UserWhereInput;

/**
 * Deletes somebody's account, for good.
 *
 * The nights they played belong to everybody else at the table too, and the
 * sums would stop adding up without them. So if there are any, the seat stays
 * and everything that says whose it was goes. Otherwise the row goes as well.
 */
export async function deleteAccount(me: { id: string; displayName: string }): Promise<void> {
  // Hashed first: it is slow, and the groups are locked in there.
  const passwordHash = await hashPassword(randomBytes(32).toString('hex'));

  await prisma.$transaction(async (tx) => {
    const memberships = await tx.membership.findMany({
      where: { userId: me.id, leftAt: null },
      select: { groupId: true },
      // Always in the same order, so two of these cannot wait on each other.
      orderBy: { groupId: 'asc' },
    });
    for (const { groupId } of memberships) await lockGroup(tx, groupId);
    for (const { groupId } of memberships) {
      await endMembership(tx, { ...me, groupId }, me.id, 'Deleted their account');
    }

    const { _count } = await tx.user.findUniqueOrThrow({
      where: { id: me.id },
      select: {
        _count: {
          select: { gameEntries: true, createdGames: true, expensesPaid: true, expenseShares: true },
        },
      },
    });
    if (Object.values(_count).every((count) => count === 0)) {
      await tx.user.delete({ where: { id: me.id } });
      return;
    }

    await tx.invitation.deleteMany({ where: { OR: [{ userId: me.id }, { invitedById: me.id }] } });
    await tx.user.update({
      where: { id: me.id },
      data: {
        username: `${DELETED_PREFIX}${randomBytes(6).toString('hex')}`,
        displayName: 'Former player',
        email: null,
        phone: null,
        passwordHash,
        isActive: false,
        managedByGroupId: null,
        mustChangePassword: false,
        tokenVersion: { increment: 1 },
      },
    });
  });
}
