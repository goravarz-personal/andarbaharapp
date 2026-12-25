import { Router, type Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { ApiError } from '../lib/errors';
import { requireAuth, currentUser } from '../middleware/auth';
import { actorIn, currentGroup, groupFor, requireAdmin, withGroup } from '../middleware/group';
import { activeMember } from '../services/group.service';
import { asyncHandler, parseOrThrow, validateBody } from '../middleware/validate';
import { generateTempPassword, hashPassword } from '../lib/password';
import { emptyToNull, pickAvatarColor, USERNAME_TAKEN } from '../services/user.service';
import { logChange } from '../services/change.service';
import { formatRupees } from '../lib/money';
import {
  buyInSchema,
  cashOutSchema,
  createGameSchema,
  expenseInputSchema,
  seatPlayerSchema,
  updateGamePlayerSchema,
  updateGameSchema,
} from '../types/schemas';
import {
  assertExpenseIsConsistent,
  assertGameOpen,
  assertNotEnded,
  clearOtherBankers,
  findGameOrThrow,
  gameInclude,
  ledgerOf,
  serializeGame,
  serializeGameSummary,
} from '../services/game.service';

export const gamesRouter = Router();

// Reading is open to every signed-in player. Every change below is admin only,
// without exception - see the "only an admin can change a game" test.
gamesRouter.use(requireAuth);

const GONE = 'That game no longer exists.';

/**
 * A game says which group it belongs to, so nothing sent alongside gets a say.
 * To anybody outside that group it may as well not exist.
 */
gamesRouter.param('id', (req, _res, next, id: string) => {
  void (async () => {
    const game = await prisma.game.findUnique({ where: { id }, select: { groupId: true } });
    if (!game) throw ApiError.notFound(GONE);
    req.group = await groupFor(currentUser(req), game.groupId, GONE);
  })().then(() => next(), next);
});

/** A game as whoever is asking gets to see it. */
async function gameFor(req: Request, id: string) {
  return serializeGame(await findGameOrThrow(id), currentGroup(req).role === 'ADMIN');
}

/** What the change log needs to say whose seat it was and what was on it. */
const seatInclude = {
  user: { select: { displayName: true } },
  buyIns: { select: { amount: true } },
} satisfies Prisma.GamePlayerInclude;

type ExpenseInput = ReturnType<typeof expenseInputSchema.parse>;

const expenseInclude = {
  paidBy: { select: { displayName: true } },
  shares: { include: { user: { select: { displayName: true } } }, orderBy: { id: 'asc' } },
} satisfies Prisma.ExpenseInclude;

/**
 * "₹600 travel (Cab) paid by Ravi, covered by Ravi and Meera" - enough to type
 * it back in if it was removed by mistake.
 */
function describeExpense(
  expense: Prisma.ExpenseGetPayload<{ include: typeof expenseInclude }>,
): string {
  const sharers = expense.shares.map((share) => share.user.displayName);
  return (
    `${formatRupees(expense.amount)} ${expense.type.toLowerCase()}` +
    (expense.label ? ` (${expense.label})` : '') +
    (expense.paidBy ? ` paid by ${expense.paidBy.displayName}` : '') +
    (sharers.length > 0 ? `, covered by ${sharers.join(' and ')}` : '')
  );
}

/** List of game nights, newest first. Optional player / date filters. */
gamesRouter.get(
  '/',
  withGroup,
  asyncHandler(async (req, res) => {
    const { playerId, from, to } = req.query as Record<string, string | undefined>;
    const limit = Math.min(Number(req.query.limit ?? 100) || 100, 500);

    const where: Prisma.GameWhereInput = { groupId: currentGroup(req).id, deletedAt: null };
    if (playerId) where.players = { some: { userId: playerId } };
    if (from || to) {
      where.playedOn = {
        ...(from ? { gte: new Date(from) } : {}),
        ...(to ? { lte: new Date(to) } : {}),
      };
    }

    const games = await prisma.game.findMany({
      where,
      include: gameInclude,
      orderBy: { playedOn: 'desc' },
      take: limit,
    });

    res.json({ games: games.map(serializeGameSummary) });
  }),
);

/** Nights an admin deleted, most recent first, so they can be brought back. */
gamesRouter.get(
  '/deleted',
  withGroup,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const games = await prisma.game.findMany({
      where: { groupId: currentGroup(req).id, deletedAt: { not: null } },
      orderBy: { deletedAt: 'desc' },
      select: {
        id: true,
        title: true,
        playedOn: true,
        deletedAt: true,
        _count: { select: { players: true } },
      },
    });
    res.json({
      games: games.map(({ _count, ...game }) => ({ ...game, playerCount: _count.players })),
    });
  }),
);

gamesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    res.json({ game: await gameFor(req, String(req.params.id)) });
  }),
);

/**
 * Start a night. Players are seated as they turn up, so this usually creates
 * an empty game and everything else happens on the game's own screen.
 */
gamesRouter.post(
  '/',
  withGroup,
  requireAdmin,
  validateBody(createGameSchema),
  asyncHandler(async (req, res) => {
    const me = currentUser(req);
    const groupId = currentGroup(req).id;
    const body = req.body as {
      playedOn: string;
      title?: string;
      location?: string;
      notes?: string;
      players?: Array<{ userId: string; buyIn?: number; isBanker?: boolean; notes?: string }>;
      expenses?: ExpenseInput[];
    };

    const players = body.players ?? [];
    const userIds = players.map((player) => player.userId);
    if (new Set(userIds).size !== userIds.length) {
      throw ApiError.badRequest('The same player is listed twice.');
    }
    if (userIds.length > 0) {
      const found = await prisma.membership.count({
        where: { groupId, userId: { in: userIds }, ...activeMember },
      });
      if (found !== userIds.length)
        throw ApiError.badRequest('One of those players does not exist.');
    }

    const bankerId = players.find((player) => player.isBanker)?.userId ?? null;
    const playedOn = new Date(body.playedOn);

    const game = await prisma.$transaction(async (tx) => {
      const created = await tx.game.create({
        data: {
          groupId,
          playedOn,
          title: body.title ?? null,
          location: body.location ?? null,
          notes: body.notes ?? null,
          createdById: me.id,
        },
      });

      for (const player of players) {
        await tx.gamePlayer.create({
          data: {
            gameId: created.id,
            userId: player.userId,
            isBanker: player.userId === bankerId,
            notes: player.notes ?? null,
            buyIns:
              player.buyIn && player.buyIn > 0
                ? { create: [{ amount: player.buyIn, at: playedOn }] }
                : undefined,
          },
        });
      }

      for (const expense of body.expenses ?? []) {
        assertExpenseIsConsistent(expense, userIds);
        await tx.expense.create({
          data: {
            gameId: created.id,
            type: expense.type,
            label: expense.label ?? null,
            amount: expense.amount,
            paidById: expense.paidById ?? null,
            at: expense.at ? new Date(expense.at) : playedOn,
            shares: {
              create: (expense.type === 'DINNER' ? [] : (expense.shareUserIds ?? [])).map(
                (userId) => ({ userId }),
              ),
            },
          },
        });
      }
      await logChange(tx, actorIn(req), 'Started the night', created.id);
      return created;
    });

    res.status(201).json({ game: await gameFor(req, game.id) });
  }),
);

gamesRouter.patch(
  '/:id',
  requireAdmin,
  validateBody(updateGameSchema),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const body = req.body as {
      playedOn?: string;
      title?: string;
      location?: string;
      notes?: string;
    };

    assertNotEnded(await findGameOrThrow(id));
    await prisma.$transaction(async (tx) => {
      await tx.game.update({
        where: { id },
        data: {
          playedOn: body.playedOn ? new Date(body.playedOn) : undefined,
          title: body.title,
          location: body.location,
          notes: body.notes,
        },
      });
      await logChange(tx, actorIn(req), "Edited the night's details", id);
    });

    res.json({ game: await gameFor(req, id) });
  }),
);

