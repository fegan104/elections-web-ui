import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Election, ElectionWinnersResponse, ElectionId, ElectionCandidate, ElectionUser, PhotoId, GuestVoter, GuestVoterStatus, GuestInvitee } from '@/data/model/models';
import { auth, createUserWithEmailAndPassword, signInAnonymously } from './firebaseClient';
import useFirebaseUser, { announceUserChange, useAuthHintUid } from './useFirebaseUser';
import { photoUrl } from './photos';
import { AuthError, updateProfile } from 'firebase/auth';
import { useQueryElectionId } from './useQueryParams';
import { useSearchParams } from 'next/navigation';

const BASE_URL = process.env.NEXT_PUBLIC_API_URL;

// ============ Types ============

/** A candidate as sent when creating or editing an election. */
export interface CandidateInput {
  /** Set for a candidate that already exists (when editing). */
  id?: string;
  name: string;
  description?: string | null;
  /** From useUploadPhoto. */
  photoId?: PhotoId;
}

export interface CreateElectionRequest {
  name: string;
  candidates: CandidateInput[];
  /** Number of seats to fill. */
  numWinners: number;
  /** When the election closes itself (ms since the epoch), or null to close it by hand. */
  closesAt: number | null;
  /** Invite-only: only people with a guest link can vote. */
  isPrivate: boolean;
  /** Public voting: people can vote without signing in. Never on together with `isPrivate`. */
  allowsAnonymous: boolean;
  /** Whether the results list who voted. Can be turned off any time, but only on before anyone votes. */
  showVoters: boolean;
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

/** Voting without an account failed before the ballot was sent. The message can be shown as it is. */
export class AnonymousVotingError extends Error {
  constructor(cause: unknown) {
    super(AnonymousVotingError.messageFor((cause as AuthError)?.code), { cause });
    this.name = 'AnonymousVotingError';
  }

  private static messageFor(code: string | undefined): string {
    switch (code) {
      case 'auth/network-request-failed':
        return "Couldn't submit your ballot. Check your connection and try again.";
      case 'auth/too-many-requests':
        // Firebase limits how many anonymous sessions one network can start each hour.
        return 'Too many people on your network have voted in the last hour. Try again later, or sign in to vote now.';
      default:
        return "Voting without an account isn't available right now. Sign in to vote instead.";
    }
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
  displayName: string;
  email: string;
  password: string;
}

// ============ Fetch Functions ============

async function postCreateUser(request: CreateUserRequest): Promise<void> {
  const credentials = await createUserWithEmailAndPassword(auth, request.email, request.password);

  try {
    await updateProfile(credentials.user, { displayName: request.displayName });
    // A new token, because the one from signing up doesn't have the name in it.
    const idToken = await credentials.user.getIdToken(true);
    const response = await fetch(`${BASE_URL}users/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
    });

    await throwIfNotOk(response);
  } catch (error) {
    // The Firebase account exists but the API never registered it (or it has no name). Roll it back so the user is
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
  const idToken = await requireIdToken();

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
  const response = await fetch(`${BASE_URL}elections/edit?electionId=${electionId}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${await requireIdToken()}`,
    },
    body: JSON.stringify(request),
  });

  await throwIfNotOk(response);

  return response.json();
}

/** The signed-in user's ID token, or an error asking them to sign in. */
async function requireIdToken(): Promise<string> {
  await auth.authStateReady();
  // An anonymous session can only vote (see voterIdToken), so it doesn't count as signed in.
  const user = auth.currentUser?.isAnonymous ? null : auth.currentUser;
  const idToken = await user?.getIdToken();
  if (!idToken) {
    throw new Error('You must be signed in to complete that action.');
  }
  return idToken;
}

/**
 * The token to vote with in an election that takes votes without an account: the signed-in user's,
 * or an anonymous session's. The session starts with the first ballot, not when the page opens, so
 * people who only look don't create one. Firebase keeps it in this browser, which is what stops a
 * second ballot.
 */
async function voterIdToken(): Promise<string> {
  await auth.authStateReady();
  try {
    const user = auth.currentUser ?? (await signInAnonymously(auth)).user;
    return await user.getIdToken();
  } catch (error) {
    throw new AnonymousVotingError(error);
  }
}

/** Uploads a photo to `path`: `photos` for a candidate's, `users/photo` for the person's own. */
async function postPhoto(path: 'photos' | 'users/photo', photo: Blob): Promise<PhotoId> {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': photo.type, Authorization: `Bearer ${await requireIdToken()}` },
    body: photo,
  });

  await throwIfNotOk(response);

  return (await response.json()).id;
}

/** Uploads a photo and shows it as the signed-in person's profile photo. */
async function saveProfilePhoto(photo: Blob): Promise<void> {
  const id = await postPhoto('users/photo', photo);
  await updateProfile(auth.currentUser!, { photoURL: photoUrl(id) });
}

async function removeProfilePhoto(): Promise<void> {
  const response = await fetch(`${BASE_URL}users/photo`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${await requireIdToken()}` },
  });

