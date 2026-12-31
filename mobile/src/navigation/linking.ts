import type { LinkingOptions } from '@react-navigation/native';
import type { RootStackParamList } from './types';

/**
 * Maps screens to URLs. On the web build this makes the address bar
 * meaningful and lets a refresh land you back where you were; on a phone it
 * makes andarbahar:// links open the right screen.
 */
export const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['andarbahar://'],
  config: {
    screens: {
      Login: 'login',
      SignUp: 'signup',
      Tabs: {
        screens: {
          Home: '',
          Games: 'games',
          Players: 'players',
          Profile: 'you',
        },
      },
      GameDetail: 'games/:gameId',
      GameEditor: 'games/edit',
      AddToGame: 'games/:gameId/add',
      Seat: 'games/:gameId/seat/:seatId',
      AddExpense: 'games/:gameId/expense',
      PlayerDetail: 'players/:playerId',
      AddPlayer: 'players/new',
      ManageRoster: 'roster',
      ChangeLog: 'changes',
      GroupStats: 'stats',
      NewGroup: 'group/new',
      GroupHome: 'group',
      SuperAdmin: 'superadmin',
      ChangePassword: 'password',
      AddPhone: 'phone',
      DeleteAccount: 'you/delete',
      ShareNight: 'games/:gameId/share',
      Poll: 'poll',
      ServerSettings: 'server',
    },
  },
};
