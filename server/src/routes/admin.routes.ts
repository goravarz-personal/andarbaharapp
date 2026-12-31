import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { ApiError } from '../lib/errors';
import { generateTempPassword, hashPassword } from '../lib/password';
import { currentUser, requireAuth, requireSuperAdmin } from '../middleware/auth';
import { asyncHandler, validateBody } from '../middleware/validate';
import { updateAccountSchema } from '../types/schemas';
import { logChange } from '../services/change.service';
import { isDeletedAccount, notDeletedAccount } from '../services/account.service';
import { activeMember, ensureGroupHasAdmin, lockGroup } from '../services/group.service';

/**
 * Running the app as a whole. Inside a group a SuperAdmin uses the same routes
 * as its own admins; these are for what belongs to no one group.
 */
export const adminRouter = Router();

adminRouter.use(requireAuth, requireSuperAdmin);

/** More than anybody will scroll through; searching finds the rest. */
const MAX_ROWS = 100;

const accountInclude = {
  memberships: {
    where: { leftAt: null },
    include: { group: { select: { id: true, name: true } } },
    orderBy: { joinedAt: 'asc' },
  },
} satisfies Prisma.UserInclude;

function serializeAccount(user: Prisma.UserGetPayload<{ include: typeof accountInclude }>) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarColor: user.avatarColor,
    isActive: user.isActive,
    isSuperAdmin: user.isSuperAdmin,
    createdAt: user.createdAt.toISOString(),
    groups: user.memberships.map(({ group, role }) => ({ ...group, role })),
  };
}

const searchFor = (query: unknown) => (typeof query === 'string' ? query.trim() : '');

adminRouter.get(
  '/groups',
  asyncHandler(async (req, res) => {
    const contains = searchFor(req.query.q);
    const where: Prisma.GroupWhereInput = contains
      ? { name: { contains, mode: 'insensitive' } }
      : {};
    const [total, groups] = await Promise.all([
      prisma.group.count({ where }),
      prisma.group.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: MAX_ROWS,
        include: {
          memberships: {
            where: activeMember,
            select: { role: true, user: { select: { displayName: true } } },
          },
          _count: { select: { games: { where: { deletedAt: null } } } },
        },
      }),
    ]);
    res.json({
      total,
      groups: groups.map((group) => ({
        id: group.id,
        name: group.name,
        createdAt: group.createdAt.toISOString(),
        players: group.memberships.length,
        games: group._count.games,
        admins: group.memberships
          .filter((member) => member.role === 'ADMIN')
          .map((member) => member.user.displayName),
      })),
    });
  }),
);

adminRouter.get(
  '/users',
  asyncHandler(async (req, res) => {
    const contains = searchFor(req.query.q);
    const where: Prisma.UserWhereInput = contains
      ? {
          ...notDeletedAccount,
          OR: [
            { username: { contains, mode: 'insensitive' } },
            { displayName: { contains, mode: 'insensitive' } },
          ],
        }
      : notDeletedAccount;
    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: MAX_ROWS,
        include: accountInclude,
      }),
    ]);
    res.json({ total, users: users.map(serializeAccount) });
  }),
);

/** Switching an account off or on, and who else runs the app. */
adminRouter.patch(
  '/users/:id',
  validateBody(updateAccountSchema),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const me = currentUser(req);
    const body = req.body as { isActive?: boolean; isSuperAdmin?: boolean };

    // Whoever does this keeps their own access, so there is always a SuperAdmin.
    if (id === me.id) throw ApiError.badRequest('You cannot change your own SuperAdmin account.');
    const target = await prisma.user.findUnique({ where: { id }, include: accountInclude });
    if (!target || isDeletedAccount(target)) throw ApiError.notFound('No such account.');

    const user = await prisma.$transaction(async (tx) => {
      // Always in the same order, so two of these cannot wait on each other.
      const groupIds = target.memberships.map((membership) => membership.groupId).sort();
      for (const groupId of groupIds) await lockGroup(tx, groupId);

      const updated = await tx.user.update({
        where: { id },
        data: {
          ...body,
          // Switching an account off should close their app immediately.
          ...(body.isActive === false ? { tokenVersion: { increment: 1 } } : {}),
        },
        include: accountInclude,
      });
      if (updated.isActive !== target.isActive) {
        for (const groupId of groupIds) {
          const actor = { ...me, groupId };
          await logChange(
            tx,
            actor,
            `Switched ${target.displayName}'s account ${updated.isActive ? 'back on' : 'off'}`,
          );
          await ensureGroupHasAdmin(tx, actor);
        }
      }
      return updated;
    });
    res.json({ user: serializeAccount(user) });
  }),
);

/** For anybody who has forgotten theirs. Returns the new one once, to pass on. */
adminRouter.post(
  '/users/:id/reset-password',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const target = await prisma.user.findUnique({ where: { id }, include: accountInclude });
    if (!target || isDeletedAccount(target)) throw ApiError.notFound('No such account.');

    const password = generateTempPassword();
    const passwordHash = await hashPassword(password);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: { passwordHash, mustChangePassword: true, tokenVersion: { increment: 1 } },
      });
      for (const { groupId } of target.memberships) {
        await logChange(
          tx,
          { ...currentUser(req), groupId },
          `Reset ${target.displayName}'s password`,
        );
      }
    });
    res.json({ password });
  }),
);
