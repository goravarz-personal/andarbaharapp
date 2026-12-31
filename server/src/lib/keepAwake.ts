/**
 * Render's free plan puts a server to sleep after 15 minutes without a visitor
 * and takes about a minute to wake it, so the server visits itself. It has to
 * use its public address: only traffic that comes in through Render counts.
 *
 * Three visits fit in the 15 minutes, so one that fails does not matter. The
 * health check does not touch the database, which is left to sleep: that wakes
 * in well under a second.
 */
const EVERY_MS = 5 * 60 * 1000;
const GIVE_UP_AFTER_MS = 30 * 1000;

/** Does nothing without an address. Render sets RENDER_EXTERNAL_URL itself. */
export function keepAwake(publicUrl = process.env.RENDER_EXTERNAL_URL): NodeJS.Timeout | null {
  if (!publicUrl) return null;
  const url = new URL('/api/health', publicUrl);

  async function visit(): Promise<void> {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(GIVE_UP_AFTER_MS) });
      await response.arrayBuffer();
      if (!response.ok) console.error(`Keeping awake: ${url} answered ${response.status}.`);
    } catch (error) {
      console.error('Keeping awake failed:', error instanceof Error ? error.message : error);
    }
  }

  console.log(`Keeping awake by visiting ${url} every 5 minutes.`);
  return setInterval(() => void visit(), EVERY_MS);
}
