import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { ApiError } from '../lib/errors';
import type { Role } from '../types/enums';
import { currentUser, type AuthUser } from './auth';

/** The group a request is about, and what whoever sent it may do there. */
export interface GroupContext {
  id: string;
  name: string;
  /** ADMIN for a SuperAdmin whatever their own place in the group is. */
  role: Role;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      group?: GroupContext;
    }
  }
}

/**
 * Looks a group up on somebody's behalf. A group they are not in and a group
 * that does not exist get the same answer, so nobody can go fishing for them.
 */
export async function groupFor(
  user: AuthUser,
  groupId: string,
  missing = 'You are not in that group.',
): Promise<GroupContext> {
  const group = await prisma.group.findUnique({
    where: { id: groupId },
    include: { memberships: { where: { userId: user.id, leftAt: null } } },
  });
  const membership = group?.memberships[0];
  if (!group || (!membership && !user.isSuperAdmin)) throw ApiError.notFound(missing);
  return {
    id: group.id,
    name: group.name,
    role: user.isSuperAdmin || membership?.role === 'ADMIN' ? 'ADMIN' : 'PLAYER',
  };
}

/**
 * Reads the X-Group-Id header. Without one it is the group they joined first,
 * which is what versions of the app from before there were groups rely on.
 */
export async function withGroup(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const user = currentUser(req);
    let groupId = req.get('x-group-id');
    if (!groupId) {
      const first = await prisma.membership.findFirst({
        where: { userId: user.id, leftAt: null },
        orderBy: { joinedAt: 'asc' },
      });
      if (!first) throw new ApiError(409, 'You are not in a group yet.', 'no_group');
      groupId = first.groupId;
    }
    req.group = await groupFor(user, groupId);
    next();
  } catch (error) {
    next(error);
  }
}

export function currentGroup(req: Request): GroupContext {
  if (!req.group) throw ApiError.notFound('You are not in that group.');
  return req.group;
}

/** Whoever is making a change, and the group whose log it belongs in. */
export function actorIn(req: Request): { id: string; displayName: string; groupId: string } {
  const { id, displayName } = currentUser(req);
  return { id, displayName, groupId: currentGroup(req).id };
}

/** Admins of the group in question only. Must run after the group is known. */
export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (req.group?.role !== 'ADMIN') {
    next(ApiError.forbidden('Only an admin can do that.'));
    return;
  }
  next();
}
