import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { sum } from '../lib/money';
import {
  gameInclude,
  ledgerOf,
  serializeGameSummary,
  type GameWithRelations,
} from './game.service';
import { activeMember, getMyGroups, getMyInvitations } from './group.service';
import type { PlayerLedgerLine } from './ledger.service';

export interface PlayerStats {
  gamesPlayed: number;
  wins: number;
  winRate: number;
  totalBuyIn: number;
  totalCashOut: number;
  netProfit: number;
  bestGame: number;
  worstGame: number;
  averageNet: number;
  /** What they have paid for dinner on nights they won the most. Not taken off any winnings. */
  totalDinnerPaid: number;
  /** How many nights that was. */
  dinnersCarried: number;
  lastPlayedOn: string | null;
}

export interface PlayerHistoryRow {
  gameId: string;
  playedOn: string;
  title: string | null;
  location: string | null;
  playerCount: number;
  buyIn: number;
  cashOut: number;
  /** The same as `net`, for older apps. */
  tableNet: number;
  expenseShare: number;
  dinnerShare: number;
  /** Winnings: cash-out less buy-ins, with no costs taken off. */
  net: number;
  effectiveNet: number;
  /** Finished ahead at the table. */
  isWinner: boolean;
  isTopWinner: boolean;
}

/** One player's line from one night, or null if they have no result yet. */
function historyRow(
  game: GameWithRelations,
  line: PlayerLedgerLine | undefined,
): PlayerHistoryRow | null {
  if (!line || line.net === null || line.effectiveNet === null || line.cashOut === null) return null;
  return {
    gameId: game.id,
    playedOn: game.playedOn.toISOString(),
    title: game.title,
    location: game.location,
    playerCount: game.players.length,
    buyIn: line.buyIn,
    cashOut: line.cashOut,
    tableNet: line.net,
    expenseShare: line.expenseShare,
    dinnerShare: line.dinnerShare,
    net: line.net,
    effectiveNet: line.effectiveNet,
    isWinner: line.isWinner,
    isTopWinner: line.isTopWinner,
  };
}

/**
 * History and stats are worked out from the games as they stand right now,
 * never cached, so correcting a buy-in weeks later fixes every number that
 * depends on it.
 */
async function historyFor(
  userId: string,
  where: Prisma.GameWhereInput = {},
): Promise<PlayerHistoryRow[]> {
  const games = await prisma.game.findMany({
    where: { ...where, deletedAt: null, players: { some: { userId } } },
    include: gameInclude,
    orderBy: { playedOn: 'desc' },
  });

  const rows: PlayerHistoryRow[] = [];
  for (const game of games) {
    const ledger = ledgerOf(game);
    // A night still being played has no settled result, and dinner has not
    // found its owner yet. It stays out of everyone's record until it is done.
    if (!ledger.complete) continue;
    const row = historyRow(
      game,
      ledger.lines.find((candidate) => candidate.userId === userId),
    );
    if (row) rows.push(row);
  }
  return rows;
}

/** One player's nights in one group. */
export async function getPlayerHistory(
  userId: string,
  groupId: string,
): Promise<PlayerHistoryRow[]> {
  return historyFor(userId, { groupId });
}

/** Everything they have played in the groups they are in now. */
async function getOwnHistory(userId: string): Promise<PlayerHistoryRow[]> {
  return historyFor(userId, { group: { memberships: { some: { userId, leftAt: null } } } });
}

export function summarise(rows: PlayerHistoryRow[]): PlayerStats {
  const gamesPlayed = rows.length;
  const wins = rows.filter((row) => row.isWinner).length;
  const nets = rows.map((row) => row.net);

  return {
    gamesPlayed,
    wins,
    winRate: gamesPlayed === 0 ? 0 : Math.round((wins / gamesPlayed) * 1000) / 10,
    totalBuyIn: sum(rows.map((row) => row.buyIn)),
    totalCashOut: sum(rows.map((row) => row.cashOut)),
    netProfit: sum(nets),
    bestGame: nets.length === 0 ? 0 : Math.max(...nets),
    worstGame: nets.length === 0 ? 0 : Math.min(...nets),
    averageNet: gamesPlayed === 0 ? 0 : Math.round(sum(nets) / gamesPlayed),
    totalDinnerPaid: sum(rows.map((row) => row.dinnerShare)),
    dinnersCarried: rows.filter((row) => row.dinnerShare > 0).length,
    lastPlayedOn: rows[0]?.playedOn ?? null,
  };
}

