import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Screen } from '../components/Screen';
import { Button, Card, ErrorNotice, LoadingView, SectionHeader } from '../components';
import { inGroup } from '../components/inGroup';
import { useApiQuery } from '../state/useApiQuery';
import { useAuth } from '../state/AuthContext';
import { formatDate, formatTime, plural } from '../utils/date';
import { notify } from '../utils/dialog';
import { colors, font, spacing } from '../theme';
import type { ChangePage, DeletedGame } from '../api/types';

/** Admin-only: the nights that can be brought back, and who changed what. */
export const ChangeLogScreen = inGroup(function ChangeLog() {
  const { api } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const { data, loading, error, refreshing, refetch, setData } = useApiQuery<{
    deleted: DeletedGame[];
    log: ChangePage;
  }>(async (client) => {
    const [{ games }, log] = await Promise.all([client.deletedGames(), client.changes()]);
    return { deleted: games, log };
  });

  if (loading && !data) return <LoadingView />;
  if (error && !data) return <Screen><ErrorNotice message={error} onRetry={refetch} /></Screen>;
  if (!data) return null;

  const { deleted, log } = data;

  async function restore(game: DeletedGame) {
    setBusy(game.id);
    try {
      await api.restoreGame(game.id);
      refetch();
    } catch (caught) {
      notify('Could not bring it back', caught instanceof Error ? caught.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  }

  async function showOlder() {
    setBusy('older');
    try {
      const older = await api.changes(log.changes[log.changes.length - 1]?.id);
      setData({
        deleted,
        log: { changes: [...log.changes, ...older.changes], hasMore: older.hasMore },
      });
    } catch (caught) {
      notify('Could not load more', caught instanceof Error ? caught.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <Screen onRefresh={refetch} refreshing={refreshing}>
      {deleted.length > 0 ? (
        <>
          <SectionHeader title={`Deleted nights (${deleted.length})`} />
          <Card padded={false}>
            {deleted.map((game, index) => (
              <View key={game.id} style={[styles.deleted, index < deleted.length - 1 && styles.divided]}>
                <View style={styles.body}>
                  <Text style={styles.summary} numberOfLines={1}>{game.title ?? 'Game night'}</Text>
                  <Text style={styles.meta}>
                    {formatDate(game.playedOn)} · {plural(game.playerCount, 'player')}
                  </Text>
                </View>
                <Button
                  label="Bring back"
                  variant="secondary"
                  loading={busy === game.id}
                  disabled={busy !== null}
                  onPress={() => void restore(game)}
                />
              </View>
            ))}
          </Card>
        </>
      ) : null}

      <SectionHeader title="What changed" />
      {log.changes.length === 0 ? (
        <Card>
          <Text style={styles.muted}>
            Nothing yet. Every change an admin makes from now on is listed here.
          </Text>
        </Card>
      ) : (
        <Card padded={false}>
          {log.changes.map((change, index) => (
            <View key={change.id} style={[styles.row, index < log.changes.length - 1 && styles.divided]}>
              <Text style={styles.summary}>{change.summary}</Text>
              <Text style={styles.meta}>
                {change.actorName} · {formatDate(change.at)}, {formatTime(change.at)}
              </Text>
              {change.game ? (
                <Text style={styles.meta}>
                  {change.game.title ?? 'Game night'}, {formatDate(change.game.playedOn)}
                </Text>
              ) : null}
            </View>
          ))}
        </Card>
      )}
      {log.hasMore ? (
        <Button
          label="Show older changes"
          variant="ghost"
          loading={busy === 'older'}
          disabled={busy !== null}
          onPress={() => void showOlder()}
          style={styles.older}
        />
      ) : null}
    </Screen>
  );
});

const styles = StyleSheet.create({
  deleted: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing(3),
    paddingHorizontal: spacing(4),
    paddingVertical: spacing(3),
  },
  body: { flex: 1 },
  row: { paddingHorizontal: spacing(4), paddingVertical: spacing(3) },
  divided: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  summary: { ...font.bodyStrong, color: colors.ink },
  meta: { ...font.small, color: colors.inkMuted, marginTop: 2 },
  muted: { ...font.small, color: colors.inkMuted, lineHeight: 20 },
  older: { marginTop: spacing(3) },
});
