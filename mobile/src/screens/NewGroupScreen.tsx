import React, { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Screen } from '../components/Screen';
import { Button, Card, TextField } from '../components';
import { useAuth } from '../state/AuthContext';
import { colors, font, spacing } from '../theme';
import type { RootStackParamList } from '../navigation/types';

/** Starting a group. Whoever does is its admin. */
export function NewGroupScreen() {
  const { api, groups, setGroups, openGroup } = useAuth();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (busy) return;
    if (!name.trim()) return setError('Give the group a name.');
    setError(null);
    setBusy(true);
    try {
      const { group } = await api.createGroup(name.trim());
      setGroups([...groups, group]);
      openGroup(group);
      navigation.replace('GroupHome');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not start the group.');
      setBusy(false);
    }
  }

  return (
    <Screen footer={<Button label="Start the group" onPress={submit} loading={busy} />}>
      <Card>
        <TextField
          label="Group name"
          value={name}
          onChangeText={setName}
          placeholder="Saturday Regulars"
          autoCapitalize="words"
          autoFocus
          error={error ?? undefined}
          onSubmitEditing={submit}
        />
        <Text style={styles.note}>
          You will be its admin, and can add players and make others admins too. Its games and stats
          are only seen by the people in it.
        </Text>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  note: { ...font.small, color: colors.inkMuted, lineHeight: 19, marginTop: -spacing(1) },
});