gamesRouter.delete(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await findGameOrThrow(id);
    // Marked rather than removed, so a slip of the thumb can be undone.
    await prisma.$transaction(async (tx) => {
      await tx.game.update({ where: { id }, data: { deletedAt: new Date() } });
      await logChange(tx, actorIn(req), 'Deleted the night', id);
    });
    res.json({ deleted: true });
  }),
);

/** Bringing a deleted night back, exactly as it was. */
gamesRouter.post(
  '/:id/restore',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.game.updateMany({
        where: { id, deletedAt: { not: null } },
        data: { deletedAt: null },
      });
      if (count === 0) throw ApiError.notFound('There is no deleted night to bring back.');
      await logChange(tx, actorIn(req), 'Brought the night back', id);
    });
    res.json({ game: await gameFor(req, id) });
  }),
);

/**
 * Calling it a night.
 *
 * Everybody having cashed out is the precondition, not the act: a table with
 * somebody still sitting at it has no result to close. Once ended, nothing
 * about the night can change until it is reopened, which is what makes the
 * summary worth sending.
 */
gamesRouter.post(
  '/:id/end',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const game = await findGameOrThrow(id);
    if (game.endedAt) throw ApiError.conflict('This night has already been ended.');

    const ledger = ledgerOf(game);
    if (game.players.length === 0) {
      throw ApiError.badRequest('Nobody played this night, so there is nothing to end.');
    }
    if (ledger.playersStillIn > 0) {
      const names = game.players
        .filter((player) => player.cashOut === null)
        .map((player) => player.user.displayName);
      throw ApiError.conflict(
        `${names.join(' and ')} ${names.length === 1 ? 'has' : 'have'} not cashed out yet.`,
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.game.update({ where: { id }, data: { endedAt: new Date() } });
      await logChange(tx, actorIn(req), 'Ended the night', id);
    });
    res.json({ game: await gameFor(req, id) });
  }),
);

/** Reopening it, because a number was wrong or somebody is playing on. */
gamesRouter.post(
  '/:id/reopen',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const game = await findGameOrThrow(id);
    if (!game.endedAt) throw ApiError.conflict('This night is already open.');

    await prisma.$transaction(async (tx) => {
      await tx.game.update({ where: { id }, data: { endedAt: null } });
      await logChange(tx, actorIn(req), 'Reopened the night', id);
    });
    res.json({ game: await gameFor(req, id) });
  }),
);

/**
 * Sit somebody down, with the chips they are starting on.
 *
 * Takes either an existing player, or the details of one who has never played
 * before - a friend who turns up mid-evening should not mean leaving the game
 * screen to create an account first.
 */
gamesRouter.post(
  '/:id/players',
  requireAdmin,
  validateBody(seatPlayerSchema),
  asyncHandler(async (req, res) => {
    const gameId = String(req.params.id);
    await assertGameOpen(gameId);
    const body = req.body as {
      userId?: string;
      newPlayer?: { username: string; displayName: string; email?: string; phone?: string };
      buyIn?: number;
      isBanker?: boolean;
      at?: string;
    };

    await findGameOrThrow(gameId);
    const at = body.at ? new Date(body.at) : new Date();

    const result = await prisma.$transaction(async (tx) => {
      let userId = body.userId ?? null;
      let temporaryPassword: string | null = null;

      if (body.newPlayer) {
        const username = body.newPlayer.username.toLowerCase();
        const taken = await tx.user.findUnique({ where: { username } });
        if (taken) throw ApiError.conflict(USERNAME_TAKEN);

        temporaryPassword = generateTempPassword();
        const created = await tx.user.create({
          data: {
            username,
            displayName: body.newPlayer.displayName,
            email: emptyToNull(body.newPlayer.email) ?? null,
            phone: emptyToNull(body.newPlayer.phone) ?? null,
            passwordHash: await hashPassword(temporaryPassword),
            mustChangePassword: true,
            avatarColor: pickAvatarColor(username),
            managedByGroupId: currentGroup(req).id,
            memberships: { create: { groupId: currentGroup(req).id } },
          },
        });
        userId = created.id;
      }

      if (!userId) throw ApiError.badRequest('Say who is sitting down.');

      const exists = await tx.user.findFirst({
        where: { id: userId, memberships: { some: { groupId: currentGroup(req).id, leftAt: null } } },
      });
      if (!exists) throw ApiError.badRequest('No such player.');

      const already = await tx.gamePlayer.findUnique({
        where: { gameId_userId: { gameId, userId } },
      });
      if (already) throw ApiError.conflict('They are already at this table.');

      await tx.gamePlayer.create({
        data: {
          gameId,
          userId,
          joinedAt: at,
          isBanker: body.isBanker ?? false,
          buyIns:
            body.buyIn && body.buyIn > 0 ? { create: [{ amount: body.buyIn, at }] } : undefined,
        },
      });

      if (body.isBanker) await clearOtherBankers(tx, gameId, userId);
      await logChange(
        tx,
        actorIn(req),
        `Seated ${exists.displayName}${body.newPlayer ? ', a new player,' : ''} with ${formatRupees(body.buyIn ?? 0)}` +
          (body.isBanker ? ' as the banker' : ''),
        gameId,
      );
      return { temporaryPassword };
    });

    res.status(201).json({
      game: await gameFor(req, gameId),
      temporaryPassword: result.temporaryPassword,
    });
  }),
);

