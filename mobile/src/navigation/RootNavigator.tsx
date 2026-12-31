import React from 'react';
import { StyleSheet, View } from 'react-native';
import { NavigationContainer, DefaultTheme, type Theme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../state/AuthContext';
import { LoadingView } from '../components';
import { colors, font } from '../theme';
import { linking } from './linking';
import type { RootStackParamList, TabParamList } from './types';

import { LoginScreen } from '../screens/LoginScreen';
import { SignUpScreen } from '../screens/SignUpScreen';
import { NewGroupScreen } from '../screens/NewGroupScreen';
import { GroupHomeScreen } from '../screens/GroupHomeScreen';
import { SuperAdminScreen } from '../screens/SuperAdminScreen';
import { ServerSettingsScreen } from '../screens/ServerSettingsScreen';
import { DashboardScreen } from '../screens/DashboardScreen';
import { GamesScreen } from '../screens/GamesScreen';
import { GameDetailScreen } from '../screens/GameDetailScreen';
import { GameEditorScreen } from '../screens/GameEditorScreen';
import { AddExpenseScreen } from '../screens/AddExpenseScreen';
import { AddToGameScreen } from '../screens/AddToGameScreen';
import { SeatScreen } from '../screens/SeatScreen';
import { PlayersScreen } from '../screens/PlayersScreen';
import { PlayerDetailScreen } from '../screens/PlayerDetailScreen';
import { AddPlayerScreen } from '../screens/AddPlayerScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { ChangePasswordScreen } from '../screens/ChangePasswordScreen';
import { DeleteAccountScreen } from '../screens/DeleteAccountScreen';
import { AddPhoneScreen } from '../screens/AddPhoneScreen';
import { ShareNightScreen } from '../screens/ShareNightScreen';
import { PollScreen } from '../screens/PollScreen';
import { ManageRosterScreen } from '../screens/ManageRosterScreen';
import { ChangeLogScreen } from '../screens/ChangeLogScreen';
import { WaitingForServer } from '../screens/WaitingForServer';
import { GroupStatsScreen } from '../screens/GroupStatsScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tabs = createBottomTabNavigator<TabParamList>();

const navTheme: Theme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: colors.felt,
    background: colors.background,
    card: colors.surface,
    text: colors.ink,
    border: colors.line,
  },
};

const TAB_ICONS: Record<keyof TabParamList, { on: keyof typeof Ionicons.glyphMap; off: keyof typeof Ionicons.glyphMap }> = {
  Home: { on: 'home', off: 'home-outline' },
  Games: { on: 'dice', off: 'dice-outline' },
  Players: { on: 'people', off: 'people-outline' },
  Profile: { on: 'person-circle', off: 'person-circle-outline' },
};

function MainTabs() {
  return (
    <Tabs.Navigator
      screenOptions={({ route }) => ({
        headerTitleStyle: styles.headerTitle,
        headerStyle: styles.header,
        headerShadowVisible: false,
        tabBarActiveTintColor: colors.felt,
        tabBarInactiveTintColor: colors.inkFaint,
        tabBarStyle: styles.tabBar,
        tabBarLabelStyle: styles.tabLabel,
        tabBarIcon: ({ focused, color, size }) => {
          const icons = TAB_ICONS[route.name];
          return <Ionicons name={focused ? icons.on : icons.off} size={size - 2} color={color} />;
        },
      })}
    >
      <Tabs.Screen
        name="Home"
        component={DashboardScreen}
        // The header says the app name; the tab just says where you are.
        options={{ title: 'AndarBahar', tabBarLabel: 'Home' }}
      />
      <Tabs.Screen name="Games" component={GamesScreen} options={{ title: 'Games' }} />
      <Tabs.Screen name="Players" component={PlayersScreen} options={{ title: 'Players' }} />
      <Tabs.Screen name="Profile" component={ProfileScreen} options={{ title: 'You' }} />
    </Tabs.Navigator>
  );
}

