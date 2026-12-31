import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '../components/Screen';
import {
  Avatar,
  Badge,
  Button,
  Card,
  ErrorNotice,
  LoadingView,
  Money,
  SectionHeader,
} from '../components';
import { useApiQuery } from '../state/useApiQuery';
import { useAuth } from '../state/AuthContext';
import { formatMoney } from '../utils/money';
import { formatDate, formatDateLong, formatTime, plural } from '../utils/date';
import { confirm, notify } from '../utils/dialog';
import { colors, font, radius, spacing } from '../theme';
import type { RootStackParamList } from '../navigation/types';
import {
  EXPENSE_TYPE_LABELS,
  type ExpenseType,
  type Game,
  type GamePlayerLine,
} from '../api/types';

const TYPE_ICONS: Record<ExpenseType, keyof typeof Ionicons.glyphMap> = {
  DINNER: 'restaurant-outline',
  DRINKS: 'wine-outline',
  SNACKS: 'fast-food-outline',
  CARDS: 'albums-outline',
  VENUE: 'home-outline',
  TRAVEL: 'car-outline',
  OTHER: 'receipt-outline',
};

/**
 * The table, live.
 *
 * Players are seated as they turn up and buy chips as often as they like, so
 * this screen is the night as it stands rather than a finished record: who is
 * still in, who has cashed out, and what the night has cost so far. Only an
 * admin can change any of it.
 */
