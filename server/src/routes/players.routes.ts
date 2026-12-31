import { Router, type Request } from 'express';
import type { Prisma, User } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { ApiError } from '../lib/errors';
import { generateTempPassword, hashPassword } from '../lib/password';
import { requireAuth, currentUser } from '../middleware/auth';
import { actorIn, currentGroup, requireAdmin, withGroup } from '../middleware/group';
import { asyncHandler, validateBody } from '../middleware/validate';
import { sensitiveLimiter } from '../middleware/rateLimit';
import { createPlayerSchema, resetPasswordSchema, updatePlayerSchema } from '../types/schemas';
import { logChange } from '../services/change.service';
import { isDeletedAccount, notDeletedAccount } from '../services/account.service';
import { activeMember, endMembership, lockGroup } from '../services/group.service';
import { emptyToNull, pickAvatarColor, serializeUser, USERNAME_TAKEN } from '../services/user.service';
import { getPlayerHistory, getLeaderboard, summarise } from '../services/stats.service';

export const playersRouter = Router();

playersRouter.use(requireAuth, withGroup);

const memberInclude = (groupId: string) =>
  ({
    user: {
      include: {
        memberships: {
          where: { leftAt: null, groupId: { not: groupId } },
          select: { id: true },
          take: 1,
        },
      },
    },
  }) satisfies Prisma.MembershipInclude;

type Member = Prisma.MembershipGetPayload<{ include: ReturnType<typeof memberInclude> }>;

/**
 * Whether this group's admins may rename somebody or reset their password.
 *
 * An account opens every group its owner is in, and anybody can be an admin of
 * a group they made up. So admins look after the logins they handed out, and
 * only while those are used nowhere else; other people run their own.
 */
function isManagedHere({ groupId, user }: Member): boolean {
  return user.managedByGroupId === groupId && !user.isSuperAdmin && user.memberships.length === 0;
}

function assertCanManageAccount(req: Request, member: Member): void {
  if (isDeletedAccount(member.user)) throw ApiError.conflict('That account has been deleted.');
  if (currentUser(req).isSuperAdmin || isManagedHere(member)) return;
  throw ApiError.forbidden(
    `${member.user.displayName} looks after their own account. Only they or a SuperAdmin can change that.`,
  );
}

function serializeMember(member: Member) {
  return { ...serializeUser(member.user, member), canManageAccount: isManagedHere(member) };
}

/** Somebody who is in this group, or was: nobody else can be looked up from it. */
async function findMember(req: Request): Promise<Member> {
  const groupId = currentGroup(req).id;
  const member = await prisma.membership.findUnique({
    where: { groupId_userId: { groupId, userId: String(req.params.id) } },
    include: memberInclude(groupId),
  });
  if (!member) throw ApiError.notFound('No such player.');
  return member;
}

/**
 * What an edit actually changed, one line each. Contact details are named but
 * not quoted: the log is about who did what, not a second copy of the roster.
 */
function describeAccountChanges(before: User, after: User): string[] {
  const lines: string[] = [];
  if (before.displayName !== after.displayName) {
    lines.push(`Renamed ${before.displayName} to ${after.displayName}`);
  }
  if (before.phone !== after.phone) lines.push(`Changed ${after.displayName}'s mobile number`);
  if (before.email !== after.email) lines.push(`Changed ${after.displayName}'s email`);
  return lines;
}

/** Everyone in the group can see its roster - that's the point of the shared ledger. */
playersRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const groupId = currentGroup(req).id;
    const members = await prisma.membership.findMany({
      where: { groupId, ...(req.query.includeInactive === 'true' ? { user: notDeletedAccount } : activeMember) },
      include: memberInclude(groupId),
      orderBy: { user: { displayName: 'asc' } },
    });
    const players = members.map(serializeMember);
    res.json({
      players: [
        ...players.filter((player) => player.isActive),
        ...players.filter((player) => !player.isActive),
      ],
    });
  }),
);

/** Roster ranked by lifetime net. */
playersRouter.get(
  '/leaderboard',
  asyncHandler(async (req, res) => {
    res.json({ leaderboard: await getLeaderboard(currentGroup(req).id) });
  }),
);

playersRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const member = await findMember(req);
    const history = await getPlayerHistory(member.userId, member.groupId);
    res.json({ player: serializeMember(member), stats: summarise(history), history });
  }),
);

playersRouter.get(
  '/:id/history',
  asyncHandler(async (req, res) => {
    const member = await findMember(req);
    const history = await getPlayerHistory(member.userId, member.groupId);
    res.json({ history, stats: summarise(history) });
  }),
);

/** Add somebody new to the group. Creates their login at the same time. */
playersRouter.post(
  '/',
  requireAdmin,
  validateBody(createPlayerSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as {
      username: string;
      displayName: string;
      email?: string;
      phone?: string;
      password?: string;
      role?: 'ADMIN' | 'PLAYER';
      avatarColor?: string;
    };

    const groupId = currentGroup(req).id;
    const role = body.role ?? 'PLAYER';
    const username = body.username.toLowerCase();
    const existing = await prisma.user.findUnique({ where: { username } });
    if (existing) throw ApiError.conflict(USERNAME_TAKEN);

    // No password given means "hand them a temporary one" - returned once here
    // so the admin can pass it on, and flagged so they must change it.
    const tempPassword = body.password ? null : generateTempPassword();
    const password = body.password ?? tempPassword ?? generateTempPassword();

    const passwordHash = await hashPassword(password);
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          username,
          displayName: body.displayName,
          email: emptyToNull(body.email) ?? null,
          phone: emptyToNull(body.phone) ?? null,
          passwordHash,
          mustChangePassword: tempPassword !== null,
          avatarColor: body.avatarColor ?? pickAvatarColor(username),
          managedByGroupId: groupId,
          memberships: { create: { groupId, role } },
        },
      });
      await logChange(
        tx,
        actorIn(req),
        `Added ${created.displayName} to the roster${role === 'ADMIN' ? ' as an admin' : ''}`,
      );
      return created;
    });

    res.status(201).json({
      player: serializeUser(user, { role, leftAt: null }),
      temporaryPassword: tempPassword,
    });
  }),
);

