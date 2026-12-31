import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Screen } from '../components/Screen';
import {
  Avatar,
  Badge,
  Card,
  EmptyState,
  ErrorNotice,
  LoadingView,
  Money,
  SectionHeader,
  SegmentedControl,
  StatTile,
} from '../components';
import { StatsTrends } from '../components/StatsTrends';
import { GroupPicker } from '../components/GroupPicker';
import { inGroup } from '../components/inGroup';
import { useApiQuery } from '../state/useApiQuery';
import { formatMoney } from '../utils/money';
import { formatDate, plural } from '../utils/date';
import { colors, font, spacing } from '../theme';
import type { RootStackParamList } from '../navigation/types';
import type { GroupPlayerStats, GroupStats } from '../api/types';

type Period = 'ALL' | 'YEAR' | 'D90' | 'D30';
type Breakdown = 'PLAYERS' | 'NIGHTS' | 'TRENDS';
type Sort = 'NET' | 'BUYIN' | 'REBUYS' | 'DINNER';

/** Where a period starts, in the time of whoever is looking. */
function startOf(period: Period): string | undefined {
  if (period === 'ALL') return undefined;
  const now = new Date();
  if (period === 'YEAR') return new Date(now.getFullYear(), 0, 1).toISOString();
  const days = period === 'D90' ? 90 : 30;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).toISOString();
}

const SORTS: Record<Sort, (row: GroupPlayerStats) => number> = {
  NET: (row) => row.netProfit,
  BUYIN: (row) => row.totalBuyIn,
  REBUYS: (row) => row.rebuys,
  DINNER: (row) => row.totalDinnerPaid,
};