/** Another trip to the banker. A player can do this as often as they like. */
gamesRouter.post(
  '/:id/players/:playerId/buy-ins',
  requireAdmin,
  validateBody(buyInSchema),
  asyncHandler(async (req, res) => {
    const gameId = String(req.params.id);
    await assertGameOpen(gameId);
    const playerId = String(req.params.playerId);
    const body = req.body as { amount: number; at?: string };

    const seat = await prisma.gamePlayer.findUnique({
      where: { id: playerId },
      include: seatInclude,
    });
    if (!seat || seat.gameId !== gameId)
      throw ApiError.notFound('That player is not in this game.');
    if (seat.cashOut !== null) {
      throw ApiError.conflict(
        'They have already cashed out. Undo that first if they are buying back in.',
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.buyIn.create({
        data: {
          gamePlayerId: playerId,
          amount: body.amount,
          at: body.at ? new Date(body.at) : new Date(),
        },
      });
      await logChange(
        tx,
        actorIn(req),
        `Added a ${formatRupees(body.amount)} buy-in for ${seat.user.displayName}`,
        gameId,
      );
    });

    res.status(201).json({ game: await gameFor(req, gameId) });
  }),
);

/** Correcting a buy-in that was typed in wrong. */
gamesRouter.delete(
  '/:id/players/:playerId/buy-ins/:buyInId',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const gameId = String(req.params.id);
    await assertGameOpen(gameId);
    const buyInId = String(req.params.buyInId);

    const entry = await prisma.buyIn.findUnique({
      where: { id: buyInId },
      include: {
        gamePlayer: { select: { gameId: true, user: { select: { displayName: true } } } },
      },
    });
    if (!entry || entry.gamePlayer.gameId !== gameId) throw ApiError.notFound('No such buy-in.');

    await prisma.$transaction(async (tx) => {
      await tx.buyIn.delete({ where: { id: buyInId } });
      await logChange(
        tx,
        actorIn(req),
        `Removed a ${formatRupees(entry.amount)} buy-in from ${entry.gamePlayer.user.displayName}`,
        gameId,
      );
    });
    res.json({ game: await gameFor(req, gameId) });
  }),
);