/**
 * Changing somebody's place in the group, or their details.
 *
 * isActive here means being in the group: false takes them out of it and true
 * puts them back. Switching an account off altogether is a SuperAdmin's job.
 */
playersRouter.patch(
  '/:id',
  requireAdmin,
  validateBody(updatePlayerSchema),
  asyncHandler(async (req, res) => {
    const me = currentUser(req);
    const member = await findMember(req);
    const { groupId, userId } = member;
    const body = req.body as {
      displayName?: string;
      email?: string;
      phone?: string;
      role?: 'ADMIN' | 'PLAYER';
      isActive?: boolean;
      avatarColor?: string;
    };
    const { role, isActive, ...details } = body;
    const editsAccount = Object.values(details).some((value) => value !== undefined);

    if (editsAccount && userId !== me.id) assertCanManageAccount(req, member);
    if (userId === me.id && role === 'PLAYER') {
      throw ApiError.badRequest('You cannot remove your own admin access.');
    }
    if (userId === me.id && isActive === false) {
      throw ApiError.badRequest('To go yourself, leave the group instead.');
    }
    if (isActive && !member.user.isActive) {
      throw ApiError.conflict('Their account is switched off. Ask a SuperAdmin to switch it on.');
    }
    if (isActive && member.leftAt && !me.isSuperAdmin && !isManagedHere(member)) {
      throw ApiError.conflict(
        `${member.user.displayName} looks after their own account. Invite them back instead.`,
      );
    }

    await prisma.$transaction(async (tx) => {
      const actor = actorIn(req);
      await lockGroup(tx, groupId);

      if (editsAccount) {
        const updated = await tx.user.update({
          where: { id: userId },
          data: {
            displayName: details.displayName,
            email: emptyToNull(details.email),
            phone: emptyToNull(details.phone),
            avatarColor: details.avatarColor,
          },
        });
        for (const summary of describeAccountChanges(member.user, updated)) {
          await logChange(tx, actor, summary);
        }
      }
      const name = details.displayName ?? member.user.displayName;

      if (isActive && member.leftAt) {
        await tx.membership.update({
          where: { id: member.id },
          data: { leftAt: null, joinedAt: new Date() },
        });
        await logChange(tx, actor, `Brought ${name} back into the group`);
      }

      if (role && role !== member.role && (isActive || !member.leftAt)) {
        if (role === 'PLAYER') {
          const others = await tx.membership.count({
            where: { groupId, role: 'ADMIN', id: { not: member.id }, ...activeMember },
          });
          if (others === 0) throw ApiError.badRequest('There has to be at least one active admin.');
        }
        await tx.membership.update({ where: { id: member.id }, data: { role } });
        await logChange(
          tx,
          actor,
          role === 'ADMIN' ? `Made ${name} an admin` : `Removed ${name}'s admin access`,
        );
      }

      if (isActive === false && !member.leftAt) {
        await endMembership(tx, actor, userId, `Removed ${name} from the group`);
      }
    });
    res.json({ player: serializeMember(await findMember(req)) });
  }),
);

/** Admin password reset. Returns the new password once, to read out to them. */
playersRouter.post(
  '/:id/reset-password',
  requireAdmin,
  sensitiveLimiter,
  validateBody(resetPasswordSchema),
  asyncHandler(async (req, res) => {
    const member = await findMember(req);
    assertCanManageAccount(req, member);
    const body = req.body as { newPassword?: string };

    const newPassword = body.newPassword ?? generateTempPassword();
    const passwordHash = await hashPassword(newPassword);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: member.userId },
        data: {
          passwordHash,
          mustChangePassword: !body.newPassword,
          tokenVersion: { increment: 1 },
        },
      });
      await logChange(tx, actorIn(req), `Reset ${member.user.displayName}'s password`);
    });

    res.json({ player: serializeMember(await findMember(req)), password: newPassword });
  }),
);

/**
 * Taking somebody off the roster. Anyone who has played keeps their nights on
 * the books. A login this group handed out that was never used for anything is
 * deleted outright, which frees up a mistyped username.
 */
playersRouter.delete(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const member = await findMember(req);
    const { groupId, userId } = member;
    const name = member.user.displayName;
    if (userId === currentUser(req).id) {
      throw ApiError.badRequest('To go yourself, leave the group instead.');
    }

    const deleted = await prisma.$transaction(async (tx) => {
      await lockGroup(tx, groupId);
      const used = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { _count: { select: { gameEntries: true, createdGames: true, memberships: true } } },
      });
      const { gameEntries, createdGames, memberships } = used._count;
      if (!isManagedHere(member) || gameEntries + createdGames > 0 || memberships > 1) {
        await endMembership(tx, actorIn(req), userId, `Removed ${name} from the group`);
        return false;
      }
      await tx.user.delete({ where: { id: userId } });
      await logChange(tx, actorIn(req), `Deleted ${name}, who had never played`);
      return true;
    });

    if (deleted) {
      res.json({ deleted: true });
      return;
    }
    res.json({
      player: serializeMember(await findMember(req)),
      deactivated: true,
      message: `${name} is out of the group. Any nights they played stay on the books.`,
    });
  }),
);
