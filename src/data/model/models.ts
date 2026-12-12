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

export interface RankedVote {
  candidateId: CandidateId;
  rank: number;
}

/** The ballot the current voter (signed in, or a guest with a link) cast in an election. */
export interface VoterBallot {
  hasVoted: boolean;
  /** False once the election is closed, or for a ballot cast before votes could be changed. */
  canChange: boolean;
  /** Best first. */
  rankings: RankedVote[];
  /** For a guest link, the guest's name as the organizer wrote it. */
  guestLabel?: string | null;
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