export function RootNavigator() {
  const { status, user, mustAddPhone, waitingForServer } = useAuth();

  if (status === 'loading') {
    return (
      <View style={styles.splash}>
        {waitingForServer ? <WaitingForServer /> : <LoadingView label="" />}
      </View>
    );
  }

  // Someone signed in with a password an admin handed them has one job first.
  const mustChangePassword = status === 'signedIn' && user?.mustChangePassword;
  // Then they are asked, once, for a number to send the night's results to.
  // Nothing else shows until the first is done and the second is answered.
  //
  // Both screens are in the main stack too, for opening by choice. The
  // navigationKey says the wall is a different screen from that one, so once
  // the job is done it goes away and the app starts at Home. Without it people
  // are left on the form they just filled in, and moving them off it afterwards
  // crashes the Android app.
  const needsPhone = status === 'signedIn' && !mustChangePassword && mustAddPhone;

  return (
    <NavigationContainer theme={navTheme} linking={linking}>
      <Stack.Navigator
        screenOptions={{
          headerTitleStyle: styles.headerTitle,
          headerStyle: styles.header,
          headerShadowVisible: false,
          headerTintColor: colors.felt,
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: styles.screen,
        }}
      >
        {status === 'signedOut' ? (
          <>
            <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
            <Stack.Screen name="SignUp" component={SignUpScreen} options={{ title: 'Create an account' }} />
            <Stack.Screen
              name="ServerSettings"
              component={ServerSettingsScreen}
              options={{ title: 'Server' }}
            />
          </>
        ) : mustChangePassword ? (
          <Stack.Screen
            navigationKey="wall"
            name="ChangePassword"
            component={ChangePasswordScreen}
            initialParams={{ forced: true }}
            options={{ title: 'Set your password', headerBackVisible: false }}
          />
        ) : needsPhone ? (
          <Stack.Screen
            navigationKey="wall"
            name="AddPhone"
            component={AddPhoneScreen}
            initialParams={{ forced: true }}
            options={{ title: 'Your mobile number', headerBackVisible: false }}
          />
        ) : (
          <>
            <Stack.Screen name="Tabs" component={MainTabs} options={{ headerShown: false }} />
            <Stack.Screen name="GameDetail" component={GameDetailScreen} options={{ title: 'Game' }} />
            <Stack.Screen name="GameEditor" component={GameEditorScreen} options={{ title: 'Start a game night' }} />
            <Stack.Screen name="AddToGame" component={AddToGameScreen} options={{ title: 'Add a player' }} />
            <Stack.Screen name="Seat" component={SeatScreen} options={{ title: 'Player' }} />
            <Stack.Screen name="AddExpense" component={AddExpenseScreen} options={{ title: 'Add an expense' }} />
            <Stack.Screen name="PlayerDetail" component={PlayerDetailScreen} options={{ title: 'Player' }} />
            <Stack.Screen name="AddPlayer" component={AddPlayerScreen} options={{ title: 'New player' }} />
            <Stack.Screen name="ManageRoster" component={ManageRosterScreen} options={{ title: 'Roster' }} />
            <Stack.Screen name="ChangeLog" component={ChangeLogScreen} options={{ title: 'Change log' }} />
            <Stack.Screen name="GroupStats" component={GroupStatsScreen} options={{ title: 'Group stats' }} />
            <Stack.Screen name="NewGroup" component={NewGroupScreen} options={{ title: 'Start a group' }} />
            <Stack.Screen name="GroupHome" component={GroupHomeScreen} options={{ title: 'Group' }} />
            <Stack.Screen name="SuperAdmin" component={SuperAdminScreen} options={{ title: 'SuperAdmin' }} />
            <Stack.Screen name="ChangePassword" component={ChangePasswordScreen} options={{ title: 'Change password' }} />
            <Stack.Screen name="AddPhone" component={AddPhoneScreen} options={{ title: 'Your mobile number' }} />
            <Stack.Screen name="DeleteAccount" component={DeleteAccountScreen} options={{ title: 'Delete my account' }} />
            <Stack.Screen name="ShareNight" component={ShareNightScreen} options={{ title: 'Send the summary' }} />
            <Stack.Screen name="Poll" component={PollScreen} options={{ title: 'Who is coming?' }} />
            <Stack.Screen name="ServerSettings" component={ServerSettingsScreen} options={{ title: 'Server' }} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  splash: { flex: 1, backgroundColor: colors.background, justifyContent: 'center' },
  screen: { backgroundColor: colors.background },
  header: { backgroundColor: colors.background },
  headerTitle: { ...font.heading, color: colors.ink },
  tabBar: {
    backgroundColor: colors.surface,
    borderTopColor: colors.line,
  },
  tabLabel: { fontSize: 11, fontWeight: '600' },
});
