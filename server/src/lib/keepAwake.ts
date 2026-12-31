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

/**
 * When it is left to fall asleep, in minutes past midnight in India: 4am to 6am
 * and 11am to 6pm. The visits start again 45 minutes before the end, because a
 * sleeping server cannot wake itself: .github/workflows/wake-server.yml does
 * it, from about half an hour before, and it then has to stay awake.
 */
const START_EARLY = 45;
const QUIET = [
  { from: 4 * 60, to: 6 * 60 - START_EARLY },
  { from: 11 * 60, to: 18 * 60 - START_EARLY },
];

/** India is five and a half hours ahead of UTC all year round. */
const INDIA_AHEAD = 5 * 60 + 30;

export function isQuiet(now = new Date()): boolean {
  const minute = (now.getUTCHours() * 60 + now.getUTCMinutes() + INDIA_AHEAD) % (24 * 60);
  return QUIET.some(({ from, to }) => minute >= from && minute < to);
}

/** Does nothing without an address. Render sets RENDER_EXTERNAL_URL itself. */
export function keepAwake(publicUrl = process.env.RENDER_EXTERNAL_URL): NodeJS.Timeout | null {
  if (!publicUrl) return null;
  const url = new URL('/api/health', publicUrl);

  async function visit(): Promise<void> {
    if (isQuiet()) return;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(GIVE_UP_AFTER_MS) });
      await response.arrayBuffer();
      if (!response.ok) console.error(`Keeping awake: ${url} answered ${response.status}.`);
    } catch (error) {
      console.error('Keeping awake failed:', error instanceof Error ? error.message : error);
    }
  }

  console.log(`Keeping awake by visiting ${url} every 5 minutes, outside the quiet hours.`);
  return setInterval(() => void visit(), EVERY_MS);
}
