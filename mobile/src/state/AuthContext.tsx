import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ApiClient, ApiError } from '../api/client';
import type { GroupRef, MyGroup, Player } from '../api/types';
import { guessApiUrl } from './apiUrl';
import { STORAGE_KEYS, clearStored, getStored, setStored } from './storage';

type Status = 'loading' | 'signedOut' | 'signedIn';

/** How long to wait for an answer before saying why nothing is happening. */
const SAY_SO_AFTER_MS = 2_500;
/** A sleeping server can take a minute to answer; past this it is not going to. */
const GIVE_UP_AFTER_MS = 75_000;
const RETRY_DELAYS_MS = [2_000, 4_000, 8_000, 10_000];

/** No answer, or a server that is starting up or overloaded: worth another go. */
function isTemporary(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 0 || error.status === 429 || error.status >= 500)
  );
}

interface AuthValue {
  status: Status;
  /** Still loading because the server has not answered yet. */
  waitingForServer: boolean;
  /** Stops waiting and shows the sign-in screen, without forgetting the session. */
  stopWaiting: () => void;
  user: Player | null;
  apiUrl: string;
  api: ApiClient;
  /** The groups they are in. */
  groups: MyGroup[];
  /** The one the Games, Players and stats screens are showing. Null if they are in none. */
  group: GroupRef | null;
  /** Switches those screens to another group. */
  openGroup: (group: GroupRef) => void;
  /** Takes on a fresher list of groups than the one from signing in. */
  setGroups: (groups: MyGroup[]) => void;
  /** Whether they can change things in the current group. */
  isAdmin: boolean;
  /** Should be asked for a mobile number: there is none, and they have not said no. */
  mustAddPhone: boolean;
  /** Carries on without a number, and does not ask again on this device. */
  skipPhone: () => void;
  signIn: (username: string, password: string) => Promise<void>;
  signUp: (details: Parameters<ApiClient['signUp']>[0]) => Promise<void>;
  signOut: () => Promise<void>;
  setApiUrl: (url: string) => Promise<void>;
  refreshUser: () => Promise<void>;
  /** Keeps the session alive across a password change, which retires old tokens. */
  applyNewToken: (token: string, user: Player) => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [waitingForServer, setWaitingForServer] = useState(false);
  const cancelRestore = useRef<() => void>(() => undefined);
  const [user, setUser] = useState<Player | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [apiUrl, setApiUrlState] = useState<string>(guessApiUrl());

  const [groups, setGroups] = useState<MyGroup[]>([]);
  const [noPhoneFor, setNoPhoneFor] = useState<string | null>(null);
  const [picked, setPicked] = useState<GroupRef | null>(null);

  // Their own list wins, so a new name shows up and a group they have left goes
  // away. A SuperAdmin can also be looking at one they are not in.
  const mine = groups.find((candidate) => candidate.id === picked?.id);
  const group: GroupRef | null = mine ?? (user?.isSuperAdmin && picked?.name ? picked : groups[0] ?? null);
  const isAdmin =
    group !== null &&
    (user?.isSuperAdmin === true || groups.find(({ id }) => id === group.id)?.role === 'ADMIN');

  const groupId = group?.id ?? null;
  const api = useMemo(() => new ApiClient(apiUrl, token, groupId), [apiUrl, token, groupId]);

  const openGroup = useCallback((next: GroupRef) => {
    setPicked({ id: next.id, name: next.name });
    void setStored(STORAGE_KEYS.groupId, next.id);
  }, []);

