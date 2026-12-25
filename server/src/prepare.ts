/**
 * Gets the database ready for this version of the app, before it starts.
 *
 *  1. Going back a version: a migration this version does not have is undone,
 *     using the script the newer version left behind for the purpose.
 *  2. RESTORE_BACKUP, if set, puts that backup back. Once: leaving it set does
 *     not do it again.
 *  3. A version the database has not seen before gets a backup first.
 *
 * If a backup or an undo fails, this fails, and the new version does not start.
 * A restore that cannot be done changes nothing, so the app starts without it.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { prisma } from './lib/prisma';
import {
  appliedMigrations,
  ensureBackupTables,
  findUndo,
  listBackups,
  restoreBackup,
  saveUndo,
  takeBackup,
} from './services/backup.service';

const PRISMA_DIR = path.resolve(__dirname, '../prisma');
const version = process.env.RENDER_GIT_COMMIT;

const wanted = process.env.RESTORE_BACKUP;
const HOUR = 60 * 60 * 1000;

/**
 * A version that keeps failing to start is started again and again. It must not
 * fill the list with copies of the same thing and push out the older ones.
 */
async function justBackedUp(): Promise<boolean> {
  const [last] = await listBackups();
  return Boolean(
    version && last && last.version === version && Date.now() - last.at.getTime() < HOUR,
  );
}

function migrationsHere(): string[] {
  return fs
    .readdirSync(path.join(PRISMA_DIR, 'migrations'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

/** Prisma runs a whole script at once, which its client cannot. */
function runScript(sql: string): void {
  execFileSync(
    'npx',
    ['prisma', 'db', 'execute', '--stdin', '--schema', path.join(PRISMA_DIR, 'schema.prisma')],
    { input: sql, stdio: ['pipe', 'inherit', 'inherit'], cwd: path.dirname(PRISMA_DIR) },
  );
}

async function undoNewerMigrations(here: string[]): Promise<void> {
  const newer = (await appliedMigrations()).filter((name) => !here.includes(name)).reverse();
  if (newer.length === 0) return;

  const undos: Array<{ name: string; sql: string }> = [];
  for (const name of newer) {
    const sql = await findUndo(name);
    if (!sql) throw new Error(`The database has ${name}, and there is no script to undo it.`);
    undos.push({ name, sql });
  }

  if (!(await justBackedUp())) {
    console.log(`Backed up as ${await takeBackup('undo', version, wanted)}.`);
  }
  for (const { name, sql } of undos) {
    runScript(sql);
    if ((await appliedMigrations()).includes(name)) throw new Error(`Undoing ${name} did not work.`);
    console.log(`Undid ${name}, which is not in this version.`);
  }
}

async function main(): Promise<void> {
  await ensureBackupTables();
  const here = migrationsHere();
  await undoNewerMigrations(here);

  if (wanted) {
    try {
      const done = await restoreBackup(wanted, version);
      console.log(done ? `Restored ${wanted}.` : `${wanted} has already been restored.`);
    } catch (error) {
      console.error('NOT RESTORED:', error instanceof Error ? error.message : error);
    }
  }

  const applied = await appliedMigrations();
  const pending = here.some((name) => !applied.includes(name));
  const [last] = await listBackups();
  const newVersion = !last || (version && last.version !== version);
  // An empty database has nothing to lose.
  if (applied.length > 0 && (pending || newVersion) && !(await justBackedUp())) {
    console.log(`Backed up as ${await takeBackup('deploy', version)}.`);
  }

  const rollbacks = path.join(PRISMA_DIR, 'rollback');
  for (const file of fs.existsSync(rollbacks) ? fs.readdirSync(rollbacks) : []) {
    if (!file.endsWith('.sql')) continue;
    await saveUndo(path.basename(file, '.sql'), fs.readFileSync(path.join(rollbacks, file), 'utf8'));
  }

  console.log(`Backups: ${(await listBackups()).map(({ name }) => name).join(', ') || 'none yet'}`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error('Could not get the database ready:', error instanceof Error ? error.message : error);
    await prisma.$disconnect().catch(() => undefined);
    process.exit(1);
  });
