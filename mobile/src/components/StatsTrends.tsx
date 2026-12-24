import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Avatar, Card, Money, SectionHeader } from './index';
import { RunningTotalChart } from './RunningTotalChart';
import { useAuth } from '../state/AuthContext';
import { formatDate, plural } from '../utils/date';
import { monthTables, runningTotals } from '../utils/trends';
import { colors, font, radius, spacing } from '../theme';
import type { GroupStats } from '../api/types';

/** How things have gone over time: running totals, months, and winning runs. */
export function StatsTrends({ stats, from }: { stats: GroupStats; from?: string }) {
  const { user } = useAuth();
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [monthKey, setMonthKey] = useState<string | null>(null);

  const { players } = stats;
  const byId = new Map(players.map((player) => [player.id, player]));
  // Whoever was picked, else whoever is looking, else whoever is ahead. A
  // change of period can take the picked player out of the numbers.
  const picked =
    byId.get(pickedId ?? '') ?? byId.get(user?.id ?? '') ?? players[0];

  const nights = [...stats.nights].reverse();
  const totals = runningTotals(nights);

  const months = monthTables(stats.nights);
  const monthIndex = Math.max(0, months.findIndex((month) => month.key === monthKey));
  const month = months[monthIndex];
  // A period can start part-way through a month, which would make that
  // month's table look like the whole of it.
  const start = from ? new Date(from) : null;
  const startsMidMonth =
    start !== null &&
    start.getDate() > 1 &&
    month?.key === `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`;

  const streaks = players
    .filter((player) => player.longestStreak > 0)
    .sort(
      (a, b) =>
        b.currentStreak - a.currentStreak ||
        b.longestStreak - a.longestStreak ||
        a.displayName.localeCompare(b.displayName),
    );

  if (!picked || !month) return null;

  return (
    <>
      <SectionHeader title="Running total" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {players.map((player) => {
          const active = player.id === picked.id;
          return (
            <Pressable
              key={player.id}
              onPress={() => setPickedId(player.id)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[styles.chip, active && styles.chipActive]}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {player.displayName}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <Card>
        <RunningTotalChart
          // A fresh chart per set of nights, so a night picked in one period
          // is not carried over to a different night in another.
          key={from ?? 'all'}
          userId={picked.id}
          name={picked.displayName}
          nights={nights}
          line={totals.get(picked.id) ?? []}
          others={[...totals].filter(([id]) => id !== picked.id).map(([, line]) => line)}
        />
      </Card>

      <SectionHeader title="Month by month" />
      <Card padded={false}>
        <View style={[styles.monthBar, styles.divided]}>
          <MonthStep
            icon="chevron-back"
            label="Earlier month"
            onPress={
              monthIndex < months.length - 1
                ? () => setMonthKey(months[monthIndex + 1]?.key ?? null)
                : undefined
            }
          />
          <View style={styles.monthTitle}>
            <Text style={styles.name}>{month.label}</Text>
            <Text style={styles.meta}>
              {plural(month.nights, 'night')}
              {startsMidMonth && from ? `, from ${formatDate(from)}` : ''}
            </Text>
          </View>
          <MonthStep
            icon="chevron-forward"
            label="Later month"
            onPress={
              monthIndex > 0 ? () => setMonthKey(months[monthIndex - 1]?.key ?? null) : undefined
            }
          />
        </View>
        {month.rows.map((row, index) => {
          const player = byId.get(row.userId);
          return (
            <View key={row.userId} style={[styles.row, index < month.rows.length - 1 && styles.divided]}>
              <Text style={styles.rank}>{index + 1}</Text>
              <Avatar name={player?.displayName ?? '?'} color={player?.avatarColor} size={30} />
              <View style={styles.body}>
                <Text style={styles.name} numberOfLines={1}>{player?.displayName}</Text>
                <Text style={styles.meta}>
                  {plural(row.nights, 'night')} · {row.wins} won
                </Text>
              </View>
              <Money value={row.net} signed />
            </View>
          );
        })}
      </Card>

      <SectionHeader title="Winning streaks" />
      <Card padded={false}>
        {streaks.length === 0 ? (
          <Text style={[styles.row, styles.meta]}>Nobody has finished a night ahead yet.</Text>
        ) : (
          streaks.map((player, index) => (
            <View key={player.id} style={[styles.row, index < streaks.length - 1 && styles.divided]}>
              <Avatar name={player.displayName} color={player.avatarColor} size={30} />
              <View style={styles.body}>
                <Text style={styles.name} numberOfLines={1}>{player.displayName}</Text>
                <Text style={styles.meta}>Best run: {plural(player.longestStreak, 'win')}</Text>
              </View>
              <Text style={player.currentStreak > 0 ? styles.streak : styles.meta}>
                {player.currentStreak > 1
                  ? `${player.currentStreak} wins in a row`
                  : player.currentStreak === 1
                    ? 'Won the last one'
                    : 'No streak now'}
              </Text>
            </View>
          ))
        )}
      </Card>
      <Text style={styles.note}>
        Streaks count the nights each person played. Missing a night does not end one.
      </Text>
    </>
  );
}

function MonthStep({
  icon,
  label,
  onPress,
}: {
  icon: 'chevron-back' | 'chevron-forward';
  label: string;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={styles.step}
    >
      <Ionicons name={icon} size={20} color={onPress ? colors.felt : colors.line} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chips: { gap: spacing(2), paddingBottom: spacing(3) },
  chip: {
    paddingHorizontal: spacing(3.5),
    paddingVertical: spacing(2),
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.line,
  },
  chipActive: { backgroundColor: colors.felt, borderColor: colors.felt },
  chipText: { ...font.smallStrong, color: colors.inkMuted },
  chipTextActive: { color: colors.white },

  monthBar: { flexDirection: 'row', alignItems: 'center', padding: spacing(2) },
  monthTitle: { flex: 1, alignItems: 'center' },
  step: { padding: spacing(2.5) },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing(3),
    paddingHorizontal: spacing(4),
    paddingVertical: spacing(3),
  },
  divided: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  rank: { ...font.smallStrong, color: colors.inkMuted, width: 18, textAlign: 'center' },
  body: { flex: 1 },
  name: { ...font.bodyStrong, color: colors.ink },
  meta: { ...font.small, color: colors.inkMuted },
  streak: { ...font.bodyStrong, color: colors.win },
  note: { ...font.small, color: colors.inkMuted, marginTop: spacing(3) },
});
