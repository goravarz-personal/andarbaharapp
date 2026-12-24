import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Button } from '../components';
import { useAuth } from '../state/AuthContext';
import { colors, font, spacing } from '../theme';

/**
 * Shown while a signed-in person's app waits for the server to answer.
 *
 * The free server goes to sleep when nobody is using it, so the first person
 * to open the app waits for it. Saying so beats a blank screen, and beats
 * asking for a password that was never the problem.
 */
export function WaitingForServer() {
  const { stopWaiting } = useAuth();
  return (
    <View style={styles.wrap}>
      <ActivityIndicator color={colors.felt} size="large" />
      <Text style={styles.title} accessibilityRole="header">
        Waking up the server
      </Text>
      <Text style={styles.text} accessibilityLiveRegion="polite">
        You are still signed in. This can take a minute if nobody has used the app for a while. If it
        takes longer, check your internet connection.
      </Text>
      <Button label="Go to sign-in instead" variant="ghost" onPress={stopWaiting} style={styles.button} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingHorizontal: spacing(8) },
  title: { ...font.title, color: colors.ink, marginTop: spacing(5), textAlign: 'center' },
  text: {
    ...font.body,
    color: colors.inkMuted,
    marginTop: spacing(2),
    textAlign: 'center',
    lineHeight: 22,
    maxWidth: 340,
  },
  button: { marginTop: spacing(6) },
});
