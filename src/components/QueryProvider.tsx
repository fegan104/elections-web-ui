'use client';

import { QueryClient, useQueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { useEffect, useState } from 'react';
import useFirebaseUser from '@/data/useFirebaseUser';
import { ELECTIONS_CACHE_MAX_AGE, PERSISTED_QUERY_ROOTS, SIGNED_IN_QUERY_ROOTS } from '@/data/queries';

/** localStorage key for the saved query cache. Bump `buster` below if the cached data's shape changes. */
const PERSIST_KEY = 'cascade.queryCache';

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000, // 1 minute
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  // No storage while rendering the static HTML: the persister then does nothing.
  const [persister] = useState(() =>
    createAsyncStoragePersister({
      storage: typeof window === 'undefined' ? undefined : window.localStorage,
      key: PERSIST_KEY,
      // Save soon after the list arrives, so a quick close still keeps it (the default waits 1s).
      throttleTime: 200,
    })
  );

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        maxAge: ELECTIONS_CACHE_MAX_AGE,
        buster: '1',
        dehydrateOptions: {
          // Save the signed-in user's elections list so it shows straight away next visit. Nothing else.
          shouldDehydrateQuery: (query) =>
            query.state.status === 'success' &&
            PERSISTED_QUERY_ROOTS.includes(String(query.queryKey[0])) &&
            Boolean(query.queryKey[1]), // only a signed-in user's list (keyed by uid)
        },
      }}
      // A saved list is only a placeholder: always refresh it once auth is ready.
      onSuccess={() => PERSISTED_QUERY_ROOTS.forEach((root) => queryClient.invalidateQueries({ queryKey: [root] }))}
    >
      <ClearUserDataOnSignOut />
      {children}
    </PersistQueryClientProvider>
  );
}

/**
 * Drops the signed-in user's data from memory (and so from the saved cache) when nobody is signed
 * in, so the next person on a shared device never sees it.
 */
function ClearUserDataOnSignOut() {
  const { status } = useFirebaseUser();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (status === 'unauthenticated') {
      SIGNED_IN_QUERY_ROOTS.forEach((root) => queryClient.removeQueries({ queryKey: [root] }));
    }
  }, [status, queryClient]);

  return null;
}
