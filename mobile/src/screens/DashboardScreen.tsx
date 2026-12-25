import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '../components/Screen';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorNotice,
  LoadingView,
  Money,
  SectionHeader,
  StatTile,
} from '../components';
import { notify } from '../utils/dialog';
import { useApiQuery } from '../state/useApiQuery';
import { useAuth } from '../state/AuthContext';
import { formatMoney } from '../utils/money';
import { formatRelative, plural } from '../utils/date';
import { colors, font, spacing } from '../theme';
import type { RootStackParamList } from '../navigation/types';
import type { GroupRef, GroupStanding, Home, Invitation } from '../api/types';

export function DashboardScreen() {
  const { api, user, setGroups, openGroup } = useAuth();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { data, loading, error, refreshing, refetch } = useApiQuery<Home>(async (client) => {
    const home = await client.home();
    // The freshest word on which groups there are, and who is an admin.
    setGroups(home.groups.map(({ id, name, role }) => ({ id, name, role })));
    return home;
  });
  const [answering, setAnswering] = React.useState<string | null>(null);

  // Pulling down to refresh does nothing in a browser, which is how most of the
  // group runs this, so there is a button for it as well.
  const refetchRef = React.useRef(refetch);
  refetchRef.current = refetch;
  React.useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable
          onPress={() => refetchRef.current()}
          disabled={refreshing}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Refresh"
          accessibilityState={{ busy: refreshing }}
          style={({ pressed }) => [styles.refresh, pressed && styles.refreshPressed]}
        >
          {refreshing ? (
            <ActivityIndicator size="small" color={colors.felt} />
          ) : (
            <Ionicons name="refresh" size={22} color={colors.felt} />
          )}
        </Pressable>
      ),
    });
  }, [navigation, refreshing]);

  if (loading && !data) return <LoadingView label="Adding up the table…" />;
  if (error && !data) return <Screen><ErrorNotice message={error} onRetry={refetch} /></Screen>;
  if (!data) return null;

  const { stats, groups, invitations, recentGames } = data;
  const only = groups.length === 1 ? groups[0] : undefined;
  const runsOnly = only !== undefined && (only.role === 'ADMIN' || user?.isSuperAdmin === true);

  async function answer(invitation: Invitation, reply: 'accept' | 'decline') {
    setAnswering(invitation.id);
    try {
      await api.answerInvitation(invitation.id, reply);
    } catch (caught) {
      notify('Could not answer it', caught instanceof Error ? caught.message : 'Please try again.');
    } finally {
      setAnswering(null);
      refetch();
    }
  }

  function visit(group: GroupRef) {
    openGroup(group);
    navigation.navigate('GroupHome');
  }

  function startNight(group: GroupRef) {
    openGroup(group);
    navigation.navigate('GameEditor', {});
  }

  return (
    <Screen onRefresh={refetch} refreshing={refreshing}>
      {/* Old numbers stay on screen, but not as if they were new. */}
      {error ? (
        <View style={styles.stale}>
          <ErrorNotice message={error} onRetry={refetch} />
        </View>
      ) : null}
      <View style={styles.greeting}>
        <View style={styles.greetingText}>
          <Text style={styles.hello}>Hello, {user?.displayName.split(' ')[0]}</Text>
          <Text style={styles.sub}>
            {stats.gamesPlayed === 0
              ? 'No games on your record yet.'
              : `${plural(stats.gamesPlayed, 'game')} played · ${stats.wins} won`}
          </Text>
        </View>
        <Avatar name={user?.displayName ?? '?'} color={user?.avatarColor} size={46} />
      </View>

      {invitations.map((invitation) => (
        <Card key={invitation.id} style={styles.invitation}>
          <Text style={styles.gameTitle}>Join {invitation.group.name}?</Text>
          <Text style={styles.gameMeta}>
            {invitation.invitedBy} invited you. The group will see your name and mobile number.
          </Text>
          <View style={styles.answers}>
            <Button
              label="No thanks"
              variant="ghost"
              disabled={answering !== null}
              onPress={() => void answer(invitation, 'decline')}
              style={styles.answer}
            />
            <Button
              label="Join"
              loading={answering === invitation.id}
              disabled={answering !== null}
              onPress={() => void answer(invitation, 'accept')}
              style={styles.answer}
            />
          </View>
        </Card>
      ))}

      {/* Where you stand across every night you have played. Someone who has
          not sat down yet gets the group's numbers instead of a row of zeros,
          and somebody in no group gets the way into one. */}
      {groups.length === 0 ? (
        <Card>
          <EmptyState
            icon="people-outline"
            title="Start with a group"
            message={`Make one and add your friends. To join one that exists, ask its admin to invite ${user ? `@${user.username}` : 'you'}.`}
            action="Start a group"
            onAction={() => navigation.navigate('NewGroup')}
          />
        </Card>
      ) : stats.gamesPlayed === 0 ? (
        <Card style={styles.heroCard}>
          <Text style={styles.heroLabel}>THE BOOKS SO FAR</Text>
          <Text style={styles.heroAmount}>
            {plural(groups.reduce((total, group) => total + group.totals.games, 0), 'night')}
          </Text>
          <Text style={styles.heroEmpty}>
            {runsOnly
              ? 'You have not played a night yourself yet. Add yourself to a game and your record starts here.'
              : 'Nothing on your record yet. Once you sit down at a game, it shows up here.'}
          </Text>
        </Card>
      ) : (
        <Card style={styles.heroCard}>
          <Text style={styles.heroLabel}>
            {stats.netProfit > 0 ? 'YOU ARE UP' : stats.netProfit < 0 ? 'YOU ARE DOWN' : 'DEAD EVEN'}
            {only ? '' : ` ACROSS ${groups.length} GROUPS`}
          </Text>
          <Text style={styles.heroAmount}>{formatMoney(Math.abs(stats.netProfit))}</Text>
          <View style={styles.heroSplit}>
            <View style={styles.heroSplitItem}>
              <Text style={styles.heroSplitLabel}>Put in</Text>
              <Text style={styles.heroSplitValue}>{formatMoney(stats.totalBuyIn)}</Text>
            </View>
            <View style={styles.heroDivider} />
            <View style={styles.heroSplitItem}>
              <Text style={styles.heroSplitLabel}>Taken home</Text>
              <Text style={styles.heroSplitValue}>{formatMoney(stats.totalCashOut)}</Text>
            </View>
          </View>
        </Card>
      )}

      {only && stats.gamesPlayed > 0 ? (
        <>
          <SectionHeader title="Your record" />
          <View style={styles.tiles}>
            <StatTile label="Nights" value={String(stats.gamesPlayed)} caption={`${stats.wins} won`} />
            <StatTile label="Win rate" value={`${stats.winRate}%`} />
            <StatTile
              label="Best night"
              value={formatMoney(stats.bestGame, { signed: true })}
              tone={stats.bestGame > 0 ? 'win' : 'neutral'}
            />
          </View>
        </>
      ) : null}

      {groups.length > 0 ? (
        <SectionHeader
          title={only ? 'Your group' : 'Your groups'}
          action="New group"
          onAction={() => navigation.navigate('NewGroup')}
        />
      ) : null}
      {groups.map((group) => (
        <GroupCard
          key={group.id}
          group={group}
          // With one group, the numbers above are already its numbers.
          detailed={!only}
          onPress={() => visit(group)}
        />
      ))}

      {groups.length > 0 ? (
        <SectionHeader
          title="Recent games"
          action={only ? 'See all' : undefined}
          onAction={() => {
            if (only) openGroup(only);
            navigation.navigate('Tabs', { screen: 'Games' });
          }}
        />
      ) : null}

      {groups.length === 0 ? null : recentGames.length === 0 ? (
        <Card>
          <EmptyState
            icon="dice-outline"
            title="No games yet"
            message={
              runsOnly
                ? 'Start your first game night and the ledger begins here.'
                : 'Once the admin records a game night, it shows up here.'
            }
            action={runsOnly ? 'Start a game' : undefined}
            onAction={runsOnly ? () => startNight(only) : undefined}
          />
        </Card>
      ) : (
        <Card padded={false}>
          {recentGames.map((game, index) => {
            const mine = game.players.find((player) => player.userId === user?.id);
            return (
              <Pressable
                key={game.id}
                onPress={() => navigation.navigate('GameDetail', { gameId: game.id })}
                style={({ pressed }) => [
                  styles.gameRow,
                  index < recentGames.length - 1 && styles.gameRowDivided,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.gameRowBody}>
                  <Text style={styles.gameTitle} numberOfLines={1}>
                    {game.title ?? 'Game night'}
                  </Text>
                  <Text style={styles.gameMeta} numberOfLines={1}>
                    {only ? '' : `${game.group.name} · `}
                    {formatRelative(game.playedOn)} · {plural(game.playerCount, 'player')}
                  </Text>
                </View>
                {!mine ? (
                  <Badge label="Did not play" />
                ) : !game.complete ? (
                  <Badge label={mine.isPlaying ? 'Still in' : 'In play'} tone="felt" icon="ellipse" />
                ) : mine.net === null ? (
                  <Badge label="Still in" tone="felt" icon="ellipse" />
                ) : (
                  <Money value={mine.net} signed size="heading" />
                )}
              </Pressable>
            );
          })}
        </Card>
      )}

      {only && runsOnly ? (
        <Button
          label="Start a game night"
          icon="add"
          onPress={() => startNight(only)}
          style={styles.cta}
        />
      ) : null}
      {only ? (
        <>
          <Button
            label="Group stats"
            variant="secondary"
            icon="stats-chart"
            onPress={() => {
              openGroup(only);
              navigation.navigate('GroupStats');
            }}
            style={styles.stats}
          />
          <Text style={styles.footprint}>
            {only.totals.games} games · {only.totals.players} players on the books
          </Text>
        </>
      ) : null}
    </Screen>
  );
}