  await throwIfNotOk(response);

  // An empty string clears it.
  await updateProfile(auth.currentUser!, { photoURL: '' });
}

/**
 * Sends a ballot. With a guest code it votes through the guest link and needs no account. With
 * `allowsAnonymous` (the election's setting) it doesn't need one either.
 */
async function postVote(
  electionId: ElectionId,
  rankings: ElectionCandidate[],
  { guestCode, allowsAnonymous = false }: { guestCode?: string | null; allowsAnonymous?: boolean },
): Promise<Response> {
  const request = rankings.map((candidate, index) => ({
    candidateId: candidate.id,
    rank: index + 1,
  }));

  const url = guestCode
    ? `${BASE_URL}elections/guest-vote?electionId=${electionId}&code=${encodeURIComponent(guestCode)}`
    : `${BASE_URL}elections/vote?electionId=${electionId}`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (!guestCode) headers.Authorization = `Bearer ${await (allowsAnonymous ? voterIdToken() : requireIdToken())}`;

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(request),
  });

  await throwIfNotOk(response);

  return response;
}

async function fetchGuestVoterStatus(electionId: ElectionId, guestCode: string): Promise<GuestVoterStatus> {
  const response = await fetch(`${BASE_URL}elections/guest-voter?electionId=${electionId}&code=${encodeURIComponent(guestCode)}`);

  await throwIfNotOk(response);

  return response.json();
}

async function fetchGuestVoters(electionId: ElectionId): Promise<GuestVoter[]> {
  const response = await fetch(`${BASE_URL}elections/guest-voters?electionId=${electionId}`, {
    headers: { Authorization: `Bearer ${await requireIdToken()}` },
  });

  await throwIfNotOk(response);

  return response.json();
}

async function postGuestVoters(electionId: ElectionId, labels: string[], invitees: GuestInvitee[], count: number): Promise<GuestVoter[]> {
  const response = await fetch(`${BASE_URL}elections/guest-voters?electionId=${electionId}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${await requireIdToken()}`,
    },
    body: JSON.stringify({ labels, invitees, count }),
  });

  await throwIfNotOk(response);

  return response.json();
}

async function postGuestEmail(electionId: ElectionId, guestVoterId: string): Promise<GuestVoter> {
  const response = await fetch(`${BASE_URL}elections/guest-voters/${guestVoterId}/email?electionId=${electionId}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await requireIdToken()}` },
  });

  await throwIfNotOk(response);

  return response.json();
}

async function deleteGuestVoter(electionId: ElectionId, guestVoterId: string): Promise<void> {
  const response = await fetch(`${BASE_URL}elections/guest-voters/${guestVoterId}?electionId=${electionId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${await requireIdToken()}` },
  });

  await throwIfNotOk(response);
}

async function closeElection(electionId: ElectionId): Promise<ElectionWinnersResponse> {
  const idToken = await requireIdToken();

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

/** Archives or unarchives an election (administrators only). Returns the updated election. */
async function postSetElectionArchived(electionId: ElectionId, archived: boolean): Promise<Election> {
  const response = await fetch(
    `${BASE_URL}elections/${archived ? 'archive' : 'unarchive'}?electionId=${electionId}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${await requireIdToken()}` },
    }
  );

  await throwIfNotOk(response);

  return response.json();
}

// ============ Query Hooks ============

/** How long saved data is shown on a return visit (while it refreshes) before it is dropped. */
export const SAVED_QUERY_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

/** Query roots saved between visits that can change, so they are always refreshed on the next one. */
export const REFRESHED_QUERY_ROOTS = ['elections', 'election', 'election-results'];

/**
 * Query roots saved to localStorage between visits while signed in (see QueryProvider), so a page
 * opened before shows straight away even when the API is slow to wake up.
 */
export const SAVED_QUERY_ROOTS = [...REFRESHED_QUERY_ROOTS, 'current-user'];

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
  });
}

/**
 * The signed-in person's account in the elections API (its id is what elections list as voters and
 * administrators). Undefined while signed out. While Firebase restores the session, this is the
 * account saved on the last visit, as in useCurrentUsersElections.
 */
export function useCurrentUser() {
  const { status, user } = useFirebaseUser();
  const hintUid = useAuthHintUid();
  const uid = status === 'loading' ? hintUid : user?.uid;

  return useQuery({
    queryKey: ['current-user', uid ?? undefined],
    queryFn: async () => {
      const idToken = await user!.getIdToken();
      return fetchCurrentUser(idToken);
    },
    enabled: status === 'authenticated' && user != null,
    staleTime: Infinity,
    retry: 1,
  });
}

/**
 * The account of someone who has voted without signing in from this browser, to tell whether they
 * already voted in an election. Undefined for everyone else.
 */
