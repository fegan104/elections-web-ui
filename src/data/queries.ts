import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Election, ElectionWinnersResponse, ElectionId, ElectionCandidate, ElectionUser } from '@/data/model/models';
import { auth, createUserWithEmailAndPassword } from './firebaseClient';
import useFirebaseUser from './useFirebaseUser';
import { useQueryElectionId, useQueryNumWinners } from './useQueryParams';

const BASE_URL = process.env.NEXT_PUBLIC_API_URL;

// ============ Types ============

export interface CreateElectionRequest {
  name: string;
  candidates: string[];
  /** Number of seats to fill, fixed once the election is created. */
  numWinners: number;
}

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

async function fetchElectionResults(
  electionId: ElectionId,
  numWinners: number
): Promise<ElectionWinnersResponse> {
  const response = await fetch(
    `${BASE_URL}elections/results?electionId=${electionId}&numWinners=${numWinners}`
  );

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

async function closeElection(
  electionId: ElectionId,
  numWinners: number
): Promise<ElectionWinnersResponse> {
  await auth.authStateReady();
  const idToken = await auth.currentUser?.getIdToken();

  if (!idToken) {
    throw new Error('You must be signed in to complete that action.');
  }

  const response = await fetch(
    `${BASE_URL}elections/close?electionId=${electionId}&numWinners=${numWinners}`,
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

export function useCurrentUsersElections() {
  const { status, user } = useFirebaseUser();

  return useQuery({
    queryKey: ['elections', user?.uid],
    queryFn: async () => {
      const idToken = await user?.getIdToken();
      return fetchCurrentUsersElections(idToken);
    },
    enabled: status !== 'loading',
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

export function useElectionResults() {
  const electionIdQueryParam = useQueryElectionId();
  const numWinnersQueryParam = useQueryNumWinners();

  return useQuery({
    queryKey: [
      'election-results',
      electionIdQueryParam.data,
      numWinnersQueryParam.data,
    ],
    queryFn: () => {
      if (!electionIdQueryParam.data) {
        throw new Error("Hmm we can't find results for that election 🔎");
      }
      return fetchElectionResults(
        electionIdQueryParam.data,
        numWinnersQueryParam.data
      );
    },
    // Run even without an id so a bad link surfaces an error instead of loading forever.
    enabled: !electionIdQueryParam.isLoading && !numWinnersQueryParam.isLoading,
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
    mutationFn: ({ electionId, numWinners }: { electionId: ElectionId; numWinners: number }) =>
      closeElection(electionId, numWinners),
    onSuccess: (data, variables) => {
      // Update the cached results with the new data
      queryClient.setQueryData(
        ['election-results', variables.electionId, variables.numWinners],
        data
      );
      // Invalidate to ensure freshness
      queryClient.invalidateQueries({
        queryKey: ['election-results', variables.electionId],
      });
      // Also invalidate elections list (election status changed to closed)
      queryClient.invalidateQueries({ queryKey: ['elections'] });
    },
  });
}

