import type { GroupNightStats } from '../api/types';

/** Everyone's total after each night, oldest night first. */
export function runningTotals(nights: GroupNightStats[]): Map<string, number[]> {
  const totals = new Map<string, number[]>();
  for (const night of nights) {
    for (const { userId } of night.results) totals.set(userId, []);
  }
  for (const night of nights) {
    const nets = new Map(night.results.map((result) => [result.userId, result.net]));
    // Sitting a night out leaves a total where it was.
    for (const [userId, line] of totals) {
      line.push((line[line.length - 1] ?? 0) + (nets.get(userId) ?? 0));
    }
  }
  return totals;
}

export interface MonthTable {
  key: string;
  label: string;
  nights: number;
  rows: Array<{ userId: string; net: number; nights: number; wins: number }>;
}

/** The leaderboard for each month anybody played, latest month first. */
export function monthTables(nights: GroupNightStats[]): MonthTable[] {
  const months = new Map<string, MonthTable>();
  for (const night of nights) {
    // The phone's own calendar, the same one every date in the app is shown in.
    const date = new Date(night.playedOn);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    const month = months.get(key) ?? {
      key,
      label: date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }),
      nights: 0,
      rows: [],
    };
    month.nights += 1;
    for (const result of night.results) {
      let row = month.rows.find((candidate) => candidate.userId === result.userId);
      if (!row) {
        row = { userId: result.userId, net: 0, nights: 0, wins: 0 };
        month.rows.push(row);
      }
      row.net += result.net;
      row.nights += 1;
      if (result.isWinner) row.wins += 1;
    }
    months.set(key, month);
  }
  for (const month of months.values()) month.rows.sort((a, b) => b.net - a.net);
  return [...months.values()].sort((a, b) => b.key.localeCompare(a.key));
}

/** Round numbers that span the values, always with zero among them. */
export function niceTicks(min: number, max: number, target = 4): number[] {
  const low = Math.min(0, min);
  const high = Math.max(0, max);
  const rough = Math.max((high - low) / target, 1);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * magnitude).find((n) => n >= rough) ?? rough;
  const ticks: number[] = [];
  for (let n = Math.floor(low / step); n <= Math.ceil(high / step); n += 1) ticks.push(n * step);
  return ticks;
}
