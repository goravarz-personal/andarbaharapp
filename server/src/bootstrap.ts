import { prisma } from './lib/prisma';
import { env } from './lib/env';
import { hashPassword } from './lib/password';
import { pickAvatarColor } from './services/user.service';

/**
 * Runs once at startup.
 *
 * Hosted deployments have no convenient shell, so the very first boot has to
 * leave behind an account somebody can actually sign in with, and that account
 * runs the app: it is the SuperAdmin. An account that already exists never has
 * its password touched.
 */
export async function ensureAdminExists(): Promise<void> {
  const existing = await prisma.user.findUnique({
    where: { username: env.admin.username },
    select: { id: true },
  });

  if (existing) return ensureSuperAdminExists();
  // Whoever had that account has handed the job over and deleted it. Making it
  // again would let the old password back in.
  if ((await prisma.user.count({ where: { isSuperAdmin: true } })) > 0) return;

  const usingDefaultPassword = env.admin.password === 'admin123';

  await prisma.user.create({
    data: {
      username: env.admin.username,
      displayName: env.admin.displayName,
      passwordHash: await hashPassword(env.admin.password),
      isSuperAdmin: true,
      // A password that came from a default, rather than one the operator
      // chose, must not survive the first sign-in.
      mustChangePassword: usingDefaultPassword,
      avatarColor: pickAvatarColor(env.admin.username),
    },
  });

  console.log(`Created the admin account "${env.admin.username}".`);
  if (usingDefaultPassword) {
    console.warn(
      'WARNING: ADMIN_PASSWORD was not set, so the password is "admin123". ' +
        'Sign in now and change it - the app will insist.',
    );
  }
}

/**
 * Settles who the SuperAdmin is, once, for a database from before there was
 * one: the account named in ADMIN_USERNAME, or the longest-standing admin if
 * that one has been switched off. After that it is managed in the app.
 */
async function ensureSuperAdminExists(): Promise<void> {
  const already = await prisma.user.count({ where: { isSuperAdmin: true } });
  if (already > 0) return;

  const chosen =
    (await prisma.user.findFirst({ where: { username: env.admin.username, isActive: true } })) ??
    // Nothing has written this column since groups arrived, so it can only be
    // somebody who was an admin back when there was one group.
    (await prisma.user.findFirst({
      where: { role: 'ADMIN', isActive: true },
      orderBy: { createdAt: 'asc' },
    }));
  if (!chosen) {
    console.warn('WARNING: nobody is a SuperAdmin, and there is no active admin to make one.');
    return;
  }
  await prisma.user.update({ where: { id: chosen.id }, data: { isSuperAdmin: true } });
  console.log(`"${chosen.username}" is now the SuperAdmin.`);
}

/** Fails fast and loudly if the database is unreachable. */
export async function checkDatabase(): Promise<void> {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (error) {
    throw new Error(
      `Could not reach the database. Check DATABASE_URL is right and the database is awake.\n${String(error)}`,
    );
  }
}
