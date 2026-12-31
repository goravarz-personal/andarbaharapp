import React, { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { Screen } from '../components/Screen';
import { Button, Card, TextField } from '../components';
import { useAuth } from '../state/AuthContext';
import { ApiError } from '../api/client';
import { looksLikeANumber } from '../utils/phone';
import { openPrivacyPolicy } from '../utils/webPages';
import { colors, font, spacing } from '../theme';

/** An account of your own, without waiting for an admin to make one. */
export function SignUpScreen() {
  const { signUp } = useAuth();
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (busy) return;
    setError(null);

    const missing: Record<string, string> = {};
    if (!displayName.trim()) missing.displayName = 'What should the others call you?';
    if (username.trim().length < 3) missing.username = 'Pick at least 3 characters.';
    if (phone.trim() && !looksLikeANumber(phone)) missing.phone = 'That does not look like a mobile number yet.';
    if (password.length < 6) missing.password = 'Pick at least 6 characters.';
    setFieldErrors(missing);
    if (Object.keys(missing).length > 0) return;

    setBusy(true);
    try {
      await signUp({
        displayName: displayName.trim(),
        username: username.trim().toLowerCase(),
        phone: phone.trim() || undefined,
        password,
      });
    } catch (caught) {
      if (caught instanceof ApiError && caught.fields) setFieldErrors(caught.fields);
      setError(caught instanceof ApiError ? caught.message : 'Could not create the account.');
      setBusy(false);
    }
  }

  return (
    <Screen footer={<Button label="Create my account" onPress={submit} loading={busy} />}>
      <Card>
        <TextField
          label="Your name"
          value={displayName}
          onChangeText={setDisplayName}
          autoCapitalize="words"
          autoComplete="name"
          placeholder="Ravi Kumar"
          error={fieldErrors.displayName}
        />
        <TextField
          label="Username"
          value={username}
          onChangeText={setUsername}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username-new"
          placeholder="ravi"
          error={fieldErrors.username}
          hint="What you sign in with, and what a group invites you by."
        />
        <TextField
          label="Mobile number (optional)"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          autoComplete="tel"
          placeholder="98765 43210"
          error={fieldErrors.phone}
          hint="For the night's results on WhatsApp. Only people in a group with you see it."
        />
        <TextField
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          error={fieldErrors.password}
          hint="At least 6 characters."
          onSubmitEditing={submit}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </Card>
      <Button
        label="What we keep, and why"
        variant="ghost"
        style={styles.privacy}
        onPress={() => void openPrivacyPolicy()}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  privacy: { marginTop: spacing(3) },
  error: { ...font.small, color: colors.loss, marginTop: -spacing(1) },
});