/** Cashing out. Once per player, at the end of their night. */
gamesRouter.post(
  '/:id/players/:playerId/cash-out',
  requireAdmin,
  validateBody(cashOutSchema),
  asyncHandler(async (req, res) => {
    const gameId = String(req.params.id);
    await assertGameOpen(gameId);
    const playerId = String(req.params.playerId);
    const body = req.body as { amount: number; at?: string };

    const seat = await prisma.gamePlayer.findUnique({
      where: { id: playerId },
      include: seatInclude,
    });
    if (!seat || seat.gameId !== gameId)
      throw ApiError.notFound('That player is not in this game.');
    if (seat.cashOut !== null) {
      throw ApiError.conflict(
        'They have already cashed out. Undo it first if the number was wrong.',
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.gamePlayer.update({
        where: { id: playerId },
        data: { cashOut: body.amount, cashedOutAt: body.at ? new Date(body.at) : new Date() },
      });
      await logChange(
        tx,
        actorIn(req),
        `Cashed ${seat.user.displayName} out for ${formatRupees(body.amount)}`,
        gameId,
      );
    });

    res.json({ game: await gameFor(req, gameId) });
  }),
);

/** Undo a cash-out - the number was wrong, or they are playing on after all. */
gamesRouter.delete(
  '/:id/players/:playerId/cash-out',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const gameId = String(req.params.id);
    await assertGameOpen(gameId);
    const playerId = String(req.params.playerId);

    const seat = await prisma.gamePlayer.findUnique({
      where: { id: playerId },
      include: seatInclude,
    });
    if (!seat || seat.gameId !== gameId)
      throw ApiError.notFound('That player is not in this game.');

    await prisma.$transaction(async (tx) => {
      await tx.gamePlayer.update({
        where: { id: playerId },
        data: { cashOut: null, cashedOutAt: null },
      });
      if (seat.cashOut !== null) {
        await logChange(
          tx,
          actorIn(req),
          `Undid ${seat.user.displayName}'s ${formatRupees(seat.cashOut)} cash-out`,
          gameId,
        );
      }
    });

    res.json({ game: await gameFor(req, gameId) });
  }),
);

/** Who is holding the bank, and any note against a seat. */
gamesRouter.patch(
  '/:id/players/:playerId',
  requireAdmin,
  validateBody(updateGamePlayerSchema),
  asyncHandler(async (req, res) => {
    const gameId = String(req.params.id);
    await assertGameOpen(gameId);
    const playerId = String(req.params.playerId);
    const body = req.body as { isBanker?: boolean; notes?: string };

    const seat = await prisma.gamePlayer.findUnique({
      where: { id: playerId },
      include: seatInclude,
    });
    if (!seat || seat.gameId !== gameId)
      throw ApiError.notFound('That player is not in this game.');

    await prisma.$transaction(async (tx) => {
      await tx.gamePlayer.update({ where: { id: playerId }, data: body });
      if (body.isBanker) await clearOtherBankers(tx, gameId, seat.userId);
      const { displayName } = seat.user;
      await logChange(
        tx,
        actorIn(req),
        body.isBanker === undefined
          ? `Changed the note on ${displayName}'s seat`
          : body.isBanker
            ? `Made ${displayName} the banker`
            : `Took the bank away from ${displayName}`,
        gameId,
      );
    });

    res.json({ game: await gameFor(req, gameId) });
  }),
);

gamesRouter.delete(
  '/:id/players/:playerId',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const gameId = String(req.params.id);
    await assertGameOpen(gameId);
    const playerId = String(req.params.playerId);

    const seat = await prisma.gamePlayer.findUnique({
      where: { id: playerId },
      include: seatInclude,
    });
    if (!seat || seat.gameId !== gameId)
      throw ApiError.notFound('That player is not in this game.');

    const spent = await prisma.expense.count({ where: { gameId, paidById: seat.userId } });
    const carrying = await prisma.expenseShare.count({
      where: { userId: seat.userId, expense: { gameId } },
    });
    if (spent > 0 || carrying > 0) {
      throw ApiError.conflict(
        'This player is tied to one of the costs for this game. Change that first.',
      );
    }

    // Their buy-ins go with the seat.
    const bought = seat.buyIns.reduce((total, entry) => total + entry.amount, 0);
    await prisma.$transaction(async (tx) => {
      await tx.gamePlayer.delete({ where: { id: playerId } });
      await logChange(
        tx,
        actorIn(req),
        `Took ${seat.user.displayName} off the night, with ${formatRupees(bought)} bought in` +
          (seat.cashOut === null ? '' : ` and ${formatRupees(seat.cashOut)} cashed out`),
        gameId,
      );
    });
    res.json({ game: await gameFor(req, gameId) });
  }),
);

