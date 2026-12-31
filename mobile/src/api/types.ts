/** Mirrors what the API returns. Money is always whole paise. */

export type Role = 'ADMIN' | 'PLAYER';

export interface GroupRef {
  id: string;
  name: string;
}

/** A group you are in, and what you are in it. */
export interface MyGroup extends GroupRef {
  role: Role;
}

/** Somebody asking you to join their group. */
export interface Invitation {
  id: string;
  group: GroupRef;
  invitedBy: string;
  createdAt: string;
}

/** Somebody asked to join yours, who has not answered yet. */
export interface SentInvitation {
  id: string;
  user: { username: string; displayName: string; avatarColor: string | null };
  createdAt: string;
}

/** What the night spent money on. Dinner is the common case. */
export const EXPENSE_TYPES = [
  'DINNER',
  'DRINKS',
  'SNACKS',
  'CARDS',
  'VENUE',
  'TRAVEL',
  'OTHER',
] as const;
export type ExpenseType = (typeof EXPENSE_TYPES)[number];

export const EXPENSE_TYPE_LABELS: Record<ExpenseType, string> = {
  DINNER: 'Dinner',
  DRINKS: 'Drinks',
  SNACKS: 'Snacks',
  CARDS: 'Cards and supplies',
  VENUE: 'Venue',
  TRAVEL: 'Travel',
  OTHER: 'Something else',
};

export interface Player {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  phone: string | null;
  /** Their role in the group they were looked up in. */
  role: Role;
  /** Runs the whole app, and can act as an admin of any group. */
  isSuperAdmin: boolean;
  /** In the group, with an account that works. */
  isActive: boolean;
  /** On a roster: whether this group's admins may rename them or reset their password. */
  canManageAccount?: boolean;
  mustChangePassword: boolean;
  /** No number on file. The app asks for one before letting them in. */
  mustAddPhone: boolean;
  avatarColor: string | null;
  createdAt: string;
}

export interface PersonRef {
  id: string;
  username: string;
  displayName: string;
  avatarColor?: string | null;
}

export interface GameTotals {
  buyIn: number;
  cashOut: number;
  dinner: number;
  otherExpenses: number;
  expenses: number;
  /** buyIn - cashOut. Only meaningful once everyone has cashed out. */
  difference: number;
}

/** One trip to the banker for chips. */
export interface BuyIn {
  id: string;
  amount: number;
  at: string;
}

export interface GamePlayerLine {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  avatarColor: string | null;
  joinedAt: string;
  /** Every trip to the banker. */
  buyIns: BuyIn[];
  /** All of them added up. */
  buyIn: number;
  /** What they walked away with. Null while they are still playing. */
  cashOut: number | null;
  cashedOutAt: string | null;
  isPlaying: boolean;
  isBanker: boolean;
  notes: string | null;
  /** Everything they are carrying: dinner, plus their part of any other cost. */
  expenseShare: number;
  /** The dinner part of it. Only ever the top winner's. */
  dinnerShare: number;
  /** Winnings: cash-out less buy-ins, no costs taken off. Null while still playing. */
  net: number | null;
  /** What is left of the winnings once they have paid their costs. */
  effectiveNet: number | null;
  isWinner: boolean;
  isTopWinner: boolean;
}

export interface Expense {
  id: string;
  type: ExpenseType;
  label: string | null;
  amount: number;
  at: string;
  /** Who went out and spent the money. */
  paidBy: PersonRef | null;
  /** Who is carrying it. Dinner names the top winner; others name who chipped in. */
  carriedBy: Array<{ userId: string; displayName: string }>;
}

/** What the top winner still owes whoever bought the food. */
export interface DinnerDebt {
  amount: number;
  to: { userId: string; displayName: string };
}

export interface GameSummary {
  id: string;
  playedOn: string;
  title: string | null;
  location: string | null;
  playerCount: number;
  totals: GameTotals;
  balanced: boolean;
  complete: boolean;
  /** When the admin called it a night. Null while it is still open. */
  endedAt: string | null;
  playersStillIn: number;
  topWinner: { userId: string; displayName: string } | null;
  players: Array<{
    userId: string;
    displayName: string;
    avatarColor: string | null;
    net: number | null;
    isPlaying: boolean;
  }>;
}

