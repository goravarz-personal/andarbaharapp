import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';

/**
 * Copies of the whole database, kept beside it in schemas of their own.
 *
 * They are for undoing a change to the app or a bad mistake, not for losing the
 * database itself: that is what the host's own history is for. They live there
 * because it is the one place the server can always write to, and because they
 * hold phone numbers and password hashes, which should not travel.
 */

export type BackupReason = 'deploy' | 'daily' | 'undo' | 'restore';

/** How many to keep. Daily ones must not push out the ones from deploys. */
const KEEP_DAILY = 7;
const KEEP_OTHER = 10;
const DAY = 24 * 60 * 60 * 1000;

type Tx = Prisma.TransactionClient;
const id = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Copying is quick, but a hosted database can be slow to answer. */
const PATIENT = { timeout: 120_000, maxWait: 30_000 };

export async function ensureBackupTables(): Promise<void> {
  await prisma.$executeRaw`CREATE SCHEMA IF NOT EXISTS backups`;
  await prisma.$executeRaw`
    CREATE TABLE IF NOT EXISTS backups.log (
      name TEXT PRIMARY KEY,
      at TIMESTAMPTZ NOT NULL DEFAULT now(),
      reason TEXT NOT NULL,
      version TEXT,
      migrations TEXT[] NOT NULL,
      "restoredAt" TIMESTAMPTZ
    )`;
  // How to undo each migration, kept here because the version of the app that
  // needs it is the one from before it was written.
  await prisma.$executeRaw`
    CREATE TABLE IF NOT EXISTS backups.undo (migration TEXT PRIMARY KEY, sql TEXT NOT NULL)`;
}

export async function appliedMigrations(tx: Tx = prisma): Promise<string[]> {
  const [found] = await tx.$queryRaw<Array<{ there: boolean }>>`
    SELECT to_regclass('_prisma_migrations') IS NOT NULL AS there`;
  if (!found?.there) return [];
  const rows = await tx.$queryRaw<Array<{ migration_name: string }>>`
    SELECT migration_name FROM _prisma_migrations
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
    ORDER BY migration_name`;
  return rows.map((row) => row.migration_name);
}

async function tablesIn(tx: Tx, schema: string): Promise<string[]> {
  const rows = await tx.$queryRaw<Array<{ table_name: string }>>`
    SELECT table_name::text FROM information_schema.tables
    WHERE table_schema = ${schema} AND table_type = 'BASE TABLE' ORDER BY table_name`;
  return rows.map((row) => row.table_name);
}

const mainSchema = async (tx: Tx) =>
  (await tx.$queryRaw<Array<{ name: string }>>`SELECT current_schema()::text AS name`)[0]!.name;

