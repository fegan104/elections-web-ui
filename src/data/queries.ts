import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Election, ElectionWinnersResponse, ElectionId, ElectionCandidate, ElectionUser } from '@/data/model/models';
import { auth, createUserWithEmailAndPassword } from './firebaseClient';
import useFirebaseUser, { useAuthHintUid } from './useFirebaseUser';
import { useQueryElectionId } from './useQueryParams';

const BASE_URL = process.env.NEXT_PUBLIC_API_URL;

// ============ Types ============

/** A candidate as sent when creating or editing an election. */
export interface CandidateInput {
  /** Set for a candidate that already exists (when editing). */
  id?: string;
  name: string;
  description?: string | null;
}

export interface CreateElectionRequest {
  name: string;
  candidates: CandidateInput[];
  /** Number of seats to fill. */
  numWinners: number;
  /** When the election closes itself (ms since the epoch), or null to close it by hand. */
  closesAt: number | null;
}

/** An open election's full new state. Only `closesAt` can change once someone has voted. */
export type EditElectionRequest = CreateElectionRequest;

/**
 * A failed API call. `code` is the API's machine-readable error (e.g. `already_voted`) when it sent
 * one, so screens can react to specific failures.
 */
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string | null, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Throws an [ApiError] for a non-2xx response, using the API's `{error, message}` body if there is one. */
async function throwIfNotOk(response: Response): Promise<void> {
  if (response.ok) return;
  let code: string | null = null;
  let message = `HTTP error! status: ${response.status}`;
  try {
    const body = await response.json();
    if (typeof body?.error === 'string') code = body.error;
    if (typeof body?.message === 'string' && body.message) message = body.message;
  } catch {
    // No JSON body: keep the generic message.
  }
  throw new ApiError(response.status, code, message);
}

interface CreateUserRequest {
  email: string;
  password: string;
}

// ============ Fetch Functions ============

async function postCreateUser(request: CreateUserRequest): Promise<void> {
  const credentials = await createUserWithEmailAndPassword(auth, request.email, request.password);

  try {
    const idToken = await credentials.user.getIdToken();
    const response = await fetch(`${BASE_URL}users/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
    });

    await throwIfNotOk(response);
  } catch (error) {
    // The Firebase account exists but the API never registered it. Roll it back so the user is
    // signed out and can retry with the same email, instead of being left half signed up.
    await credentials.user.delete().catch(() => auth.signOut());
    throw error;
  }
}

async function fetchCurrentUsersElections(idToken: string | undefined): Promise<Election[]> {
  if (!idToken) {
    throw new Error('You must be signed in to complete that action.');
  }

  const response = await fetch(`${BASE_URL}elections`, {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  await throwIfNotOk(response);

  if (response.status === 204) {
    return [];
  }

  return response.json();
}

async function fetchCurrentUser(idToken: string): Promise<ElectionUser> {
  const response = await fetch(`${BASE_URL}users/authenticated`, {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  await throwIfNotOk(response);

  return response.json();
}

async function fetchElection(electionId: ElectionId): Promise<Election> {
  const response = await fetch(`${BASE_URL}elections/${electionId}`);

  await throwIfNotOk(response);

  return response.json();
}

async function fetchElectionResults(electionId: ElectionId): Promise<ElectionWinnersResponse> {
  const response = await fetch(`${BASE_URL}elections/results?electionId=${electionId}`);

  await throwIfNotOk(response);

  return response.json();
}

async function postCreateElection(request: CreateElectionRequest): Promise<Election> {
  await auth.authStateReady();
  const idToken = await auth.currentUser?.getIdToken();

  if (!idToken) {
    throw new Error('You must be signed in to complete that action.');
  }

  const response = await fetch(`${BASE_URL}elections/create`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(request),
  });

  await throwIfNotOk(response);

  return response.json();
}

async function postEditElection(electionId: ElectionId, request: EditElectionRequest): Promise<Election> {
  await auth.authStateReady();
  const idToken = await auth.currentUser?.getIdToken();

  if (!idToken) {
    throw new Error('You must be signed in to complete that action.');
  }

  const response = await fetch(`${BASE_URL}elections/edit?electionId=${electionId}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(request),
  });

  await throwIfNotOk(response);

  return response.json();
}

async function postVote(
  electionId: ElectionId,
  rankings: ElectionCandidate[]
): Promise<Response> {
  await auth.authStateReady();
  const idToken = await auth.currentUser?.getIdToken();

  if (!idToken) {
    throw new Error('You must be signed in to complete that action.');
  }

  const request = rankings.map((candidate, index) => ({
    candidateId: candidate.id,
    rank: index + 1,
  }));

  const response = await fetch(`${BASE_URL}elections/vote?electionId=${electionId}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(request),
  });

  await throwIfNotOk(response);

  return response;
}

async function closeElection(electionId: ElectionId): Promise<ElectionWinnersResponse> {
  await auth.authStateReady();
  const idToken = await auth.currentUser?.getIdToken();

  if (!idToken) {
    throw new Error('You must be signed in to complete that action.');
  }

  const response = await fetch(
    `${BASE_URL}elections/close?electionId=${electionId}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
    }
  );

  await throwIfNotOk(response);

  return response.json();
}

// ============ Query Hooks ============