/**
 * Something the night cost. Several people buying food each get their own
 * row; together they are the dinner bill.
 */
gamesRouter.post(
  '/:id/expenses',
  requireAdmin,
  validateBody(expenseInputSchema),
  asyncHandler(async (req, res) => {
    const gameId = String(req.params.id);
    await assertGameOpen(gameId);
    await findGameOrThrow(gameId);
    const input = req.body as ExpenseInput;

    const seated = await prisma.gamePlayer.findMany({
      where: { gameId },
      select: { userId: true },
    });
    assertExpenseIsConsistent(
      input,
      seated.map((seat) => seat.userId),
    );

    await prisma.$transaction(async (tx) => {
      const expense = await tx.expense.create({
        include: expenseInclude,
        data: {
          gameId,
          type: input.type,
          label: input.label ?? null,
          amount: input.amount,
          paidById: input.paidById ?? null,
          at: input.at ? new Date(input.at) : new Date(),
          shares: {
            create: (input.type === 'DINNER' ? [] : (input.shareUserIds ?? [])).map((userId) => ({
              userId,
            })),
          },
        },
      });
      await logChange(tx, actorIn(req), `Added ${describeExpense(expense)}`, gameId);
    });

    res.status(201).json({ game: await gameFor(req, gameId) });
  }),
);

gamesRouter.patch(
  '/:id/expenses/:expenseId',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const gameId = String(req.params.id);
    await assertGameOpen(gameId);
    const expenseId = String(req.params.expenseId);

    const existing = await prisma.expense.findUnique({
      where: { id: expenseId },
      include: expenseInclude,
    });
    if (!existing || existing.gameId !== gameId) throw ApiError.notFound('No such expense.');

    const currentShares = await prisma.expenseShare.findMany({
      where: { expenseId },
      select: { userId: true },
    });

    const input = parseOrThrow(expenseInputSchema, {
      type: existing.type,
      amount: existing.amount,
      label: existing.label ?? undefined,
      paidById: existing.paidById ?? undefined,
      shareUserIds: currentShares.map((share) => share.userId),
      ...(req.body as Record<string, unknown>),
    });

    const seated = await prisma.gamePlayer.findMany({
      where: { gameId },
      select: { userId: true },
    });
    assertExpenseIsConsistent(
      input,
      seated.map((seat) => seat.userId),
    );

    await prisma.$transaction(async (tx) => {
      await tx.expenseShare.deleteMany({ where: { expenseId } });
      const updated = await tx.expense.update({
        where: { id: expenseId },
        include: expenseInclude,
        data: {
          type: input.type,
          label: input.label ?? null,
          amount: input.amount,
          paidById: input.paidById ?? null,
          shares: {
            create: (input.type === 'DINNER' ? [] : (input.shareUserIds ?? [])).map((userId) => ({
              userId,
            })),
          },
        },
      });
      await logChange(
        tx,
        actorIn(req),
        `Changed ${describeExpense(existing)} to ${describeExpense(updated)}`,
        gameId,
      );
    });

    res.json({ game: await gameFor(req, gameId) });
  }),
);

gamesRouter.delete(
  '/:id/expenses/:expenseId',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const gameId = String(req.params.id);
    await assertGameOpen(gameId);
    const expenseId = String(req.params.expenseId);

    const existing = await prisma.expense.findUnique({
      where: { id: expenseId },
      include: expenseInclude,
    });
    if (!existing || existing.gameId !== gameId) throw ApiError.notFound('No such expense.');

    await prisma.$transaction(async (tx) => {
      await tx.expense.delete({ where: { id: expenseId } });
      await logChange(tx, actorIn(req), `Removed ${describeExpense(existing)}`, gameId);
    });
    res.json({ game: await gameFor(req, gameId) });
  }),
);