export function GameDetailScreen() {
  const route = useRoute<RouteProp<RootStackParamList, 'GameDetail'>>();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { api, user, group, openGroup } = useAuth();
  const { gameId } = route.params;

  const { data, loading, error, refreshing, refetch, setData } = useApiQuery<{ game: Game }>(
    (client) => client.game(gameId),
    [gameId],
  );

  const game = data?.game;
  const isAdmin = game?.canManage ?? false;
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (game) navigation.setOptions({ title: game.title ?? formatDate(game.playedOn) });
  }, [navigation, game]);

  // Opened from Home or a link, a game can belong to a group other than the one
  // the app was showing. Everything reached from here is about the game's own.
  React.useEffect(() => {
    if (game && game.group.id !== group?.id) openGroup(game.group);
  }, [game, group?.id, openGroup]);

  function confirmDelete() {
    if (!game) return;
    confirm({
      title: 'Delete this game?',
      message:
        'It comes off everyone\'s record. You can bring it back later from Games, then Change log and deleted nights.',
      cancelLabel: 'Keep it',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: async () => {
        try {
          await api.deleteGame(game.id);
          navigation.goBack();
        } catch (caught) {
          notify('Could not delete', caught instanceof Error ? caught.message : 'Please try again.');
        }
      },
    });
  }

  function confirmEnd() {
    if (!game) return;
    // Ending is the moment the numbers are declared final, so it is the last
    // useful moment to point out that they do not add up. A warning, not a
    // block: somebody has to be able to close a night they cannot reconcile.
    const outBy = Math.abs(game.totals.difference);
    confirm({
      title: 'End this night?',
      message:
        (outBy > 0
          ? `The chips are out by ${formatMoney(outBy)}, so a cash-out is probably wrong. `
          : '') +
        'The numbers are final once it is over - no more buy-ins, cash-outs or costs. You can reopen it if something needs fixing.',
      cancelLabel: 'Not yet',
      confirmLabel: outBy > 0 ? 'End it anyway' : 'End the night',
      onConfirm: async () => {
        setBusy(true);
        try {
          setData(await api.endGame(game.id));
        } catch (caught) {
          notify('Could not end it', caught instanceof Error ? caught.message : 'Please try again.');
        } finally {
          setBusy(false);
        }
      },
    });
  }

  function confirmReopen() {
    if (!game) return;
    confirm({
      title: 'Reopen this night?',
      message: 'It goes back to being editable, so a wrong number can be corrected.',
      cancelLabel: 'Leave it',
      confirmLabel: 'Reopen',
      onConfirm: async () => {
        setBusy(true);
        try {
          setData(await api.reopenGame(game.id));
        } catch (caught) {
          notify('Could not reopen it', caught instanceof Error ? caught.message : 'Please try again.');
        } finally {
          setBusy(false);
        }
      },
    });
  }

  function confirmRemoveExpense(expense: Game['expenses'][number]) {
    if (!game) return;
    const what = EXPENSE_TYPE_LABELS[expense.type] ?? 'Cost';
    confirm({
      title: 'Remove this cost?',
      message:
        `${what}${expense.label ? ` (${expense.label})` : ''}, ${formatMoney(expense.amount)}` +
        `${expense.paidBy ? `, paid by ${expense.paidBy.displayName}` : ''}.`,
      cancelLabel: 'Keep it',
      confirmLabel: 'Remove',
      destructive: true,
      onConfirm: async () => {
        try {
          setData(await api.deleteExpense(game.id, expense.id));
        } catch (caught) {
          notify('Could not remove', caught instanceof Error ? caught.message : 'Please try again.');
        }
      },
    });
  }

  if (loading && !game) return <LoadingView />;
  if (error && !game) {
    return (
      <Screen>
        <ErrorNotice message={error} onRetry={refetch} />
      </Screen>
    );
  }
  if (!game) return null;

  const ended = game.endedAt !== null;
  const canEdit = isAdmin && !ended;
  // Everyone cashed out is what ALLOWS the night to be ended, not what ends it.
  const readyToEnd = game.complete && game.players.length > 0;

  // Whoever is still playing sits at the top - they are the ones with something
  // left to record. Everyone else is ranked by how the night went for them.
  const ranked = [...game.players].sort(rankPlayers);

  return (
    <Screen
      onRefresh={refetch}
      refreshing={refreshing}
      footer={
        // What the night needs next, as the primary action. The summary is
        // always reachable: hiding it on an unfinished night made the whole
        // feature look missing. Seating somebody stays on the "At the table"
        // header, so the footer never needs a third button.
        isAdmin ? (
          <View style={styles.actions}>
            {ended ? (
              <>
                <Button
                  label="Send the summary"
                  icon="logo-whatsapp"
                  onPress={() => navigation.navigate('ShareNight', { gameId: game.id })}
                />
                <Button
                  label="Reopen the night"
                  icon="lock-open-outline"
                  variant="secondary"
                  loading={busy}
                  onPress={confirmReopen}
                />
              </>
            ) : readyToEnd ? (
              <>
                <Button
                  label="End the night"
                  icon="flag-outline"
                  loading={busy}
                  onPress={confirmEnd}
                />
                <Button
                  label="Send the summary"
                  icon="logo-whatsapp"
                  variant="secondary"
                  onPress={() => navigation.navigate('ShareNight', { gameId: game.id })}
                />
              </>
            ) : (
              <>
                <Button
                  label="Add a player"
                  icon="person-add-outline"
                  onPress={() => navigation.navigate('AddToGame', { gameId: game.id })}
                />
                <Button
                  label="Send the summary"
                  icon="logo-whatsapp"
                  variant="secondary"
                  onPress={() => navigation.navigate('ShareNight', { gameId: game.id })}
                />
              </>
            )}
          </View>
        ) : undefined
      }
    >
      <Card style={styles.header}>
        <View style={styles.headerTop}>
          <View style={styles.headerText}>
            <Text style={styles.title}>{game.title ?? 'Game night'}</Text>
            <Text style={styles.date}>{formatDateLong(game.playedOn)}</Text>
            {game.location ? <Text style={styles.location}>{game.location}</Text> : null}
          </View>
          {!game.complete ? (
            <Badge label="In play" tone="felt" icon="ellipse" />
          ) : game.topWinner ? (
            <Badge label={`${game.topWinner.displayName} won most`} tone="win" icon="trophy" />
          ) : null}
        </View>

        {/* Chips leave the bank and come back to it; the costs sit alongside. */}
        <View style={styles.maths}>
          <MathRow label="Chips bought" value={formatMoney(game.totals.buyIn)} />
          <MathRow
            label="Chips cashed back in"
            value={formatMoney(game.totals.cashOut)}
            note={game.complete ? undefined : `${plural(game.playersStillIn, 'player')} still in`}
          />
          <MathRow label="Spent on the night" value={formatMoney(game.totals.expenses)} />
          <View style={styles.mathsTotal}>
            <Text style={styles.mathsTotalLabel}>
              {!game.complete
                ? 'Chips add up once everyone cashes out'
                : game.balanced
                  ? 'Chips add up'
                  : 'Chips do not add up'}
            </Text>
            {!game.complete ? (
              <Text style={styles.mathsPending}>—</Text>
            ) : game.balanced ? (
              <Badge label="Balanced" tone="win" icon="checkmark-circle" />
            ) : (
              <Text style={styles.mathsBad}>{formatMoney(Math.abs(game.totals.difference))}</Text>
            )}
          </View>
          {game.banker ? <MathRow label="Banker" value={game.banker.displayName} /> : null}
          {ended && game.endedAt ? (
            <MathRow label="Called a night at" value={formatTime(game.endedAt)} />
          ) : null}
        </View>

        {game.complete && !game.balanced ? (
          <View style={styles.imbalance}>
            <Ionicons name="alert-circle" size={15} color={colors.warn} />
            <Text style={styles.imbalanceText}>
              {game.totals.difference > 0
                ? `${formatMoney(game.totals.difference)} of chips never came back to the banker. Someone's cash-out is probably too low.`
                : `${formatMoney(Math.abs(game.totals.difference))} more was cashed out than was ever bought. Check the cash-outs.`}
            </Text>
          </View>
        ) : null}

        {game.notes ? <Text style={styles.notes}>{game.notes}</Text> : null}
      </Card>

      <SectionHeader
        title={`At the table (${game.playerCount})`}
        action={canEdit ? 'Add' : undefined}
        onAction={canEdit ? () => navigation.navigate('AddToGame', { gameId: game.id }) : undefined}
      />
      {game.players.length === 0 ? (
        <Card>
          <Text style={styles.muted}>
            {isAdmin
              ? 'Nobody is seated yet. Add players as they turn up, with whatever they buy in for.'
              : 'Nobody has been seated at this table yet.'}
          </Text>
        </Card>
      ) : (
        <Card padded={false}>
          <View style={styles.tableHead}>
            <Text style={[styles.headCell, styles.headName]}>Player</Text>
            <Text style={styles.headCell}>In</Text>
            <Text style={styles.headCell}>Out</Text>
            <Text style={[styles.headCell, styles.headNet]}>Winnings</Text>
          </View>
          {ranked.map((player, index) => (
            <Pressable
              key={player.id}
              // An admin manages the seat; everyone else looks the player up.
              onPress={() =>
                isAdmin
                  ? navigation.navigate('Seat', { gameId: game.id, seatId: player.id })
                  : navigation.navigate('PlayerDetail', { playerId: player.userId })
              }
              style={({ pressed }) => [
                styles.playerRowWrap,
                index < ranked.length - 1 && styles.divided,
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.playerRow}>
                <View style={styles.playerName}>
                  <Avatar name={player.displayName} color={player.avatarColor} size={30} />
                  <Text
                    style={[styles.playerLabel, player.userId === user?.id && styles.playerIsMe]}
                    numberOfLines={1}
                  >
                    {player.displayName}
                    {player.userId === user?.id ? ' (you)' : ''}
                  </Text>
                  {player.isTopWinner ? (
                    <Ionicons name="trophy" size={13} color={colors.gold} />
                  ) : null}
                  {player.isBanker ? (
                    <Ionicons name="wallet" size={12} color={colors.feltSoft} />
                  ) : null}
                </View>
                <Text style={styles.cell}>{formatMoney(player.buyIn, { bare: true })}</Text>
                <Text style={[styles.cell, player.isPlaying && styles.cellPending]}>
                  {player.cashOut === null ? '—' : formatMoney(player.cashOut, { bare: true })}
                </Text>
                <View style={styles.netCell}>
                  {player.net === null ? (
                    <Text style={styles.netPending}>in play</Text>
                  ) : (
                    <Money value={player.net} signed size="small" />
                  )}
                </View>
              </View>

              <Text style={styles.playerSub} numberOfLines={3}>
                {seatSubtitle(player)}
              </Text>
            </Pressable>
          ))}
        </Card>
      )}

      <SectionHeader
        title="What the night cost"
        action={canEdit ? 'Add' : undefined}
        onAction={canEdit ? () => navigation.navigate('AddExpense', { gameId: game.id }) : undefined}
      />
      {game.expenses.length === 0 ? (
        <Card>
          <Text style={styles.muted}>Nothing spent on this night.</Text>
        </Card>
      ) : (
        <Card padded={false}>
          {game.expenses.map((expense, index) => (
            <View
              key={expense.id}
              style={[styles.expenseRow, index < game.expenses.length - 1 && styles.divided]}
            >
              <View style={styles.expenseIcon}>
                <Ionicons
                  name={TYPE_ICONS[expense.type] ?? 'receipt-outline'}
                  size={16}
                  color={colors.feltSoft}
                />
              </View>
              <View style={styles.expenseBody}>
                <Text style={styles.expenseLabel}>
                  {EXPENSE_TYPE_LABELS[expense.type] ?? 'Cost'}
                  {expense.label ? ` · ${expense.label}` : ''}
                </Text>
                {/* Who went out and spent it, and who ends up carrying it. */}
                <Text style={styles.expenseMeta} numberOfLines={2}>
                  {expense.paidBy ? `${expense.paidBy.displayName} paid` : 'Nobody named'}
                  {' · '}
                  {expense.carriedBy.length > 0
                    ? `on ${expense.carriedBy.map((person) => person.displayName).join(' and ')}`
                    : expense.type === 'DINNER'
                      ? 'on whoever wins the most'
                      : 'nobody yet'}
                </Text>
              </View>
              <Text style={styles.expenseAmount}>{formatMoney(expense.amount)}</Text>
              {canEdit ? (
                <Pressable
                  onPress={() => confirmRemoveExpense(expense)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Remove this cost"
                >
                  <Ionicons name="close-circle" size={18} color={colors.inkFaint} />
                </Pressable>
              ) : null}
            </View>
          ))}
          <View style={[styles.expenseRow, styles.expenseTotal]}>
            <View style={styles.expenseBody}>
              <Text style={styles.expenseTotalLabel}>
                Dinner in all{game.totals.otherExpenses > 0 ? ', plus other costs' : ''}
              </Text>
              <Text style={styles.expenseMeta}>
                {game.totals.otherExpenses > 0
                  ? `${formatMoney(game.totals.dinner)} dinner · ${formatMoney(game.totals.otherExpenses)} other`
                  : 'Paid by whoever won the most'}
              </Text>
            </View>
            <Text style={styles.expenseAmount}>{formatMoney(game.totals.expenses)}</Text>
          </View>
        </Card>
      )}

      {/* Several people buy food; the top winner settles up with each of them. */}
      {game.dinnerDebts.length > 0 && game.topWinner ? (
        <>
          <SectionHeader title="Dinner to settle" />
          <Card style={styles.debtCard}>
            <Text style={styles.debtIntro}>
              <Text style={styles.strong}>{game.topWinner.displayName}</Text> won the most, so dinner
              is theirs. They owe whoever actually paid for it:
            </Text>
            {game.dinnerDebts.map((debt) => (
              <View key={debt.to.userId} style={styles.debtRow}>
                <Ionicons name="arrow-forward" size={14} color={colors.feltSoft} />
                <Text style={styles.debtName}>{debt.to.displayName}</Text>
                <Text style={styles.debtAmount}>{formatMoney(debt.amount)}</Text>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {isAdmin ? (
        <>
          {canEdit ? (
            <Button
              label="Edit the night's details"
              icon="create-outline"
              variant="secondary"
              style={styles.editButton}
              onPress={() => navigation.navigate('GameEditor', { gameId: game.id })}
            />
          ) : null}
          <Button
            label="Delete this game"
            variant="danger"
            style={styles.deleteButton}
            onPress={confirmDelete}
          />
        </>
      ) : null}
    </Screen>
  );
}

/** Still playing first, then by how the night went, then by name. */
function rankPlayers(a: GamePlayerLine, b: GamePlayerLine): number {
  if (a.isPlaying !== b.isPlaying) return a.isPlaying ? -1 : 1;
  if (a.net !== null && b.net !== null && a.net !== b.net) return b.net - a.net;
  if (a.isPlaying) return a.joinedAt.localeCompare(b.joinedAt);
  return a.displayName.localeCompare(b.displayName);
}

/** The line under a player: where their chips came from, and where they went. */
function seatSubtitle(player: GamePlayerLine): string {
  const trips =
    player.buyIns.length === 0
      ? 'no chips bought yet'
      : player.buyIns.length === 1
        ? `bought in at ${formatTime(player.buyIns[0]?.at ?? player.joinedAt)}`
        : `${player.buyIns.length} buy-ins`;

  if (player.isPlaying) return `${trips} · still at the table`;

  const out = player.cashedOutAt ? `cashed out ${formatTime(player.cashedOutAt)}` : 'cashed out';
  if (player.expenseShare > 0) {
    const other = player.expenseShare - player.dinnerShare;
    const paid = [
      player.dinnerShare > 0 ? `${formatMoney(player.dinnerShare)} for dinner` : null,
      other > 0 ? `${formatMoney(other)} of other costs` : null,
    ].filter(Boolean);
    return `${trips} · ${out}\npays ${paid.join(' and ')} · ${player.isWinner ? 'effective' : 'after costs'} ${formatMoney(player.effectiveNet ?? 0, { signed: true })}`;
  }
  return `${trips} · ${out}`;
}

function MathRow({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <View style={styles.mathRow}>
      <Text style={styles.mathLabel}>
        {label}
        {note ? <Text style={styles.mathNote}> · {note}</Text> : null}
      </Text>
      <Text style={styles.mathValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { gap: spacing(2.5) },
  header: { gap: spacing(4) },
  headerTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing(2) },
  headerText: { flex: 1 },
  title: { ...font.title, color: colors.ink },
  date: { ...font.small, color: colors.inkMuted, marginTop: 2 },
  location: { ...font.small, color: colors.inkFaint, marginTop: 1 },

  maths: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    paddingTop: spacing(3),
    gap: spacing(2),
  },
  mathRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing(3) },
  mathLabel: { ...font.small, color: colors.inkMuted, flex: 1 },
  mathNote: { ...font.small, color: colors.inkFaint },
  mathValue: { ...font.smallStrong, color: colors.ink },
  mathsTotal: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing(3),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    paddingTop: spacing(2.5),
    marginTop: spacing(1),
  },
  mathsTotalLabel: { ...font.smallStrong, color: colors.ink, flex: 1 },
  mathsBad: { ...font.smallStrong, color: colors.warn },
  mathsPending: { ...font.smallStrong, color: colors.inkFaint },

  imbalance: {
    flexDirection: 'row',
    gap: spacing(2),
    backgroundColor: colors.warnSoft,
    padding: spacing(3),
    borderRadius: radius.md,
  },
  imbalanceText: { ...font.small, color: colors.warn, flex: 1, lineHeight: 18 },
  notes: { ...font.small, color: colors.inkMuted, lineHeight: 20 },

  tableHead: {
    flexDirection: 'row',
    paddingHorizontal: spacing(4),
    paddingTop: spacing(3),
    paddingBottom: spacing(2),
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  headCell: { ...font.caption, color: colors.inkFaint, fontSize: 10, width: 52, textAlign: 'right' },
  headName: { flex: 1, textAlign: 'left' },
  headNet: { width: 70 },

  playerRowWrap: { paddingHorizontal: spacing(4), paddingVertical: spacing(3) },
  playerRow: { flexDirection: 'row', alignItems: 'center' },
  playerSub: {
    ...font.small,
    color: colors.inkFaint,
    fontSize: 11,
    marginTop: spacing(1),
    marginLeft: 38,
  },
  divided: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  pressed: { opacity: 0.6, backgroundColor: colors.surfaceMuted },
  playerName: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: spacing(2) },
  playerLabel: { ...font.bodyStrong, color: colors.ink, flexShrink: 1 },
  playerIsMe: { color: colors.felt },
  cell: { ...font.small, color: colors.inkMuted, width: 52, textAlign: 'right' },
  cellPending: { color: colors.inkFaint },
  netCell: { width: 70, alignItems: 'flex-end' },
  netPending: { ...font.small, color: colors.inkFaint, fontSize: 11 },

  expenseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing(4),
    paddingVertical: spacing(3),
    gap: spacing(3),
  },
  expenseIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expenseBody: { flex: 1 },
  expenseLabel: { ...font.bodyStrong, color: colors.ink },
  expenseMeta: { ...font.small, color: colors.inkMuted, marginTop: 1 },
  expenseAmount: { ...font.bodyStrong, color: colors.ink },
  expenseTotal: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.lineStrong,
    backgroundColor: colors.surfaceMuted,
    borderBottomLeftRadius: radius.lg,
    borderBottomRightRadius: radius.lg,
  },
  expenseTotalLabel: { ...font.smallStrong, color: colors.ink },

  debtCard: { gap: spacing(2.5) },
  debtIntro: { ...font.small, color: colors.inkMuted, lineHeight: 19 },
  strong: { ...font.smallStrong, color: colors.ink },
  debtRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(2) },
  debtName: { ...font.bodyStrong, color: colors.ink, flex: 1 },
  debtAmount: { ...font.bodyStrong, color: colors.ink },

  muted: { ...font.small, color: colors.inkMuted, lineHeight: 20 },
  editButton: { marginTop: spacing(6) },
  deleteButton: { marginTop: spacing(3) },
});
