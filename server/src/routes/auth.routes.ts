import { Router } from 'express';
import type { User } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { ApiError } from '../lib/errors';
import { signToken } from '../lib/jwt';
import { hashPassword, verifyPassword } from '../lib/password';
import { requireAuth, currentUser } from '../middleware/auth';
import { asyncHandler, validateBody } from '../middleware/validate';
import { loginLimiter, sensitiveLimiter, signupLimiter } from '../middleware/rateLimit';
import {
  changePasswordSchema,
  deleteAccountSchema,
  loginSchema,
  signupSchema,
  updateMeSchema,
} from '../types/schemas';
import { deleteAccount } from '../services/account.service';
import { emptyToNull, pickAvatarColor, serializeUser } from '../services/user.service';
import { getMyGroups } from '../services/group.service';
import { getOwnStats } from '../services/stats.service';

export const authRouter = Router();

/**
 * Whoever is signed in, and the groups they are in. Role is their role in the
 * first of those, which is the only one older versions of the app know about.
 */
async function whoAmI(user: User) {
  const groups = await getMyGroups(user.id);
  const role = user.isSuperAdmin ? 'ADMIN' : (groups[0]?.role ?? 'PLAYER');
  return { user: serializeUser(user, { role, leftAt: null }), groups };
}

const tokenFor = (user: User) => signToken({ sub: user.id, tokenVersion: user.tokenVersion });

/** Anybody can make an account. It is in no group until they start or join one. */
authRouter.post(
  '/signup',
  signupLimiter,
  validateBody(signupSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as {
      username: string;
      displayName: string;
      phone?: string;
      password: string;
    };
    const username = body.username.toLowerCase();
    const taken = await prisma.user.findUnique({ where: { username } });
    if (taken) {
      throw new ApiError(409, 'That username is already taken.', 'conflict', {
        username: 'Somebody has this one already.',
      });
    }

    const user = await prisma.user.create({
      data: {
        username,
        displayName: body.displayName,
        phone: emptyToNull(body.phone) ?? null,
        passwordHash: await hashPassword(body.password),
        avatarColor: pickAvatarColor(username),
      },
    });
    res.status(201).json({ token: tokenFor(user), ...(await whoAmI(user)) });
  }),
);

authRouter.post(
  '/login',
  loginLimiter,
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const { username, password } = req.body as { username: string; password: string };

    const user = await prisma.user.findUnique({
      where: { username: username.toLowerCase() },
    });

    // Same message either way - don't leak which usernames exist.
    const invalid = ApiError.unauthorized('Wrong username or password.');
    if (!user) throw invalid;
    if (!(await verifyPassword(password, user.passwordHash))) throw invalid;
    if (!user.isActive) throw ApiError.forbidden('This account has been deactivated. Ask whoever runs the app.');

    res.json({ token: tokenFor(user), ...(await whoAmI(user)) });
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const me = currentUser(req);
    const [user, stats] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: me.id } }),
      getOwnStats(me.id),
    ]);
    res.json({ ...(await whoAmI(user)), stats });
  }),
);

authRouter.patch(
  '/me',
  requireAuth,
  validateBody(updateMeSchema),
  asyncHandler(async (req, res) => {
    const me = currentUser(req);
    const body = req.body as {
      displayName?: string;
      email?: string;
      phone?: string;
      avatarColor?: string;
    };

    const user = await prisma.user.update({
      where: { id: me.id },
      data: {
        displayName: body.displayName,
        email: emptyToNull(body.email),
        phone: emptyToNull(body.phone),
        avatarColor: body.avatarColor,
      },
    });
    res.json(await whoAmI(user));
  }),
);

authRouter.post(
  '/change-password',
  requireAuth,
  sensitiveLimiter,
  validateBody(changePasswordSchema),
  asyncHandler(async (req, res) => {
    const me = currentUser(req);
    const { currentPassword, newPassword } = req.body as {
      currentPassword: string;
      newPassword: string;
    };

    const user = await prisma.user.findUniqueOrThrow({ where: { id: me.id } });
    if (!(await verifyPassword(currentPassword, user.passwordHash))) {
      throw ApiError.badRequest('Your current password is not right.');
    }

    const updated = await prisma.user.update({
      where: { id: me.id },
      data: {
        passwordHash: await hashPassword(newPassword),
        mustChangePassword: false,
        // Retire tokens minted before the change, then hand back a fresh one so
        // the person changing their own password stays signed in.
        tokenVersion: { increment: 1 },
      },
    });

    res.json({
      ...(await whoAmI(updated)),
      token: tokenFor(updated),
    });
  }),
);

/** Deleting your own account. Asks for the password again, as it cannot be undone. */
authRouter.post(
  '/delete-account',
  requireAuth,
  sensitiveLimiter,
  validateBody(deleteAccountSchema),
  asyncHandler(async (req, res) => {
    const me = currentUser(req);
    const { password } = req.body as { password: string };

    const user = await prisma.user.findUniqueOrThrow({ where: { id: me.id } });
    if (!(await verifyPassword(password, user.passwordHash))) {
      throw ApiError.badRequest('That password is not right.');
    }
    // Somebody has to be able to run the app.
    if (user.isSuperAdmin) {
      throw ApiError.conflict(
        'You run the whole app. Make somebody else a SuperAdmin, then ask them to remove that from you first.',
      );
    }
    await deleteAccount(me);
    res.json({ deleted: true });
  }),
);
