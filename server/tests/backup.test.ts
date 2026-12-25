import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { makeUser, resetDb } from './helpers';
import { prisma } from '../src/lib/prisma';
import {
  backUpIfDue,
  ensureBackupTables,
  listBackups,
  restoreBackup,
  takeBackup,
} from '../src/services/backup.service';

async function clearBackups() {
  await ensureBackupTables();
  for (const { name } of await listBackups()) {
    await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${name}" CASCADE`);
  }
  await prisma.$executeRaw`DELETE FROM backups.log`;
}

beforeEach(async () => {
  await resetDb();
  await clearBackups();
});
afterAll(clearBackups);

describe('backups', () => {
  it('put everything back the way it was, once', async () => {
    const ravi = await makeUser('ravi');
    const before = await prisma.user.findMany();
    const name = await takeBackup('deploy');

    await prisma.user.update({ where: { id: ravi.id }, data: { displayName: 'Changed' } });
    await makeUser('meera');
    expect(await restoreBackup(name)).toBe(true);
    expect(await prisma.user.findMany()).toEqual(before);

    // Left switched on, it does not wipe out what has happened since.
    await makeUser('arjun');
    expect(await restoreBackup(name)).toBe(false);
    expect(await prisma.user.count()).toBe(2);
    // And what the restore replaced was kept too.
    expect((await listBackups()).some((backup) => backup.name.endsWith('_restore'))).toBe(true);
  });

  it('will not go into a database of a different shape', async () => {
    const name = await takeBackup('deploy');
    await prisma.$executeRaw`UPDATE backups.log SET migrations = ARRAY['something_else']`;
    await expect(restoreBackup(name)).rejects.toThrow(/different version/);
    await expect(restoreBackup('backup_nope')).rejects.toThrow(/no backup/);
  });

  it('are taken daily, and the old ones cleared out without touching the rest', async () => {
    const deploy = await takeBackup('deploy');
    expect(await backUpIfDue()).toBeNull();
    for (let day = 0; day < 9; day += 1) {
      await prisma.$executeRaw`UPDATE backups.log SET at = at - interval '25 hours'`;
      expect(await backUpIfDue()).toMatch(/_daily$/);
    }
    const names = (await listBackups()).map((backup) => backup.name);
    expect(names).toHaveLength(8);
    expect(names).toContain(deploy);
    const [schemas] = await prisma.$queryRaw<Array<{ count: number }>>`
      SELECT COUNT(*)::int AS count FROM pg_namespace WHERE nspname ~ '^backup_'`;
    expect(schemas?.count).toBe(8);
  });
});
