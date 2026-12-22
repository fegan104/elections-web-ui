'use client';

import { QueryClient, useQueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider, removeOldestQuery } from '@tanstack/react-query-persist-client';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { useEffect, useState } from 'react';
import { readAuthHint } from '@/data/authHint';
import useFirebaseUser from '@/data/useFirebaseUser';
import { REFRESHED_QUERY_ROOTS, SAVED_QUERY_MAX_AGE, SAVED_QUERY_ROOTS, SIGNED_IN_QUERY_ROOTS } from '@/data/queries';

/** localStorage key for the saved query cache. Bump `buster` below if the cached data's shape changes. */
const PERSIST_KEY = 'cascade.queryCache';

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => {
    const client = new QueryClient({
      defaultOptions: {
        queries: {
          staleTime: 60 * 1000, // 1 minute
          refetchOnWindowFocus: false,
        },
      },
    });
    // Queries dropped from memory are dropped from storage too, so keep saved ones that no page is using.
    SAVED_QUERY_ROOTS.forEach((root) => client.setQueryDefaults([root], { gcTime: SAVED_QUERY_MAX_AGE }));
    return client;
  });

  // No storage while rendering the static HTML: the persister then does nothing.
  const [persister] = useState(() =>
    createAsyncStoragePersister({
      storage: typeof window === 'undefined' ? undefined : window.localStorage,
      key: PERSIST_KEY,
      // Save soon after data arrives, so a quick close still keeps it (the default waits 1s).
      throttleTime: 200,
      // When storage is full, forget the oldest data first.
      retry: removeOldestQuery,
    })
  );

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        maxAge: SAVED_QUERY_MAX_AGE,
        buster: '1',
        dehydrateOptions: {
          // Save what a signed-in user has opened so it shows straight away next visit. Nothing is
          // kept for signed-out visitors, who may be on a shared device.
          shouldDehydrateQuery: (query) =>
            readAuthHint() != null &&
            query.state.data !== undefined && // kept even if the last refresh failed
            SAVED_QUERY_ROOTS.includes(String(query.queryKey[0])) &&
            Boolean(query.queryKey[1]) && // the uid or election id
            query.state.dataUpdatedAt > Date.now() - SAVED_QUERY_MAX_AGE,
        },
      }}
      // Saved data is only shown while waiting: always refresh it.
      onSuccess={() => REFRESHED_QUERY_ROOTS.forEach((root) => queryClient.invalidateQueries({ queryKey: [root] }))}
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
      // Elections they opened stay in memory for the page on screen, but not on the device.
      try {
        localStorage.removeItem(PERSIST_KEY);
      } catch {
        // Storage blocked: nothing was saved.
      }
    }
  }, [status, queryClient]);

  return null;
}