  // Restore the previous session on launch. A server that is asleep or out of
  // reach says nothing about whether somebody is signed in, so only a definite
  // refusal ends the session - anything else is waited out.
  useEffect(() => {
    let cancelled = false;
    let attempt: AbortController | null = null;
    let wake: () => void = () => undefined;
    const sayingSo = setTimeout(() => {
      if (!cancelled) setWaitingForServer(true);
    }, SAY_SO_AFTER_MS);

    const cancel = () => {
      cancelled = true;
      clearTimeout(sayingSo);
      attempt?.abort();
      wake();
    };
    cancelRestore.current = cancel;

    (async () => {
      const [storedUrl, storedToken, storedGroupId, storedNoPhoneFor] = await Promise.all([
        getStored(STORAGE_KEYS.apiUrl),
        getStored(STORAGE_KEYS.token),
        getStored(STORAGE_KEYS.groupId),
        getStored(STORAGE_KEYS.noPhoneFor),
      ]);
      if (cancelled) return;

      const url = storedUrl ?? guessApiUrl();
      setApiUrlState(url);
      setNoPhoneFor(storedNoPhoneFor);

      const settle = (next: Status) => {
        clearTimeout(sayingSo);
        setWaitingForServer(false);
        setStatus(next);
      };

      if (!storedToken) return settle('signedOut');

      const client = new ApiClient(url, storedToken);
      for (let tries = 0; !cancelled; tries += 1) {
        attempt = new AbortController();
        const controller = attempt;
        const timeout = setTimeout(() => controller.abort(), GIVE_UP_AFTER_MS);
        try {
          const response = await client.me(controller.signal);
          if (cancelled) return;
          setToken(storedToken);
          setUser(response.user);
          setGroups(response.groups ?? []);
          // Only the id is kept; the name comes from the list of groups.
          if (storedGroupId) setPicked({ id: storedGroupId, name: '' });
          return settle('signedIn');
        } catch (error) {
          if (cancelled) return;
          if (!isTemporary(error)) {
            if (error instanceof ApiError && error.isAuthError) {
              await clearStored(STORAGE_KEYS.token);
            }
            return settle('signedOut');
          }
          setWaitingForServer(true);
          const delay = RETRY_DELAYS_MS[Math.min(tries, RETRY_DELAYS_MS.length - 1)];
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, delay);
            wake = () => {
              clearTimeout(timer);
              resolve();
            };
          });
        } finally {
          clearTimeout(timeout);
        }
      }
    })();

    return cancel;
  }, []);

  const stopWaiting = useCallback(() => {
    cancelRestore.current();
    setWaitingForServer(false);
    setStatus('signedOut');
  }, []);

  const begin = useCallback(async (session: Awaited<ReturnType<ApiClient['login']>>) => {
    await setStored(STORAGE_KEYS.token, session.token);
    setToken(session.token);
    setUser(session.user);
    setGroups(session.groups ?? []);
    setStatus('signedIn');
  }, []);

  const skipPhoneFor = useCallback((userId: string) => {
    setNoPhoneFor(userId);
    void setStored(STORAGE_KEYS.noPhoneFor, userId);
  }, []);

  const signIn = useCallback(
    async (username: string, password: string) =>
      begin(await new ApiClient(apiUrl).login(username, password)),
    [apiUrl, begin],
  );

  const signUp = useCallback(
    async (details: Parameters<ApiClient['signUp']>[0]) => {
      const session = await new ApiClient(apiUrl).signUp(details);
      // They were just asked, on the form.
      if (!details.phone) skipPhoneFor(session.user.id);
      await begin(session);
    },
    [apiUrl, begin, skipPhoneFor],
  );

  const signOut = useCallback(async () => {
    await Promise.all([clearStored(STORAGE_KEYS.token), clearStored(STORAGE_KEYS.groupId)]);
    setToken(null);
    setUser(null);
    setGroups([]);
    setPicked(null);
    setStatus('signedOut');
  }, []);

  const setApiUrl = useCallback(async (url: string) => {
    await setStored(STORAGE_KEYS.apiUrl, url);
    setApiUrlState(url);
  }, []);

  const refreshUser = useCallback(async () => {
    if (!token) return;
    try {
      const response = await api.me();
      setUser(response.user);
      setGroups(response.groups ?? []);
    } catch (error) {
      if (error instanceof ApiError && error.isAuthError) await signOut();
    }
  }, [api, token, signOut]);

  const applyNewToken = useCallback(async (nextToken: string, nextUser: Player) => {
    await setStored(STORAGE_KEYS.token, nextToken);
    setToken(nextToken);
    setUser(nextUser);
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      status,
      waitingForServer,
      stopWaiting,
      user,
      apiUrl,
      api,
      groups,
      group,
      openGroup,
      setGroups,
      isAdmin,
      mustAddPhone: user !== null && user.mustAddPhone && noPhoneFor !== user.id,
      skipPhone: () => {
        if (user) skipPhoneFor(user.id);
      },
      signIn,
      signUp,
      signOut,
      setApiUrl,
      refreshUser,
      applyNewToken,
    }),
    [status, waitingForServer, stopWaiting, user, apiUrl, api, groups, group, openGroup, isAdmin, noPhoneFor, skipPhoneFor, signIn, signUp, signOut, setApiUrl, refreshUser, applyNewToken],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside an AuthProvider.');
  return context;
}