/** One of your groups, and how you are doing in it. */
function GroupCard({
  group,
  detailed,
  onPress,
}: {
  group: GroupStanding;
  detailed: boolean;
  onPress: () => void;
}) {
  const { stats, totals, rank } = group;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.groupCard, pressed && styles.groupPressed]}
    >
      <Card>
        <View style={styles.groupHead}>
          <View style={styles.gameRowBody}>
            <View style={styles.groupNameRow}>
              <Text style={styles.groupName} numberOfLines={1}>
                {group.name}
              </Text>
              {group.role === 'ADMIN' ? <Badge label="Admin" tone="felt" /> : null}
            </View>
            <Text style={styles.gameMeta}>
              {plural(totals.players, 'player')} · {plural(totals.games, 'night')}
              {rank === null ? '' : ` · you are ${ordinal(rank)}`}
            </Text>
          </View>
          {detailed && stats.gamesPlayed > 0 ? (
            <Money value={stats.netProfit} signed size="heading" />
          ) : null}
          <Ionicons name="chevron-forward" size={16} color={colors.inkFaint} />
        </View>
        {detailed ? (
          stats.gamesPlayed === 0 ? (
            <Text style={styles.groupEmpty}>You have not finished a night here yet.</Text>
          ) : (
            <View style={[styles.tiles, styles.groupTiles]}>
              <StatTile label="Nights" value={String(stats.gamesPlayed)} caption={`${stats.wins} won`} />
              <StatTile label="Win rate" value={`${stats.winRate}%`} />
              <StatTile
                label="Best night"
                value={formatMoney(stats.bestGame, { signed: true })}
                tone={stats.bestGame > 0 ? 'win' : 'neutral'}
              />
            </View>
          )
        ) : null}
      </Card>
    </Pressable>
  );
}

