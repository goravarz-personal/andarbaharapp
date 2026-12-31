import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '../components/Screen';
import {
  Button,
  Card,
  ErrorNotice,
  LoadingView,
  Row,
  SectionHeader,
  StatTile,
  TextField,
} from '../components';
import { inGroup } from '../components/inGroup';
import { useApiQuery } from '../state/useApiQuery';
import { useAuth } from '../state/AuthContext';
import { confirm, notify } from '../utils/dialog';
import { plural } from '../utils/date';
import { formatMoney } from '../utils/money';
import { colors, spacing } from '../theme';
import type { RootStackParamList } from '../navigation/types';
import type { Dashboard } from '../api/types';

/** One group: how you are doing in it, and everything there is to do there. */
export const GroupHomeScreen = inGroup(function GroupHome() {
  const { api, group, groups, isAdmin, openGroup, refreshUser } = useAuth();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { data, loading, error, refreshing, refetch } = useApiQuery<Dashboard>((client) =>
    client.dashboard(),
  );
  /** The new name being typed, or null when it is not being changed. */
  const [renaming, setRenaming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const name = group?.name ?? '';
  React.useEffect(() => navigation.setOptions({ title: name }), [navigation, name]);

  if (loading && !data) return <LoadingView />;
  if (error && !data) return <Screen><ErrorNotice message={error} onRetry={refetch} /></Screen>;
  if (!data || !group) return null;

  const { stats, totals } = data;
  const isMember = groups.some(({ id }) => id === group.id);

  async function rename() {
    if (!group || !renaming?.trim()) return;
    setBusy(true);
    try {
      const { group: renamed } = await api.renameGroup(group.id, renaming.trim());
      openGroup(renamed);
      await refreshUser();
      setRenaming(null);
    } catch (caught) {
      notify('Could not rename it', caught instanceof Error ? caught.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function leave() {
    if (!group) return;
    const { id } = group;
    confirm({
      title: `Leave ${name}?`,
      message:
        'You will stop seeing its games and stats. The nights you played stay on its books.' +
        (isAdmin
          ? '\n\nIf you are its only admin, whoever has played the most nights takes over.'
          : ''),
      cancelLabel: 'Stay',
      confirmLabel: 'Leave',
      destructive: true,
      onConfirm: async () => {
        setBusy(true);
        try {
          const { newAdmin } = await api.leaveGroup(id);
          // Away from here first: once the list of groups changes, this screen
          // would be showing the next one.
          navigation.popTo('Tabs', { screen: 'Home' });
          await refreshUser();
          if (newAdmin) notify(`You left ${name}`, `${newAdmin.displayName} is its admin now.`);
        } catch (caught) {
          setBusy(false);
          notify('Could not leave', caught instanceof Error ? caught.message : 'Please try again.');
        }
      },
    });
  }

  return (
    <Screen onRefresh={refetch} refreshing={refreshing}>
      {isMember ? (
        <>
          <SectionHeader title="Your record here" />
          <View style={styles.tiles}>
            <StatTile
              label="Winnings"
              value={formatMoney(stats.netProfit, { signed: true })}
              tone={stats.netProfit > 0 ? 'win' : stats.netProfit < 0 ? 'loss' : 'neutral'}
            />
            <StatTile label="Nights" value={String(stats.gamesPlayed)} caption={`${stats.wins} won`} />
            <StatTile label="Win rate" value={`${stats.winRate}%`} />
          </View>
        </>
      ) : null}

      <SectionHeader title="The group" />
      <Card padded={false} style={styles.rows}>
        <Row
          title="Games"
          subtitle={plural(totals.games, 'night')}
          left={<Icon name="dice-outline" />}
          onPress={() => navigation.popTo('Tabs', { screen: 'Games' })}
        />
        <Row
          title="Players"
          subtitle={plural(totals.players, 'player')}
          left={<Icon name="people-outline" />}
          onPress={() => navigation.popTo('Tabs', { screen: 'Players' })}
        />
        <Row
          title="Group stats"
          subtitle="Every player and every night"
          left={<Icon name="stats-chart-outline" />}
          onPress={() => navigation.navigate('GroupStats')}
          last
        />
      </Card>

      {isAdmin ? (
        <>
          <SectionHeader title="Running it" />
          <Card padded={false} style={styles.rows}>
            <Row
              title="Add players"
              subtitle="Make a login, or invite somebody who has one"
              left={<Icon name="person-add-outline" />}
              onPress={() => navigation.navigate('AddPlayer')}
            />
            <Row
              title="Manage the roster"
              subtitle="Admins, passwords, who is still playing"
              left={<Icon name="shield-checkmark-outline" />}
              onPress={() => navigation.navigate('ManageRoster')}
            />
            <Row
              title="Change log and deleted nights"
              left={<Icon name="receipt-outline" />}
              onPress={() => navigation.navigate('ChangeLog')}
            />
            <Row
              title="Rename the group"
              left={<Icon name="pencil-outline" />}
              onPress={() => setRenaming(name)}
              last
            />
          </Card>
          {renaming !== null ? (
            <Card style={styles.rename}>
              <TextField
                label="Group name"
                value={renaming}
                onChangeText={setRenaming}
                autoCapitalize="words"
                autoFocus
                onSubmitEditing={() => void rename()}
              />
              <View style={styles.renameActions}>
                <Button
                  label="Cancel"
                  variant="ghost"
                  onPress={() => setRenaming(null)}
                  style={styles.renameButton}
                />
                <Button
                  label="Save"
                  onPress={() => void rename()}
                  loading={busy}
                  disabled={!renaming.trim()}
                  style={styles.renameButton}
                />
              </View>
            </Card>
          ) : null}
        </>
      ) : null}

      {isMember ? (
        <Button
          label="Leave this group"
          variant="ghost"
          icon="exit-outline"
          onPress={leave}
          disabled={busy}
          style={styles.leave}
        />
      ) : null}
    </Screen>
  );
});

function Icon({ name }: { name: keyof typeof Ionicons.glyphMap }) {
  return <Ionicons name={name} size={18} color={colors.feltSoft} />;
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', gap: spacing(2) },
  rows: { paddingHorizontal: spacing(4) },
  rename: { marginTop: spacing(3) },
  renameActions: { flexDirection: 'row', gap: spacing(2) },
  renameButton: { flex: 1 },
  leave: { marginTop: spacing(4) },
});
