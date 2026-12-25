import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Screen } from '../components/Screen';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorNotice,
  LoadingView,
  Row,
  SegmentedControl,
  TextField,
} from '../components';
import { useApiQuery } from '../state/useApiQuery';
import { useAuth } from '../state/AuthContext';
import { plural } from '../utils/date';
import { confirm, notify } from '../utils/dialog';
import { colors, font, spacing } from '../theme';
import type { RootStackParamList } from '../navigation/types';
import type { AdminAccount, AdminGroup } from '../api/types';

type Tab = 'GROUPS' | 'ACCOUNTS';

/** Every group and every account, for whoever runs the app. */
export function SuperAdminScreen() {
  const [view, setView] = useState<Tab>('GROUPS');
  const [typed, setTyped] = useState('');
  /** What was typed, once typing has paused. */
  const [query, setQuery] = useState('');
  React.useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed]);

  return (
    <Screen>
      <SegmentedControl<Tab>
        value={view}
        onChange={setView}
        options={[
          { value: 'GROUPS', label: 'Groups' },
          { value: 'ACCOUNTS', label: 'Accounts' },
        ]}
      />
      <TextField
        label="Search"
        value={typed}
        onChangeText={setTyped}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={view === 'GROUPS' ? 'Group name' : 'Name or username'}
        style={styles.search}
      />
      {view === 'GROUPS' ? <Groups query={query} /> : <Accounts query={query} />}
    </Screen>
  );
}

function Groups({ query }: { query: string }) {
  const { openGroup } = useAuth();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { data, error, refetch } = useApiQuery<{ total: number; groups: AdminGroup[] }>(
    (api) => api.adminGroups(query),
    [query],
  );
  if (error) return <ErrorNotice message={error} onRetry={refetch} />;
  if (!data) return <LoadingView />;
  if (data.groups.length === 0) return <Nothing what="groups" />;

  return (
    <>
      <Card padded={false} style={styles.rows}>
        {data.groups.map((group, index) => (
          <Row
            key={group.id}
            title={group.name}
            subtitle={
              `${plural(group.players, 'player')} · ${plural(group.games, 'night')}` +
              (group.admins.length > 0 ? ` · run by ${group.admins.join(', ')}` : ' · no admin')
            }
            onPress={() => {
              openGroup(group);
              navigation.navigate('GroupHome');
            }}
            last={index === data.groups.length - 1}
          />
        ))}
      </Card>
      <More shown={data.groups.length} total={data.total} />
    </>
  );
}