/** Somebody's record across every group they are in. */
export async function getOwnStats(userId: string): Promise<PlayerStats> {
  return summarise(await getOwnHistory(userId));
}

/**
 * Wins in a row, counted over the nights somebody actually played: missing a
 * night neither extends a streak nor ends it. Rows arrive newest first.
 */
export function winStreaks(rows: Array<{ isWinner: boolean }>) {
  let longestStreak = 0;
  let run = 0;
  for (const row of rows) {
    run = row.isWinner ? run + 1 : 0;
    longestStreak = Math.max(longestStreak, run);
  }
  const lastLoss = rows.findIndex((row) => !row.isWinner);
  return { currentStreak: lastLoss === -1 ? rows.length : lastLoss, longestStreak };
}

/** Everyone in a group ranked by lifetime winnings, for the leaderboard screen. */
export async function getLeaderboard(groupId: string) {
  const [memberships, games] = await Promise.all([
    prisma.membership.findMany({
      where: { groupId, ...activeMember },
      select: {
        role: true,
        user: { select: { id: true, username: true, displayName: true, avatarColor: true } },
      },
    }),
    prisma.game.findMany({
      where: { groupId, deletedAt: null },
      include: gameInclude,
      orderBy: { playedOn: 'desc' },
    }),
  ]);

  const ledgers = games
    .map((game) => ({ game, ledger: ledgerOf(game) }))
    .filter((entry) => entry.ledger.complete)
    .map((entry) => ({ game: entry.game, lines: entry.ledger.lines }));

  return memberships
    .map(({ user, role }) => {
      const rows: PlayerHistoryRow[] = [];
      for (const { game, lines } of ledgers) {
        const row = historyRow(
          game,
          lines.find((candidate) => candidate.userId === user.id),
        );
        if (row) rows.push(row);
      }
      return { ...user, role, stats: summarise(rows) };
    })
    .sort((a, b) => {
      // Somebody who has never sat down is not leading the table on nil.
      const aPlayed = a.stats.gamesPlayed > 0;
      const bPlayed = b.stats.gamesPlayed > 0;
      if (aPlayed !== bPlayed) return aPlayed ? -1 : 1;
      if (b.stats.netProfit !== a.stats.netProfit) return b.stats.netProfit - a.stats.netProfit;
      return a.displayName.localeCompare(b.displayName);
    });
}

/** One group's home screen numbers, for whoever is signed in. */
export async function getDashboard(userId: string, groupId: string) {
  const [history, gameCount, playerCount, recentGames] = await Promise.all([
    getPlayerHistory(userId, groupId),
    prisma.game.count({ where: { groupId, deletedAt: null } }),
    prisma.membership.count({ where: { groupId, ...activeMember } }),
    prisma.game.findMany({
      where: { groupId, deletedAt: null },
      include: gameInclude,
      orderBy: { playedOn: 'desc' },
      take: 5,
    }),
  ]);

  return {
    stats: summarise(history),
    totals: { games: gameCount, players: playerCount },
    recentGames: recentGames.map(serializeGameSummary),
  };
}

/** The home screen: how somebody is doing in each group they are in, and overall. */
export async function getHome(userId: string) {
  const groups = await getMyGroups(userId);
  const groupIds = groups.map((group) => group.id);
  const nameOf = new Map(groups.map((group) => [group.id, group.name]));

  const [stats, invitations, recentGames, inGroups] = await Promise.all([
    getOwnStats(userId),
    getMyInvitations(userId),
    prisma.game.findMany({
      where: { groupId: { in: groupIds }, deletedAt: null },
      include: gameInclude,
      orderBy: { playedOn: 'desc' },
      take: 5,
    }),
    Promise.all(
      groups.map(async (group) => {
        const [board, games] = await Promise.all([
          getLeaderboard(group.id),
          prisma.game.count({ where: { groupId: group.id, deletedAt: null } }),
        ]);
        const place = board.findIndex((row) => row.id === userId);
        const own = board[place]?.stats ?? summarise([]);
        return {
          ...group,
          stats: own,
          totals: { games, players: board.length },
          /** Where they stand by winnings, once they have a night to stand on. */
          rank: own.gamesPlayed > 0 ? place + 1 : null,
        };
      }),
    ),
  ]);

  return {
    stats,
    groups: inGroups,
    invitations,
    recentGames: recentGames.map((game) => ({
      ...serializeGameSummary(game),
      group: { id: game.groupId, name: nameOf.get(game.groupId) ?? '' },
    })),
  };
}

