import React, { type ComponentType } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Card, EmptyState } from '.';
import { Screen } from './Screen';
import { useAuth } from '../state/AuthContext';
import type { RootStackParamList } from '../navigation/types';

/**
 * Wraps a screen that is about one group. Changing group starts it afresh, so
 * one group's numbers are never on show under another's name, and somebody in
 * no group at all is told what to do about it.
 */
export function inGroup(Body: ComponentType) {
  return function InGroup() {
    const { group } = useAuth();
    return group ? <Body key={group.id} /> : <NoGroup />;
  };
}

function NoGroup() {
  const { user } = useAuth();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  return (
    <Screen>
      <Card>
        <EmptyState
          icon="people-outline"
          title="You are not in a group yet"
          message={`Start one and add your friends, or ask an admin to invite ${user ? `@${user.username}` : 'you'}.`}
          action="Start a group"
          onAction={() => navigation.navigate('NewGroup')}
        />
      </Card>
    </Screen>
  );
}