export function useAnonymousVoter() {
  const { anonymousUser } = useFirebaseUser();

  return useQuery({
    queryKey: ['anonymous-voter', anonymousUser?.uid],
    queryFn: async () => fetchCurrentUser(await anonymousUser!.getIdToken()),
    enabled: anonymousUser != null,
    staleTime: Infinity,
    retry: 1,
  });
}

export function useElection() {
  const queryParam = useQueryElectionId();
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: ['election', queryParam.data],
    queryFn: () => {
      if (!queryParam.data) {
        throw new Error('No electionId provided');
      }
      return fetchElection(queryParam.data);
    },
    // Not opened before, but maybe in the signed-in user's list: show that copy while this loads.
    placeholderData: () =>
      queryClient
        .getQueriesData<Election[]>({ queryKey: ['elections'] })
        .flatMap(([, elections]) => elections ?? [])
        .find((election) => election.id === queryParam.data),
    // Run even without an id so a bad link surfaces an error instead of loading forever.
    enabled: !queryParam.isLoading,
    retry: queryParam.data != null ? 3 : false,
  });
}

/** The guest code from a guest voting link (`/vote?electionId=…&code=…`), or null. */
export function useGuestCode(): string | null {
  const code = useSearchParams().get('code');
  return code ? code : null;
}

/** The guest named by the link's guest code, and whether they have voted. Idle without a code. */
export function useGuestVoterStatus(electionId: ElectionId | undefined) {
  const guestCode = useGuestCode();

  return useQuery({
    queryKey: ['guest-voter', electionId, guestCode],
    queryFn: () => fetchGuestVoterStatus(electionId!, guestCode!),
    enabled: electionId != null && guestCode != null,
    retry: (failureCount, error) => !(error instanceof ApiError && error.status < 500) && failureCount < 2,
  });
}

/** The guest voting links of an election the signed-in user administers. */
export function useGuestVoters(electionId: ElectionId, enabled: boolean) {
  const { user } = useFirebaseUser();

  return useQuery({
    queryKey: ['guest-voters', electionId, user?.uid],
    queryFn: () => fetchGuestVoters(electionId),
    enabled: enabled && user != null,
  });
}

export function useCreateGuestVoters() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ electionId, labels, invitees = [], count }: { electionId: ElectionId; labels: string[]; invitees?: GuestInvitee[]; count: number }) =>
      postGuestVoters(electionId, labels, invitees, count),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['guest-voters', variables.electionId] });
    },
  });
}

/** Emails a guest their link again. */
export function useSendGuestEmail() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ electionId, guestVoterId }: { electionId: ElectionId; guestVoterId: string }) =>
      postGuestEmail(electionId, guestVoterId),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['guest-voters', variables.electionId] });
    },
  });
}

export function useDeleteGuestVoter() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ electionId, guestVoterId }: { electionId: ElectionId; guestVoterId: string }) =>
      deleteGuestVoter(electionId, guestVoterId),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['guest-voters', variables.electionId] });
    },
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
    onSuccess: announceUserChange,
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

/** Uploads a photo that can then be given to a candidate by its id. */
export function useUploadPhoto() {
  return useMutation({ mutationFn: (photo: Blob) => postPhoto('photos', photo) });
}

/** Saves a new profile photo, or removes the current one when given null. */
export function useSetProfilePhoto() {
  return useMutation({
    mutationFn: (photo: Blob | null) => photo ? saveProfilePhoto(photo) : removeProfilePhoto(),
    onSuccess: announceUserChange,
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
    mutationFn: ({ electionId, rankings, ...voter }: { electionId: ElectionId; rankings: ElectionCandidate[]; guestCode?: string | null; allowsAnonymous?: boolean }) =>
      postVote(electionId, rankings, voter),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['guest-voter', variables.electionId] });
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

/**
 * Archives or unarchives one of the signed-in user's elections. The elections list changes at once
 * (and goes back if the call fails), so the card moves between tabs without waiting.
 */
export function useSetElectionArchived() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ electionId, archived }: { electionId: ElectionId; archived: boolean }) =>
      postSetElectionArchived(electionId, archived),
    onMutate: async ({ electionId, archived }) => {
      await queryClient.cancelQueries({ queryKey: ['elections'] });
      const previous = queryClient.getQueriesData<Election[]>({ queryKey: ['elections'] });
      queryClient.setQueriesData<Election[]>({ queryKey: ['elections'] }, (elections) =>
        elections?.map((e) => (e.id === electionId ? { ...e, isArchived: archived } : e))
      );
      return { previous };
    },
    onError: (_error, _variables, context) => {
      context?.previous.forEach(([key, data]) => queryClient.setQueryData(key, data));
    },
    onSuccess: (election) => {
      queryClient.setQueryData<Election>(['election', election.id], (old) =>
        old ? { ...old, isArchived: election.isArchived } : old
      );
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['elections'] });
    },
  });
}