/**
 * The whole group's numbers, open to every player like the rest of the ledger.
 *
 * Everything here covers finished nights, the same as everyone's own record.
 * Players who have since left are kept in: they were at the table,
 * and leaving them out would stop the figures adding up to the totals.
 */
export async function getGroupStats(groupId: string, from?: Date) {
  const games = await prisma.game.findMany({
    where: { groupId, deletedAt: null, ...(from ? { playedOn: { gte: from } } : {}) },
    include: gameInclude,
    orderBy: { playedOn: 'desc' },
  });

  const all = games.map((game) => ({ game, ledger: ledgerOf(game) }));
  const finished = all.filter((entry) => entry.ledger.complete);

  const nights = finished.map(({ game, ledger }) => {
    const topWinner = ledger.lines.find((line) => line.isTopWinner);
    return {
      gameId: game.id,
      playedOn: game.playedOn.toISOString(),
      title: game.title,
      playerCount: ledger.lines.length,
      buyInCount: sum(ledger.lines.map((line) => line.buyInCount)),
      buyIn: ledger.totals.buyIn,
      cashOut: ledger.totals.cashOut,
      expenses: ledger.totals.expenses,
      /** buyIn - cashOut. Anything but zero is a night that does not add up. */
      difference: ledger.totals.difference,
      topWinner: topWinner
        ? {
            userId: topWinner.userId,
            displayName: topWinner.displayName,
            tableNet: topWinner.tableNet,
          }
        : null,
      /** How everyone did, for anything that follows players over time. */
      results: ledger.lines.map((line) => ({
        userId: line.userId,
        net: line.net ?? 0,
        isWinner: line.isWinner,
      })),
    };
  });

  const people = new Map<
    string,
    {
      user: GameWithRelations['players'][number]['user'];
      rows: PlayerHistoryRow[];
      buyInCount: number;
      rebuys: number;
    }
  >();
  for (const { game, ledger } of finished) {
    for (const seat of game.players) {
      const line = ledger.lines.find((candidate) => candidate.userId === seat.userId);
      const row = historyRow(game, line);
      if (!line || !row) continue;
      const person = people.get(seat.userId) ?? {
        user: seat.user,
        rows: [],
        buyInCount: 0,
        rebuys: 0,
      };
      person.rows.push(row);
      person.buyInCount += line.buyInCount;
      // The first trip is sitting down; only the ones after it are going back.
      person.rebuys += Math.max(0, line.buyInCount - 1);
      people.set(seat.userId, person);
    }
  }

  const players = [...people.values()]
    .map(({ user, rows, buyInCount, rebuys }) => {
      const stats = summarise(rows);
      return {
        ...user,
        ...stats,
        buyInCount,
        rebuys,
        averageBuyIn: Math.round(stats.totalBuyIn / rows.length),
        totalExpenseShare: sum(rows.map((row) => row.expenseShare)),
        ...winStreaks(rows),
      };
    })
    .sort((a, b) => b.netProfit - a.netProfit || a.displayName.localeCompare(b.displayName));

  const totalBuyIn = sum(nights.map((night) => night.buyIn));
  const seats = sum(nights.map((night) => night.playerCount));

  return {
    overview: {
      nights: nights.length,
      nightsInPlay: all.length - finished.length,
      players: players.length,
      totalBuyIn,
      averagePot: nights.length === 0 ? 0 : Math.round(totalBuyIn / nights.length),
      biggestPot: Math.max(0, ...nights.map((night) => night.buyIn)),
      averagePlayers: nights.length === 0 ? 0 : Math.round((seats / nights.length) * 10) / 10,
      rebuys: sum(players.map((player) => player.rebuys)),
      dinner: sum(finished.map((entry) => entry.ledger.totals.dinner)),
      otherExpenses: sum(finished.map((entry) => entry.ledger.totals.otherExpenses)),
      unbalancedNights: nights.filter((night) => night.difference !== 0).length,
    },
    players,
    nights,
  };
}
