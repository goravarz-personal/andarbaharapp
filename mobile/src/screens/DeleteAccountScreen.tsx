import React, { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { Screen } from '../components/Screen';
import { Button, Card, TextField } from '../components';
import { useAuth } from '../state/AuthContext';
import { ApiError } from '../api/client';
import { confirm } from '../utils/dialog';
import { colors, font, spacing } from '../theme';

/** Deleting your own account, from inside the app. Both app stores insist on it. */
export function DeleteAccountScreen() {
  const { api, signOut } = useAuth();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function remove() {
    setBusy(true);
    try {
      await api.deleteAccount(password);
      await signOut();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not delete your account.');
      setBusy(false);
    }
  }

  function submit() {
    if (busy) return;
    setError(null);
    if (!password) return setError('Enter your password.');
    confirm({
      title: 'Delete your account?',
      message: 'This cannot be undone.',
      cancelLabel: 'Keep it',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: () => void remove(),
    });
  }

  return (
    <Screen>
      <Card style={styles.notice}>
        <Text style={styles.title}>What happens</Text>
        <Text style={styles.text}>
          Your name, username, mobile number, email and password are deleted, and you leave every
          group.
        </Text>
        <Text style={styles.text}>
          Nights you played stay in the group&apos;s records, because the other players&apos; totals
          depend on them. They will say &quot;Former player&quot; instead of your name. The change log
          that group admins can see is kept as it was written, so your name can still appear there.
        </Text>
        <Text style={styles.text}>
          If you are a group&apos;s only admin, the player with the most nights takes over.
        </Text>
      </Card>

      <Card>
        <TextField
          label="Your password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="current-password"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Button label="Delete my account" variant="danger" onPress={submit} loading={busy} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  notice: { marginBottom: spacing(4) },
  title: { ...font.heading, color: colors.ink },
  text: { ...font.small, color: colors.inkMuted, marginTop: spacing(2), lineHeight: 20 },
  error: { ...font.small, color: colors.loss, marginBottom: spacing(3) },
});