/** The whole group's numbers. */
export const GroupStatsScreen = inGroup(function GroupStats() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [period, setPeriod] = useState<Period>('ALL');
  const [view, setView] = useState<Breakdown>('PLAYERS');
  const [sort, setSort] = useState<Sort>('NET');

  const { data, loading, error, refreshing, refetch } = useApiQuery<GroupStats>(
    (api) => api.groupStats(startOf(period)),
    [period],
  );

  if (loading && !data) return <LoadingView label="Adding up the table…" />;
  // Not just on the first load: a failed change of period would otherwise
  // leave the old period's numbers sitting under the new one's name.
  if (error) return <Screen><ErrorNotice message={error} onRetry={refetch} /></Screen>;
  if (!data) return null;

  const { overview, nights } = data;
  const players = [...data.players].sort((a, b) => SORTS[sort](b) - SORTS[sort](a));

  return (
    <Screen onRefresh={refetch} refreshing={refreshing}>
      <GroupPicker />
      <SegmentedControl<Period>
        value={period}
        onChange={setPeriod}
        options={[
          { value: 'ALL', label: 'All time' },
          { value: 'YEAR', label: 'This year' },
          { value: 'D90', label: '90 days' },
          { value: 'D30', label: '30 days' },
        ]}
      />

      {overview.nights === 0 ? (
        <Card style={styles.spaced}>
          <EmptyState
            icon="stats-chart-outline"
            title="No finished nights"
            message={
              overview.nightsInPlay > 0
                ? 'A night counts here once everyone has cashed out.'
                : 'Nothing was played in this stretch.'
            }
          />
        </Card>
      ) : (
        <>
          <View style={[styles.tiles, styles.spaced]}>
            <StatTile
              label="Chips bought"
              value={formatMoney(overview.totalBuyIn)}
              caption={plural(overview.nights, 'night')}
            />
            <StatTile
              label="Average pot"
              value={formatMoney(overview.averagePot)}
              caption={`Biggest ${formatMoney(overview.biggestPot)}`}
            />
          </View>
          <View style={[styles.tiles, styles.tilesNext]}>
            <StatTile
              label="Dinner"
              value={formatMoney(overview.dinner)}
              caption={`Other costs ${formatMoney(overview.otherExpenses)}`}
            />
            <StatTile
              label="Players"
              value={String(overview.players)}
              caption={`${overview.averagePlayers} a night`}
            />
          </View>
          <View style={[styles.tiles, styles.tilesNext]}>
            <StatTile label="Rebuys" value={String(overview.rebuys)} caption="After the first buy-in" />
            <StatTile
              label="Don’t add up"
              value={String(overview.unbalancedNights)}
              tone={overview.unbalancedNights > 0 ? 'loss' : 'neutral'}
              caption={overview.unbalancedNights === 1 ? 'Night' : 'Nights'}
            />
          </View>
          {overview.nightsInPlay > 0 ? (
            <Text style={styles.note}>
              {plural(overview.nightsInPlay, 'unfinished night')} left out until everyone has cashed out.
            </Text>
          ) : null}

          <View style={styles.switcher}>
            <SegmentedControl<Breakdown>
              value={view}
              onChange={setView}
              options={[
                { value: 'PLAYERS', label: 'Players' },
                { value: 'NIGHTS', label: 'Nights' },
                { value: 'TRENDS', label: 'Trends' },
              ]}
            />
          </View>

          {view === 'TRENDS' ? (
            <StatsTrends stats={data} from={startOf(period)} />
          ) : view === 'PLAYERS' ? (
            <>
              <SectionHeader title="Sort by" />
              <SegmentedControl<Sort>
                value={sort}
                onChange={setSort}
                options={[
                  { value: 'NET', label: 'Winnings' },
                  { value: 'BUYIN', label: 'Bought in' },
                  { value: 'REBUYS', label: 'Rebuys' },
                  { value: 'DINNER', label: 'Dinner' },
                ]}
              />
              <Card padded={false} style={styles.list}>
                {players.map((row, index) => (
                  <Pressable
                    key={row.id}
                    onPress={() => navigation.navigate('PlayerDetail', { playerId: row.id })}
                    style={({ pressed }) => [
                      styles.row,
                      index < players.length - 1 && styles.divided,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.rowHead}>
                      <Avatar name={row.displayName} color={row.avatarColor} size={34} />
                      <View style={styles.body}>
                        <Text style={styles.name} numberOfLines={1}>{row.displayName}</Text>
                        <Text style={styles.meta} numberOfLines={1}>
                          {plural(row.gamesPlayed, 'night')} · {row.winRate}% won
                        </Text>
                      </View>
                      <Money value={row.netProfit} signed size="heading" />
                    </View>
                    <View style={styles.figures}>
                      <Figure label="Bought in" value={formatMoney(row.totalBuyIn)} />
                      <Figure label="Cashed out" value={formatMoney(row.totalCashOut)} />
                      <Figure
                        label="Other costs"
                        value={formatMoney(row.totalExpenseShare - row.totalDinnerPaid)}
                      />
                    </View>
                    <View style={styles.figures}>
                      <Figure label="Avg buy-in" value={formatMoney(row.averageBuyIn)} />
                      <Figure label="Rebuys" value={String(row.rebuys)} />
                      <Figure
                        label="Paid for dinner"
                        value={
                          row.dinnersCarried > 0
                            ? `${formatMoney(row.totalDinnerPaid)} (${row.dinnersCarried}×)`
                            : formatMoney(0)
                        }
                      />
                    </View>
                  </Pressable>
                ))}
              </Card>
            </>
          ) : (
            <Card padded={false} style={styles.list}>
              {nights.map((night, index) => (
                <Pressable
                  key={night.gameId}
                  onPress={() => navigation.navigate('GameDetail', { gameId: night.gameId })}
                  style={({ pressed }) => [
                    styles.row,
                    index < nights.length - 1 && styles.divided,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.rowHead}>
                    <View style={styles.body}>
                      <Text style={styles.name} numberOfLines={1}>{night.title ?? 'Game night'}</Text>
                      <Text style={styles.meta} numberOfLines={1}>
                        {formatDate(night.playedOn)} · {plural(night.playerCount, 'player')}
                      </Text>
                    </View>
                    {night.difference !== 0 ? (
                      <Badge label={`${formatMoney(Math.abs(night.difference))} off`} tone="loss" />
                    ) : null}
                  </View>
                  <View style={styles.figures}>
                    <Figure label="Bought in" value={formatMoney(night.buyIn)} />
                    <Figure label="Cashed out" value={formatMoney(night.cashOut)} />
                    <Figure label="Costs" value={formatMoney(night.expenses)} />
                  </View>
                  <Text style={styles.winner} numberOfLines={1}>
                    {night.topWinner
                      ? `${night.topWinner.displayName} won the most, ${formatMoney(night.topWinner.tableNet ?? 0, { signed: true })}`
                      : 'Nobody finished ahead'}
                  </Text>
                </Pressable>
              ))}
            </Card>
          )}
        </>
      )}
    </Screen>
  );
});

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.figure}>
      <Text style={styles.figureLabel}>{label}</Text>
      <Text style={styles.figureValue} numberOfLines={1}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  spaced: { marginTop: spacing(4) },
  tiles: { flexDirection: 'row', gap: spacing(2) },
  tilesNext: { marginTop: spacing(2) },
  note: { ...font.small, color: colors.inkMuted, marginTop: spacing(3) },
  switcher: { marginTop: spacing(5) },
  list: { marginTop: spacing(3) },
  row: { paddingHorizontal: spacing(4), paddingVertical: spacing(3.5) },
  divided: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  pressed: { opacity: 0.6, backgroundColor: colors.surfaceMuted },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: spacing(3) },
  body: { flex: 1 },
  name: { ...font.bodyStrong, color: colors.ink },
  meta: { ...font.small, color: colors.inkMuted, marginTop: 2 },
  figures: { flexDirection: 'row', gap: spacing(2), marginTop: spacing(2.5) },
  figure: { flex: 1 },
  figureLabel: { ...font.small, color: colors.inkMuted, fontSize: 11 },
  figureValue: { ...font.smallStrong, color: colors.ink, marginTop: 1 },
  winner: { ...font.small, color: colors.inkMuted, marginTop: spacing(2.5) },
});