/** One at a time, whichever server is asking. */
const lock = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(7243901)`;

/** Copies every table, all as of the same moment. */
export async function takeBackup(
  reason: BackupReason,
  version?: string,
  /** One that is about to be put back, so must not be cleared out. */
  needed?: string,
): Promise<string> {
  const stamp = new Date().toISOString().replace(/\D/g, '');
  const name = `backup_${stamp}_${reason}`;
  await prisma.$transaction(
    async (tx) => {
      const main = await mainSchema(tx);
      await tx.$executeRawUnsafe(`CREATE SCHEMA ${id(name)}`);
      for (const table of await tablesIn(tx, main)) {
        await tx.$executeRawUnsafe(
          `CREATE TABLE ${id(name)}.${id(table)} AS TABLE ${id(main)}.${id(table)}`,
        );
      }
      const migrations = await appliedMigrations(tx);
      await tx.$executeRaw`
        INSERT INTO backups.log (name, reason, version, migrations)
        VALUES (${name}, ${reason}, ${version ?? null}, ${migrations})`;
    },
    { ...PATIENT, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
  await dropOldBackups(needed);
  return name;
}

async function dropOldBackups(needed = ''): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lock(tx);
    const old = await tx.$queryRaw<Array<{ name: string }>>`
      SELECT name FROM (
        SELECT name, reason, row_number() OVER (PARTITION BY reason = 'daily' ORDER BY at DESC) AS place
        FROM backups.log
      ) ranked
      WHERE place > CASE WHEN reason = 'daily' THEN ${KEEP_DAILY}::int ELSE ${KEEP_OTHER}::int END
        AND name <> ${needed}`;
    for (const { name } of old) {
      await tx.$executeRawUnsafe(`DROP SCHEMA IF EXISTS ${id(name)} CASCADE`);
      await tx.$executeRaw`DELETE FROM backups.log WHERE name = ${name}`;
    }
  }, PATIENT);
}

/** Takes the daily one if there has been none of any kind for a day. */
export async function backUpIfDue(version?: string): Promise<string | null> {
  const [last] = await prisma.$queryRaw<Array<{ at: Date }>>`
    SELECT at FROM backups.log ORDER BY at DESC LIMIT 1`;
  if (last && Date.now() - last.at.getTime() < DAY) return null;
  return takeBackup('daily', version);
}

/**
 * Puts everything back to how it was in a backup, replacing what is there now.
 * Only onto the same shape of database it was taken from; undo any migration
 * since then first. Returns false if this backup was already put back.
 */
export async function restoreBackup(name: string, version?: string): Promise<boolean> {
  const [backup] = await prisma.$queryRaw<
    Array<{ migrations: string[]; restoredAt: Date | null }>
  >`SELECT migrations, "restoredAt" FROM backups.log WHERE name = ${name}`;
  if (!backup) throw new Error(`There is no backup called ${name}.`);
  if (backup.restoredAt) return false;
  if ((await appliedMigrations()).join() !== backup.migrations.join()) {
    throw new Error(`${name} is from a different version of the database, so it was not restored.`);
  }

  await takeBackup('restore', version, name);
  await prisma.$transaction(async (tx) => {
    const main = await mainSchema(tx);
    const tables = await parentsFirst(tx, await tablesIn(tx, main));
    await tx.$executeRawUnsafe(
      `TRUNCATE ${tables.map((table) => `${id(main)}.${id(table)}`).join(', ')}`,
    );
    for (const table of tables) {
      const columns = await tx.$queryRaw<Array<{ column_name: string }>>`
        SELECT column_name::text FROM information_schema.columns
        WHERE table_schema = ${name} AND table_name = ${table}`;
      const list = columns.map((column) => id(column.column_name)).join(', ');
      await tx.$executeRawUnsafe(
        `INSERT INTO ${id(main)}.${id(table)} (${list}) SELECT ${list} FROM ${id(name)}.${id(table)}`,
      );
    }
    await tx.$executeRaw`UPDATE backups.log SET "restoredAt" = now() WHERE name = ${name}`;
  }, PATIENT);
  return true;
}

/** Orders tables so that nothing is filled in before what it points at. */
async function parentsFirst(tx: Tx, tables: string[]): Promise<string[]> {
  const links = await tx.$queryRaw<Array<{ child: string; parent: string }>>`
    SELECT c.relname::text AS child, p.relname::text AS parent
    FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid
    JOIN pg_class p ON p.oid = k.confrelid
    WHERE k.contype = 'f' AND c.relnamespace = current_schema()::regnamespace AND c.oid <> p.oid`;
  const ordered: string[] = [];
  let waiting = tables;
  while (waiting.length > 0) {
    const ready = waiting.filter(
      (table) => !links.some((link) => link.child === table && waiting.includes(link.parent)),
    );
    if (ready.length === 0) throw new Error(`Tables point at each other: ${waiting.join(', ')}.`);
    ordered.push(...ready);
    waiting = waiting.filter((table) => !ready.includes(table));
  }
  return ordered;
}

export async function saveUndo(migration: string, sql: string): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO backups.undo (migration, sql) VALUES (${migration}, ${sql})
    ON CONFLICT (migration) DO UPDATE SET sql = EXCLUDED.sql`;
}

export async function findUndo(migration: string): Promise<string | null> {
  const [row] = await prisma.$queryRaw<Array<{ sql: string }>>`
    SELECT sql FROM backups.undo WHERE migration = ${migration}`;
  return row?.sql ?? null;
}

/** Newest first. */
export async function listBackups() {
  return prisma.$queryRaw<Array<{ name: string; version: string | null; at: Date }>>`
    SELECT name, version, at FROM backups.log ORDER BY at DESC`;
}
