export type ElectionId = string
export type UserId = string
export type CandidateId = string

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
}

export interface ElectionCandidate {
  id: CandidateId;
  electionId: ElectionId;
  name: string;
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

/** A guest voting link the organizer made. */
export interface GuestVoter {
  id: UserId;
  electionId: ElectionId;
  /** The one-time code in the guest's voting link. */
  code: string;
  label: string;
  hasVoted: boolean;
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
  voters: ElectionUser[],
  voteCountingResponse: VoteCountingResponse | null
}