export interface Game {
  id: string;
  group: GroupRef;
  /** Whether you are an admin of the group it belongs to. */
  canManage: boolean;
  playedOn: string;
  title: string | null;
  location: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: PersonRef;
  playerCount: number;
  players: GamePlayerLine[];
  expenses: Expense[];
  totals: GameTotals;
  balanced: boolean;
  complete: boolean;
  /** When the admin called it a night. Null while it is still open. */
  endedAt: string | null;
  playersStillIn: number;
  dinnerDebts: DinnerDebt[];
  banker: { userId: string; displayName: string } | null;
  topWinner: {
    userId: string;
    displayName: string;
    net: number | null;
  } | null;
}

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
  /** Paid for dinner on nights they won the most. Not taken off any winnings. */
  totalDinnerPaid: number;
  /** How many nights that was. */
  dinnersCarried: number;
  lastPlayedOn: string | null;
}

export interface HistoryRow {
  gameId: string;
  playedOn: string;
  title: string | null;
  location: string | null;
  playerCount: number;
  buyIn: number;
  cashOut: number;
  expenseShare: number;
  dinnerShare: number;
  net: number;
  effectiveNet: number;
  isWinner: boolean;
  isTopWinner: boolean;
}

export interface Dashboard {
  stats: PlayerStats;
  totals: { games: number; players: number };
  recentGames: GameSummary[];
}

/** How you are doing in one of your groups. */
export interface GroupStanding extends MyGroup {
  stats: PlayerStats;
  totals: { games: number; players: number };
  /** Your place by winnings. Null until you have finished a night there. */
  rank: number | null;
}

export interface Home {
  /** Every group you are in, added together. */
  stats: PlayerStats;
  groups: GroupStanding[];
  invitations: Invitation[];
  recentGames: Array<GameSummary & { group: GroupRef }>;
}

/** What a SuperAdmin sees of a group from the outside. */
export interface AdminGroup extends GroupRef {
  createdAt: string;
  players: number;
  games: number;
  admins: string[];
}

export interface AdminAccount {
  id: string;
  username: string;
  displayName: string;
  avatarColor: string | null;
  isActive: boolean;
  isSuperAdmin: boolean;
  createdAt: string;
  groups: MyGroup[];
}

/** One player across every finished night in the period. */
export interface GroupPlayerStats extends PersonRef, PlayerStats {
  /** Every trip to the banker, the first included. */
  buyInCount: number;
  /** Trips after the first one of the night. */
  rebuys: number;
  averageBuyIn: number;
  totalExpenseShare: number;
  /** Wins in a row over the nights they played, up to the latest one. */
  currentStreak: number;
  longestStreak: number;
}

export interface GroupNightStats {
  gameId: string;
  playedOn: string;
  title: string | null;
  playerCount: number;
  buyInCount: number;
  buyIn: number;
  cashOut: number;
  expenses: number;
  /** buyIn - cashOut. Anything but zero is a night that does not add up. */
  difference: number;
  topWinner: { userId: string; displayName: string; tableNet: number | null } | null;
  results: Array<{ userId: string; net: number; isWinner: boolean }>;
}

export interface GroupStats {
  overview: {
    nights: number;
    nightsInPlay: number;
    players: number;
    totalBuyIn: number;
    averagePot: number;
    biggestPot: number;
    averagePlayers: number;
    rebuys: number;
    dinner: number;
    otherExpenses: number;
    unbalancedNights: number;
  };
  players: GroupPlayerStats[];
  nights: GroupNightStats[];
}

/** A night an admin deleted, which can still be brought back. */
export interface DeletedGame {
  id: string;
  title: string | null;
  playedOn: string;
  deletedAt: string;
  playerCount: number;
}

/** One line of the log of what admins have changed. */
export interface Change {
  id: string;
  at: string;
  actorName: string;
  summary: string;
  game: { id: string; title: string | null; playedOn: string; isDeleted: boolean } | null;
}

export interface ChangePage {
  changes: Change[];
  hasMore: boolean;
}

export interface LeaderboardRow extends PersonRef {
  role: Role;
  stats: PlayerStats;
}

/** Seating someone: an existing player, or one created on the spot. */
export interface SeatPlayerInput {
  userId?: string;
  newPlayer?: { username: string; displayName: string; phone?: string; email?: string };
  buyIn?: number;
  isBanker?: boolean;
}

export interface ExpenseInput {
  type: ExpenseType;
  amount: number;
  label?: string;
  /** Who went out and spent the money. */
  paidById?: string;
  /** Who is chipping in. Left out for dinner - that lands on the top winner. */
  shareUserIds?: string[];
}