/** 1st, 2nd, 3rd, 11th, 21st. */
function ordinal(place: number): string {
  const teens = place % 100 >= 11 && place % 100 <= 13;
  const ending = teens ? 'th' : (['th', 'st', 'nd', 'rd'][place % 10] ?? 'th');
  return `${place}${ending}`;
}

const styles = StyleSheet.create({
  refresh: { width: 44, height: 44, marginRight: spacing(2), alignItems: 'center', justifyContent: 'center' },
  refreshPressed: { opacity: 0.5 },
  stale: { marginBottom: spacing(4) },
  greeting: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing(5) },
  greetingText: { flex: 1 },
  hello: { ...font.title, color: colors.ink },
  sub: { ...font.small, color: colors.inkMuted, marginTop: 2 },

  heroCard: { backgroundColor: colors.felt, borderColor: colors.feltDeep },
  heroLabel: { ...font.caption, color: colors.gold },
  heroAmount: { fontSize: 38, fontWeight: '700', color: colors.white, marginTop: spacing(1) },
  heroSplit: {
    flexDirection: 'row',
    marginTop: spacing(4),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.feltSoft,
    paddingTop: spacing(3),
  },
  heroSplitItem: { flex: 1 },
  heroDivider: { width: StyleSheet.hairlineWidth, backgroundColor: colors.feltSoft },
  heroSplitLabel: { ...font.small, color: colors.goldSoft, opacity: 0.75 },
  heroSplitValue: { ...font.heading, color: colors.white, marginTop: 2 },
  heroEmpty: { ...font.small, color: colors.goldSoft, opacity: 0.85, marginTop: spacing(3), lineHeight: 19 },
  tiles: { flexDirection: 'row', gap: spacing(2) },

  invitation: { marginBottom: spacing(4), borderColor: colors.gold },
  answers: { flexDirection: 'row', gap: spacing(2), marginTop: spacing(3) },
  answer: { flex: 1 },

  groupCard: { marginBottom: spacing(3) },
  groupPressed: { opacity: 0.6 },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: spacing(2) },
  groupNameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(2) },
  groupName: { ...font.heading, color: colors.ink, flexShrink: 1 },
  groupTiles: { marginTop: spacing(3) },
  groupEmpty: { ...font.small, color: colors.inkMuted, marginTop: spacing(2) },

  gameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing(4),
    paddingVertical: spacing(3.5),
  },
  gameRowDivided: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  gameRowBody: { flex: 1, marginRight: spacing(3) },
  gameTitle: { ...font.bodyStrong, color: colors.ink },
  gameMeta: { ...font.small, color: colors.inkMuted, marginTop: 1 },
  pressed: { opacity: 0.6, backgroundColor: colors.surfaceMuted },

  cta: { marginTop: spacing(5) },
  stats: { marginTop: spacing(3) },
  footprint: {
    ...font.small,
    color: colors.inkFaint,
    textAlign: 'center',
    marginTop: spacing(6),
  },
});
