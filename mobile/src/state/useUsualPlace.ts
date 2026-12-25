import { useEffect } from 'react';
import { useAuth } from './AuthContext';

/**
 * Fills in where the group played last, since that is usually where it plays
 * next. Only a head start: anything typed in the meantime stays, and if it
 * cannot be looked up the field is simply left empty.
 */
export function useUsualPlace(
  setPlace: (update: (current: string) => string) => void,
  enabled = true,
): void {
  const { api } = useAuth();
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    api.games({ limit: 1 }).then(
      ({ games }) => {
        const place = games[0]?.location;
        if (!cancelled && place) setPlace((current) => current || place);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [api, enabled, setPlace]);
}