function Accounts({ query }: { query: string }) {
  const { api, user } = useAuth();
  const [working, setWorking] = useState<string | null>(null);
  const { data, error, refetch } = useApiQuery<{ total: number; users: AdminAccount[] }>(
    (client) => client.adminAccounts(query),
    [query],
  );
  if (error) return <ErrorNotice message={error} onRetry={refetch} />;
  if (!data) return <LoadingView />;
  if (data.users.length === 0) return <Nothing what="accounts" />;

  async function act(id: string, run: () => Promise<unknown>) {
    setWorking(id);
    try {
      await run();
      refetch();
    } catch (caught) {
      notify('That did not work', caught instanceof Error ? caught.message : 'Please try again.');
    } finally {
      setWorking(null);
    }
  }

  function resetPassword({ id, displayName, username }: AdminAccount) {
    confirm({
      title: `Reset ${displayName}'s password?`,
      message: 'They are signed out everywhere, and you get a temporary password to pass on.',
      confirmLabel: 'Reset it',
      onConfirm: () =>
        void act(id, async () => {
          const { password } = await api.resetAccountPassword(id);
          notify(
            'New temporary password',
            `${displayName} signs in with:\n\nUsername: ${username}\nPassword: ${password}\n\nThey will be asked to change it.`,
          );
        }),
    });
  }

  function toggleActive({ id, displayName, isActive }: AdminAccount) {
    confirm({
      title: isActive ? `Switch ${displayName}'s account off?` : `Switch ${displayName} back on?`,
      message: isActive
        ? 'They cannot sign in to any group. A group they were the only admin of gets a new one.'
        : 'They will be able to sign in again.',
      confirmLabel: isActive ? 'Switch off' : 'Switch on',
      destructive: isActive,
      onConfirm: () => void act(id, () => api.updateAccount(id, { isActive: !isActive })),
    });
  }

  function toggleSuperAdmin({ id, displayName, isSuperAdmin }: AdminAccount) {
    confirm({
      title: isSuperAdmin
        ? `Stop ${displayName} being a SuperAdmin?`
        : `Make ${displayName} a SuperAdmin?`,
      message: isSuperAdmin
        ? 'They keep whatever they are in their own groups.'
        : 'They will be able to see and change everything in every group, and manage every account.',
      confirmLabel: isSuperAdmin ? 'Remove' : 'Make SuperAdmin',
      destructive: !isSuperAdmin,
      onConfirm: () => void act(id, () => api.updateAccount(id, { isSuperAdmin: !isSuperAdmin })),
    });
  }

  return (
    <>
      {data.users.map((account) => (
        <Card key={account.id} style={[styles.account, working === account.id && styles.busy]}>
          <View style={styles.head}>
            <Avatar name={account.displayName} color={account.avatarColor} size={38} />
            <View style={styles.headText}>
              <View style={styles.nameRow}>
                <Text style={styles.name} numberOfLines={1}>
                  {account.displayName}
                  {account.id === user?.id ? ' (you)' : ''}
                </Text>
                {account.isSuperAdmin ? <Badge label="SuperAdmin" tone="felt" /> : null}
                {!account.isActive ? <Badge label="Off" tone="loss" /> : null}
              </View>
              <Text style={styles.meta}>
                @{account.username} ·{' '}
                {account.groups.length === 0
                  ? 'in no group'
                  : account.groups
                      .map(({ name, role }) => (role === 'ADMIN' ? `${name} (admin)` : name))
                      .join(', ')}
              </Text>
            </View>
          </View>
          {account.id === user?.id ? null : (
            <View style={styles.actions}>
              <Button
                label="Reset password"
                variant="ghost"
                icon="key-outline"
                onPress={() => resetPassword(account)}
              />
              <Button
                label={account.isActive ? 'Switch off' : 'Switch on'}
                variant="ghost"
                icon={account.isActive ? 'pause-circle-outline' : 'play-circle-outline'}
                onPress={() => toggleActive(account)}
              />
              <Button
                label={account.isSuperAdmin ? 'Remove SuperAdmin' : 'Make SuperAdmin'}
                variant="ghost"
                icon="shield-checkmark-outline"
                onPress={() => toggleSuperAdmin(account)}
              />
            </View>
          )}
        </Card>
      ))}
      <More shown={data.users.length} total={data.total} />
    </>
  );
}

function Nothing({ what }: { what: string }) {
  return (
    <Card>
      <EmptyState icon="search-outline" title={`No ${what} found`} />
    </Card>
  );
}

function More({ shown, total }: { shown: number; total: number }) {
  if (total <= shown) return null;
  return (
    <Text style={styles.more}>
      Showing the newest {shown} of {total}. Search to find the rest.
    </Text>
  );
}

const styles = StyleSheet.create({
  search: { marginTop: spacing(4) },
  rows: { paddingHorizontal: spacing(4) },
  account: { marginBottom: spacing(3), gap: spacing(2) },
  busy: { opacity: 0.5 },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing(3) },
  headText: { flex: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(2) },
  name: { ...font.bodyStrong, color: colors.ink, flexShrink: 1 },
  meta: { ...font.small, color: colors.inkMuted, marginTop: 1 },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  more: { ...font.small, color: colors.inkFaint, textAlign: 'center', marginTop: spacing(3) },
});
