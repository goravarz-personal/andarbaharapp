import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { ApiError } from '../lib/errors';
import { currentUser, requireAuth } from '../middleware/auth';
import { actorIn, currentGroup, groupFor, requireAdmin } from '../middleware/group';
import { asyncHandler, validateBody } from '../middleware/validate';
import { sensitiveLimiter } from '../middleware/rateLimit';
import { groupSchema, inviteSchema } from '../types/schemas';
import { logChange } from '../services/change.service';
import {
  endMembership,
  ensureGroupHasAdmin,
  getMyGroups,
  getMyInvitations,
  lockGroup,
} from '../services/group.service';

export const groupsRouter = Router();
export const invitationsRouter = Router();

groupsRouter.use(requireAuth);
invitationsRouter.use(requireAuth);

groupsRouter.param('groupId', (req, _res, next, groupId: string) => {
  groupFor(currentUser(req), groupId).then((group) => {
    req.group = group;
    next();
  }, next);
});

/** The groups you are in, and any you have been asked to join. */
groupsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const { id } = currentUser(req);
    const [groups, invitations] = await Promise.all([getMyGroups(id), getMyInvitations(id)]);
    res.json({ groups, invitations });
  }),
);

/** Anybody can start a group. Whoever does is its admin. */
groupsRouter.post(
  '/',
  sensitiveLimiter,
  validateBody(groupSchema),
  asyncHandler(async (req, res) => {
    const me = currentUser(req);
    const { name } = req.body as { name: string };
    const group = await prisma.$transaction(async (tx) => {
      const created = await tx.group.create({
        data: { name, memberships: { create: { userId: me.id, role: 'ADMIN' } } },
      });
      await logChange(tx, { ...me, groupId: created.id }, `Started the group, ${name}`);
      return created;
    });
    res.status(201).json({ group: { id: group.id, name: group.name, role: 'ADMIN' } });
  }),
);

groupsRouter.patch(
  '/:groupId',
  requireAdmin,
  validateBody(groupSchema),
  asyncHandler(async (req, res) => {
    const { id, name: before, role } = currentGroup(req);
    const { name } = req.body as { name: string };
    await prisma.$transaction(async (tx) => {
      await tx.group.update({ where: { id }, data: { name } });
      if (before !== name) {
        await logChange(tx, actorIn(req), `Renamed the group from ${before} to ${name}`);
      }
    });
    res.json({ group: { id, name, role } });
  }),
);

/**
 * Leaving. If that leaves nobody in charge, whoever has played the most nights
 * takes over, and the answer says who.
 */
groupsRouter.post(
  '/:groupId/leave',
  asyncHandler(async (req, res) => {
    const me = currentUser(req);
    const { id: groupId } = currentGroup(req);
    const newAdmin = await prisma.$transaction(async (tx) => {
      await lockGroup(tx, groupId);
      const membership = await tx.membership.findFirst({
        where: { groupId, userId: me.id, leftAt: null },
      });
      if (!membership) throw ApiError.conflict('You are not in that group.');
      return endMembership(tx, actorIn(req), me.id, 'Left the group');
    });
    res.json({ left: true, newAdmin });
  }),
);

/** Who has been asked to join and has not answered yet. */
groupsRouter.get(
  '/:groupId/invitations',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const invitations = await prisma.invitation.findMany({
      where: { groupId: currentGroup(req).id },
      include: { user: { select: { username: true, displayName: true, avatarColor: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.json({
      invitations: invitations.map(({ id, user, createdAt }) => ({
        id,
        user,
        createdAt: createdAt.toISOString(),
      })),
    });
  }),
);

/**
 * Asks somebody who already has an account to join. It is up to them: being in
 * a group shows the others your number, so nobody is put in one unasked.
 */
groupsRouter.post(
  '/:groupId/invitations',
  requireAdmin,
  sensitiveLimiter,
  validateBody(inviteSchema),
  asyncHandler(async (req, res) => {
    const { id: groupId } = currentGroup(req);
    const username = (req.body as { username: string }).username.toLowerCase();

    const user = await prisma.user.findUnique({
      where: { username },
      include: { memberships: { where: { groupId, leftAt: null } } },
    });
    if (!user?.isActive) throw ApiError.notFound(`Nobody has the username ${username}.`);
    if (user.memberships.length > 0) {
      throw ApiError.conflict(`${user.displayName} is already in this group.`);
    }
    const asked = await prisma.invitation.count({ where: { groupId, userId: user.id } });
    if (asked > 0) throw ApiError.conflict(`${user.displayName} has already been invited.`);

    await prisma.$transaction(async (tx) => {
      await tx.invitation.create({
        data: { groupId, userId: user.id, invitedById: currentUser(req).id },
      });
      await logChange(tx, actorIn(req), `Invited ${user.displayName} to the group`);
    });
    res.status(201).json({ invited: { username, displayName: user.displayName } });
  }),
);

/** Taking an invitation back before it is answered. */
groupsRouter.delete(
  '/:groupId/invitations/:invitationId',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const id = String(req.params.invitationId);
    const invitation = await prisma.invitation.findFirst({
      where: { id, groupId: currentGroup(req).id },
      include: { user: { select: { displayName: true } } },
    });
    if (!invitation) throw ApiError.notFound('That invitation has already been answered.');
    await prisma.$transaction(async (tx) => {
      await tx.invitation.delete({ where: { id } });
      await logChange(tx, actorIn(req), `Took back ${invitation.user.displayName}'s invitation`);
    });
    res.json({ deleted: true });
  }),
);

const ANSWERED = 'That invitation is no longer open.';

invitationsRouter.post(
  '/:id/accept',
  asyncHandler(async (req, res) => {
    const me = currentUser(req);
    const invitation = await prisma.invitation.findFirst({
      where: { id: String(req.params.id), userId: me.id },
      include: { group: { select: { id: true, name: true } } },
    });
    if (!invitation) throw ApiError.notFound(ANSWERED);
    const { groupId, group } = invitation;

    await prisma.$transaction(async (tx) => {
      await lockGroup(tx, groupId);
      // Counted rather than assumed: it may have been taken back since.
      const { count } = await tx.invitation.deleteMany({ where: { id: invitation.id } });
      if (count === 0) throw ApiError.notFound(ANSWERED);
      await tx.membership.upsert({
        where: { groupId_userId: { groupId, userId: me.id } },
        create: { groupId, userId: me.id },
        update: { leftAt: null, joinedAt: new Date(), role: 'PLAYER' },
      });
      const actor = { ...me, groupId };
      await logChange(tx, actor, 'Joined the group');
      await ensureGroupHasAdmin(tx, actor);
    });
    res.json({ group });
  }),
);

invitationsRouter.post(
  '/:id/decline',
  asyncHandler(async (req, res) => {
    const { count } = await prisma.invitation.deleteMany({
      where: { id: String(req.params.id), userId: currentUser(req).id },
    });
    if (count === 0) throw ApiError.notFound(ANSWERED);
    res.json({ declined: true });
  }),
);
