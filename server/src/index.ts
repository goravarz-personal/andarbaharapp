import { createApp } from './app';
import { env } from './lib/env';
import { backUpIfDue, ensureBackupTables } from './services/backup.service';
import { disconnectPrisma } from './lib/prisma';
import { checkDatabase, ensureAdminExists } from './bootstrap';

const HOUR = 60 * 60 * 1000;

/** A daily backup. Missing one is worth a line in the log, not the server. */
async function dailyBackup(): Promise<void> {
  try {
    const name = await backUpIfDue(process.env.RENDER_GIT_COMMIT);
    if (name) console.log(`Backed up as ${name}.`);
  } catch (error) {
    console.error('The daily backup failed:', error instanceof Error ? error.message : error);
  }
}

async function main(): Promise<void> {
  await checkDatabase();
  await ensureAdminExists();

  const app = createApp();

  // Hosts hand the port over in an environment variable and expect the process
  // to listen on every interface, not just loopback.
  const server = app.listen(env.port, '0.0.0.0', () => {
    console.log(`AndarBahar API listening on port ${env.port} (${env.nodeEnv})`);
  });

  // Checked every hour, and on starting: a server on a free plan sleeps
  // through most of the day, but nothing changes while it does.
  await ensureBackupTables();
  void dailyBackup();
  setInterval(() => void dailyBackup(), HOUR);

  async function shutdown(signal: string): Promise<void> {
    console.log(`\n${signal} received, shutting down.`);
    server.close();
    await disconnectPrisma();
    process.exit(0);
  }

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch(async (error) => {
  console.error('Failed to start:', error instanceof Error ? error.message : error);
  await disconnectPrisma().catch(() => undefined);
  process.exit(1);
});
