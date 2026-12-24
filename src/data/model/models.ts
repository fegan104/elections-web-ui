export type ElectionId = string
export type UserId = string
export type CandidateId = string
export type PhotoId = string

export interface Election {
  id: ElectionId;
  name: string;
  isOpen: boolean;
  candidates: ElectionCandidate[];
  voters: UserId[];
  administrators?: UserId[];
  /** Seats to fill, fixed when the election is created. */
  numWinners: number;
  /** Milliseconds since the epoch. */
  createdAt?: number;
  /** When the election closes itself, in milliseconds since the epoch. Null if it's closed by hand. */
  closesAt?: number | null;
  /** Invite-only: only guest links (invites) can vote, never signed-in accounts. */
  isPrivate?: boolean;
  /** Public voting: people can vote without signing in, once per browser. Missing from older API versions (off). */
  allowsAnonymous?: boolean;
  /** Whether the results list who voted, or only how many. Missing from older API versions (shown). */
  showVoters?: boolean;
  /** Hidden from the administrators' elections list (shown under Archived). Missing from older API versions. */
  isArchived?: boolean;
}

export interface ElectionCandidate {
  id: CandidateId;
  electionId: ElectionId;
  name: string;
  /** A short blurb or link shown to voters. */
  description?: string | null;
  /** An uploaded photo (see photoUrl). */
  photoId?: PhotoId | null;
}

export interface ElectionUser {
  id: UserId;
  name: string;
  /** True for someone who voted through a guest link instead of an account. */
  isGuest?: boolean;
}

/** What a guest's voting link shows before they vote. */
export interface GuestVoterStatus {
  /** The guest's name as the organizer wrote it. */
  label: string;
  hasVoted: boolean;
}

/** Someone to email a guest link to. */
export interface GuestInvitee {
  email: string;
  name?: string;
}

/** A guest voting link the organizer made. */
export interface GuestVoter {
  id: UserId;
  electionId: ElectionId;
  /** The one-time code in the guest's voting link. */
  code: string;
  label: string;
  hasVoted: boolean;
  /** Where the link was emailed, if it was. Only administrators see it. */
  email?: string | null;
  /** True once the link was sent to `email`. */
  emailed?: boolean;
}

export interface CandidateResult {
  candidate: ElectionCandidate;
  votes: number;
}

export interface VoteCountingRound {
  roundNumber: number;
  quota: number;
  action: string;
  exhausted: number;
  winners: CandidateResult[];
  candidates: CandidateResult[];
}

export interface VoteCountingResponse {
  winners: CandidateResult[];
  exhausted: number;
  rounds: VoteCountingRound[];
}

export interface ElectionWinnersResponse {
  election: Election
  /** Who voted. Always empty when the election hides its voters (`showVoters` false). */
  voters: ElectionUser[],
  /** How many voted, whether or not the election shows who. Missing from older API versions. */
  voterCount?: number,
  voteCountingResponse: VoteCountingResponse | null
}