import { Router } from 'express';
import { authRouter } from './auth.routes';
import { playersRouter } from './players.routes';
import { gamesRouter } from './games.routes';
import { changesRouter } from './changes.routes';
import { groupsRouter, invitationsRouter } from './groups.routes';
import { adminRouter } from './admin.routes';
import { requireAuth, currentUser } from '../middleware/auth';
import { currentGroup, withGroup } from '../middleware/group';
import { noteActivity } from '../lib/activity';
import { asyncHandler } from '../middleware/validate';
import { getDashboard, getGroupStats, getHome } from '../services/stats.service';
import { env } from '../lib/env';
import { ApiError } from '../lib/errors';

export const apiRouter = Router();

apiRouter.get('/health', (_req, res) => {
  res.json({ ok: true, currency: env.currency, time: new Date().toISOString() });
});

// Everything below is somebody using the app; the health check above is not.
apiRouter.use(noteActivity);

/** Every group somebody is in, and how they are doing in each. */
apiRouter.get(
  '/home',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await getHome(currentUser(req).id));
  }),
);

/** One group's version of it. The app uses /home; copies from before groups use this. */
apiRouter.get(
  '/dashboard',
  requireAuth,
  withGroup,
  asyncHandler(async (req, res) => {
    res.json(await getDashboard(currentUser(req).id, currentGroup(req).id));
  }),
);

/** The whole group's numbers. ?from= narrows it to nights since that moment. */
apiRouter.get(
  '/stats',
  requireAuth,
  withGroup,
  asyncHandler(async (req, res) => {
    let from: Date | undefined;
    if (req.query.from !== undefined) {
      from = new Date(String(req.query.from));
      if (Number.isNaN(from.getTime())) throw ApiError.badRequest('That is not a date.');
    }
    res.json(await getGroupStats(currentGroup(req).id, from));
  }),
);

apiRouter.use('/auth', authRouter);
apiRouter.use('/players', playersRouter);
apiRouter.use('/games', gamesRouter);
apiRouter.use('/changes', changesRouter);
apiRouter.use('/groups', groupsRouter);
apiRouter.use('/invitations', invitationsRouter);
apiRouter.use('/admin', adminRouter);
