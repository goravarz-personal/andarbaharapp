import type { RequestHandler } from 'express';

/**
 * Whether anybody has used the app since the last daily backup. The server
 * stays awake when nobody does, and backups of days when nothing happened would
 * push out the ones worth keeping. True to begin with, as a server that has
 * just started cannot know.
 */
export const activity = { sinceBackup: true };

export const noteActivity: RequestHandler = (_req, _res, next) => {
  activity.sinceBackup = true;
  next();
};