/** How long a saved elections list is shown on a return visit (while it refreshes) before it is dropped. */
export const ELECTIONS_CACHE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

/** Query roots saved to localStorage between visits (see QueryProvider). Keyed by uid. */
export const PERSISTED_QUERY_ROOTS = ['elections'];

/** Query roots holding the signed-in user's own data, dropped when nobody is signed in. */
export const SIGNED_IN_QUERY_ROOTS = ['elections', 'current-user'];

/**
 * The signed-in user's elections. While Firebase is still restoring the session, this reads the
 * list saved on the last visit (under the uid from the sign-in hint) so it can show at once; it
 * only fetches once auth has resolved.
 */
export function useCurrentUsersElections() {
  const { status, user } = useFirebaseUser();
  const hintUid = useAuthHintUid();
  const uid = status === 'loading' ? hintUid : user?.uid;

  return useQuery({
    queryKey: ['elections', uid ?? undefined],
    queryFn: async () => {
      const idToken = await user?.getIdToken();
      return fetchCurrentUsersElections(idToken);
    },
    enabled: status !== 'loading',
    gcTime: ELECTIONS_CACHE_MAX_AGE,
  });
}

/**
 * The signed-in person's account in the elections API (its id is what elections list as voters and
 * administrators). Null while signed out.
 */
export function useCurrentUser() {
  const { status, user } = useFirebaseUser();

  return useQuery({
    queryKey: ['current-user', user?.uid],
    queryFn: async () => {
      const idToken = await user!.getIdToken();
      return fetchCurrentUser(idToken);
    },
    enabled: status === 'authenticated' && user != null,
    staleTime: Infinity,
    retry: 1,
  });
}

export function useElection() {
  const queryParam = useQueryElectionId();

  return useQuery({
    queryKey: ['election', queryParam.data],
    queryFn: () => {
      if (!queryParam.data) {
        throw new Error('No electionId provided');
      }
      return fetchElection(queryParam.data);
    },
    // Run even without an id so a bad link surfaces an error instead of loading forever.
    enabled: !queryParam.isLoading,
    retry: queryParam.data != null ? 3 : false,
  });
}

/** Any election by id, e.g. the one being duplicated. Idle while `electionId` is null. */
export function useElectionById(electionId: ElectionId | null) {
  return useQuery({
    queryKey: ['election', electionId],
    queryFn: () => fetchElection(electionId!),
    enabled: electionId != null,
  });
}

/**
 * The election's results. Refetched every `pollMs` while `shouldPoll` says so (an administrator
 * watching turnout on an open election).
 */
export function useElectionResults({ pollMs, shouldPoll }: {
  pollMs?: number;
  shouldPoll?: (data: ElectionWinnersResponse | undefined) => boolean;
} = {}) {
  const electionIdQueryParam = useQueryElectionId();

  return useQuery({
    refetchInterval: (query) => (pollMs && shouldPoll?.(query.state.data) ? pollMs : false),
    queryKey: ['election-results', electionIdQueryParam.data],
    queryFn: () => {
      if (!electionIdQueryParam.data) {
        throw new Error("Hmm we can't find results for that election 🔎");
      }
      return fetchElectionResults(electionIdQueryParam.data);
    },
    // Run even without an id so a bad link surfaces an error instead of loading forever.
    enabled: !electionIdQueryParam.isLoading,
    retry: electionIdQueryParam.data != null ? 3 : false,
  });
}

// ============ Mutation Hooks ============

export function useCreateUser() {
  return useMutation({
    mutationFn: postCreateUser,
  });
}

export function useCreateElection() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (request: CreateElectionRequest) => postCreateElection(request),
    onSuccess: () => {
      // Invalidate the elections list so it refetches
      queryClient.invalidateQueries({ queryKey: ['elections'] });
    },
  });
}

export function useEditElection() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ electionId, request }: { electionId: ElectionId; request: EditElectionRequest }) =>
      postEditElection(electionId, request),
    onSuccess: (election) => {
      queryClient.setQueryData(['election', election.id], election);
      queryClient.invalidateQueries({ queryKey: ['election', election.id] });
      queryClient.invalidateQueries({ queryKey: ['election-results', election.id] });
      queryClient.invalidateQueries({ queryKey: ['elections'] });
    },
  });
}

export function useSendVote() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ electionId, rankings }: { electionId: ElectionId; rankings: ElectionCandidate[] }) =>
      postVote(electionId, rankings),
    onSuccess: (_, variables) => {
      // Invalidate election results since vote count changed
      queryClient.invalidateQueries({ queryKey: ['election-results', variables.electionId] });
      // Also invalidate the election itself (voter count may have changed)
      queryClient.invalidateQueries({ queryKey: ['election', variables.electionId] });
    },
  });
}

export function useCloseElection() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ electionId }: { electionId: ElectionId }) => closeElection(electionId),
    onSuccess: (data, variables) => {
      // Update the cached results with the new data
      queryClient.setQueryData(['election-results', variables.electionId], data);
      // Invalidate to ensure freshness
      queryClient.invalidateQueries({
        queryKey: ['election-results', variables.electionId],
      });
      // Also invalidate elections list (election status changed to closed)
      queryClient.invalidateQueries({ queryKey: ['elections'] });
    },
  });
}

