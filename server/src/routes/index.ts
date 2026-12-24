import { Router } from 'express';
import { authRouter } from './auth.routes';
import { playersRouter } from './players.routes';
import { gamesRouter } from './games.routes';
import { changesRouter } from './changes.routes';
import { requireAuth, currentUser } from '../middleware/auth';
import { asyncHandler } from '../middleware/validate';
import { getGroupStats, getDashboard } from '../services/stats.service';
import { env } from '../lib/env';
import { ApiError } from '../lib/errors';

export const apiRouter = Router();

apiRouter.get('/health', (_req, res) => {
  res.json({ ok: true, currency: env.currency, time: new Date().toISOString() });
});

apiRouter.get(
  '/dashboard',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await getDashboard(currentUser(req).id));
  }),
);

/** The whole group's numbers. ?from= narrows it to nights since that moment. */
apiRouter.get(
  '/stats',
  requireAuth,
  asyncHandler(async (req, res) => {
    let from: Date | undefined;
    if (req.query.from !== undefined) {
      from = new Date(String(req.query.from));
      if (Number.isNaN(from.getTime())) throw ApiError.badRequest('That is not a date.');
    }
    res.json(await getGroupStats(from));
  }),
);

apiRouter.use('/auth', authRouter);
apiRouter.use('/players', playersRouter);
apiRouter.use('/games', gamesRouter);
apiRouter.use('/changes', changesRouter);
