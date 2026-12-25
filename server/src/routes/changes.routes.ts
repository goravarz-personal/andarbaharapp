import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { currentGroup, requireAdmin, withGroup } from '../middleware/group';
import { asyncHandler } from '../middleware/validate';

export const changesRouter = Router();

const PAGE_SIZE = 50;

/** Who changed what in this group, newest first. ?after= is the last id already shown. */
changesRouter.get(
  '/',
  requireAuth,
  withGroup,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const after = typeof req.query.after === 'string' ? req.query.after : null;

    // One more than a page, to know whether there is another.
    const rows = await prisma.change.findMany({
      where: { groupId: currentGroup(req).id },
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
