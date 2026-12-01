import type { Query, QueryClient } from '@tanstack/react-query';

const USER_SCOPED_ROOT_KEYS = new Set([
  'bookings',
  'user',
  'users',
  'auth',
  'tatkal',
  'waiting-room',
  'vwr',
  'fare',
  'payments',
  'profile',
]);

const PUBLIC_SUBKEYS_UNDER_BOOKINGS = new Set(['pnr']);

/**
 * Determines whether a TanStack Query cache entry holds user-scoped or authenticated data.
 * Public timetable and schedule queries (`['trains', ...]`, `['journeys', ...]`, PNR lookups)
 * return false so they remain cached across sign-out.
 */
export function isUserScopedQuery(query: Query): boolean {
  const key = query.queryKey;
  if (!Array.isArray(key) || key.length === 0) return false;
  const root = typeof key[0] === 'string' ? key[0].toLowerCase() : '';
  if (!USER_SCOPED_ROOT_KEYS.has(root)) {
    return false;
  }
  if (
    root === 'bookings' &&
    typeof key[1] === 'string' &&
    PUBLIC_SUBKEYS_UNDER_BOOKINGS.has(key[1].toLowerCase())
  ) {
    return false;
  }
  return true;
}

/**
 * Cancels and removes user-scoped TanStack Query caches and resets mutation state
 * without disturbing public train search or operational schedule caches.
 */
export function purgeUserScopedCaches(queryClient: QueryClient | null | undefined): void {
  if (!queryClient) return;
  void queryClient.cancelQueries({ predicate: isUserScopedQuery });
  queryClient.removeQueries({ predicate: isUserScopedQuery });
  queryClient.getMutationCache().clear();
}
