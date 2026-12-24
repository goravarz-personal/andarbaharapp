import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { asyncHandler } from '../middleware/validate';

export const changesRouter = Router();

const PAGE_SIZE = 50;

/** Who changed what, newest first. ?after= is the last id already shown. */
changesRouter.get(
  '/',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const after = typeof req.query.after === 'string' ? req.query.after : null;

    // One more than a page, to know whether there is another.
    const rows = await prisma.change.findMany({
      orderBy: [{ at: 'desc' }, { id: 'desc' }],
      take: PAGE_SIZE + 1,
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      include: { game: { select: { id: true, title: true, playedOn: true, deletedAt: true } } },
    });

    res.json({
      changes: rows.slice(0, PAGE_SIZE).map((row) => ({
        id: row.id,
        at: row.at,
        actorName: row.actorName,
        summary: row.summary,
        game: row.game
          ? {
              id: row.game.id,
              title: row.game.title,
              playedOn: row.game.playedOn,
              isDeleted: row.game.deletedAt !== null,
            }
          : null,
      })),
      hasMore: rows.length > PAGE_SIZE,
    });
  }),
);
