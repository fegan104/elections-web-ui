"use client"
import { TextButton, TonalButton } from "@/components/Buttons";
import { Card } from "@/components/Card";
import { useShareableVotingUrl } from "@/data/electionsClient";
import { useElectionResults, useCloseElection, useCurrentUser } from "@/data/queries";
import { analyticsEvents } from "@/data/firebaseClient";
import { Election, ElectionWinnersResponse, VoteCountingRound } from "@/data/model/models";
import CircularProgress from "@/components/CircularProgress";
import { Suspense, useEffect, useState } from "react";
import { CandidateDescription } from "@/components/CandidateDescription";
import { formatClosingTime } from "@/data/closingTime";
import { useSearchParams } from "next/navigation";
import { ErrorMessage } from "@/components/ErrorMessage";
import { RoundBarChart } from "@/components/RoundBarChart";
import { QRCodeSVG } from "qrcode.react";
import Link from "next/link";
import { ChevronDown, Clock, Copy, Lock, Pencil } from "lucide-react";
import { ResultsNotificationToggle } from "@/components/ResultsNotificationToggle";
import { GuestLinksCard } from "@/components/GuestLinksCard";

export default function ViewResults() {

  return (
    <Suspense>
      <ViewResultsScreen />
    </Suspense>
  )
}

function ViewResultsScreen() {
  const searchParams = useSearchParams();
  const justCreated = searchParams.get("created") === "1";
  const { data: currentUser } = useCurrentUser()
  const isAdminOf = (data: ElectionWinnersResponse | undefined) => data != null && currentUser != null &&
    (data.election.administrators ?? []).includes(currentUser.id)
  // Administrators watch turnout climb while the election is open.
  const { data: response, isPending, error, refetch } = useElectionResults({
    pollMs: TURNOUT_POLL_MS,
    shouldPoll: (data) => isAdminOf(data) && data!.election.isOpen,
  })
  useRefetchAtClosingTime(response?.election, refetch)
  const closeElectionMutation = useCloseElection()

  const handleCloseElection = async () => {
    if (!response?.election?.id) return
    closeElectionMutation.mutate({ electionId: response.election.id })
  }

  const isAdmin = isAdminOf(response)

  return (
    <div>
      {isPending ? <CircularProgress /> : <></>}
      {error ? (<ErrorMessage> {error.message} </ErrorMessage>) : <></>}
      {response != null ? (
        <ElectionResults
          data={response}
          isAdmin={isAdmin}
          justCreated={justCreated}
          onCloseElection={handleCloseElection}
          isClosing={closeElectionMutation.isPending}
          closeError={closeElectionMutation.error?.message ?? null}
        />
      ) : <></>}
    </div>
  )
}

interface ElectionResultsProps {
  data: ElectionWinnersResponse;
  isAdmin: boolean;
  justCreated: boolean;
  onCloseElection: () => void;
  isClosing: boolean;
  closeError: string | null;
}

/** How often an administrator's open election page checks for new ballots. */
const TURNOUT_POLL_MS = 15_000

/**
 * Fetches again just after a scheduled election's closing time, so anyone with the page open sees
 * it close and the results appear without reloading.
 */
function useRefetchAtClosingTime(election: Election | undefined, refetch: () => void) {
  const closesAt = election?.isOpen ? election.closesAt ?? null : null
  useEffect(() => {
    if (closesAt == null) return
    const delay = closesAt - Date.now() + 1_000
    // setTimeout can't wait longer than about 24 days; a page open that long will poll or be reloaded.
    if (delay > 2 ** 31 - 1) return
    const timer = setTimeout(refetch, Math.max(delay, 0))
    return () => clearTimeout(timer)
  }, [closesAt, refetch])
}

const formatNumber = (value: number) => new Intl.NumberFormat("en-US").format(value)
const plural = (count: number, one: string, many: string) => `${formatNumber(count)} ${count === 1 ? one : many}`

const ElectionResults: React.FC<ElectionResultsProps> = ({ data, isAdmin, justCreated, onCloseElection, isClosing, closeError }) => {
  const { election, voters, voteCountingResponse } = data
  const seats = election.numWinners

  return (
    <div className="flex flex-col items-center w-full space-y-4">
      <div className="w-full max-w-[560px] space-y-4">
        <Card className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold flex-1">{election.name}</h1>
            {election.isPrivate ? <InviteOnlyBadge /> : <></>}
            <StatusBadge isOpen={election.isOpen} />
          </div>
          <p className="text-sm text-on-surface-variant">
            {plural(seats, "seat", "seats")} · {plural(election.candidates.length, "candidate", "candidates")} · {plural(voters.length, "ballot", "ballots")} cast
          </p>
          {election.isOpen && election.closesAt != null ? (
            <p className="text-sm text-on-surface-variant flex items-center gap-1">
              <Clock size={16} aria-hidden="true" /> Closes {formatClosingTime(election.closesAt)}
            </p>
          ) : <></>}
          {isAdmin ? <AdminActions election={election} /> : <></>}
        </Card>

        {election.isOpen ? (
          <OpenElection
            election={election}
            isAdmin={isAdmin}
            voterCount={voters.length}
            justCreated={justCreated}
            onCloseElection={onCloseElection}
            isClosing={isClosing}
            closeError={closeError}
          />
        ) : <></>}

        {voteCountingResponse != null ? (
          <>
            <Card className="space-y-2">
              <h2 className="text-lg font-bold">{voteCountingResponse.winners.length === 1 ? "Winner" : "Winners"}</h2>
              <ol className="space-y-1" aria-label="Winners">
                {voteCountingResponse.winners.map((winner) => (
                  <li key={winner.candidate.id} className="flex items-baseline justify-between gap-4 rounded-md bg-primary-container px-3 py-2">
                    <span className="font-bold text-lg break-words min-w-0">{winner.candidate.name}</span>
                    <span className="text-sm whitespace-nowrap">{formatNumber(winner.votes)} votes</span>
                  </li>
                ))}
              </ol>
              <p className="text-sm text-on-surface-variant">Exhausted votes: {formatNumber(voteCountingResponse.exhausted)}</p>
            </Card>

            {voteCountingResponse.rounds.length > 0 ? (
              <div className="space-y-2">
                <h2 className="text-lg font-bold">Step-by-Step</h2>
                <Card>
                  <VotingRoundsViewer rounds={voteCountingResponse.rounds} />
                </Card>
              </div>
            ) : <></>}
          </>
        ) : <></>}

        <Card className="divide-y divide-outline-variant py-1">
          <Collapsible title={`Candidates (${election.candidates.length})`}>
            <ul className="list-disc list-inside">
              {election.candidates.map((candidate) => (
                <li key={candidate.id} className="text-sm">
                  {candidate.name}
                  <CandidateDescription text={candidate.description} className="ml-5 text-xs" />
                </li>
              ))}
            </ul>
          </Collapsible>

          <Collapsible title={`Voters (${voters.length})`}>
            <ul className="list-disc list-inside">
              {voters.map((voter) => (
                <li key={voter.id} className="text-sm">
                  {voter.name === "" ? `Anonymous (${voter.id})` : voter.name}
                  {voter.isGuest ? <span className="text-on-surface-variant"> (guest)</span> : <></>}
                </li>
              ))}
            </ul>
          </Collapsible>
        </Card>
      </div>
    </div>
  );
};

const StatusBadge: React.FC<{ isOpen: boolean }> = ({ isOpen }) => (
  <span className={`text-xs font-bold uppercase tracking-wide rounded-full px-3 py-1 ${isOpen ? "bg-success-container text-on-success-container" : "bg-surface-container-high text-on-surface"}`}>
    {isOpen ? "Open" : "Closed"}
  </span>
)

const InviteOnlyBadge: React.FC = () => (
  <span className="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wide rounded-full px-3 py-1 bg-secondary-container text-on-secondary-container">
    <Lock size={12} aria-hidden="true" />Invite only
  </span>
)

const OpenElection: React.FC<{
  election: Election,
  isAdmin: boolean,
  /** Ballots cast so far, from the results' voter list (which includes everyone who voted). */
  voterCount: number,
  justCreated: boolean,
  onCloseElection: () => void,
  isClosing: boolean,
  closeError: string | null,
}> = ({ election, isAdmin, voterCount, justCreated, onCloseElection, isClosing, closeError }) => {
  return (
    <>
      {/* Invite-only elections have no public voting link: the invites below are the only way in. */}
      {isAdmin && !election.isPrivate ? (
        <Card className="space-y-3">
          <h2 className="text-lg font-bold">{justCreated ? "Your election is ready" : "Invite voters"}</h2>
          <p className="text-sm">Share this link with voters. Each person can vote once.</p>
          <SharePanel election={election} />
        </Card>
      ) : <></>}

      {isAdmin && election.isPrivate ? <GuestLinksCard electionId={election.id} isPrivate /> : <></>}

      {isAdmin ? <TurnoutCard count={voterCount} /> : <></>}

      {isAdmin && !election.isPrivate ? <GuestLinksCard electionId={election.id} /> : <></>}

      <Card className="space-y-3">
        <p className="text-sm">
          {election.closesAt != null
            ? (isAdmin
              ? `Voting is open until ${formatClosingTime(election.closesAt)}, when the ballots are counted automatically. You can also close it early.`
              : `Voting is open. Results will appear here when voting closes on ${formatClosingTime(election.closesAt)}.`)
            : (isAdmin
              ? "Voting is open. When everyone has voted, close the election to count the ballots and show the results."
              : "Voting is open. Results will appear here once the organizer closes the election.")}
        </p>
        {election.isPrivate ? (
          <p className="text-sm text-on-surface-variant flex items-center gap-2">
            <Lock size={16} aria-hidden="true" className="shrink-0" />
            {isAdmin
              ? "Only invited people can vote. To vote yourself, send yourself an invite."
              : "Only invited people can vote, with the link from their invite."}
          </p>
        ) : (
          <Link href={`/vote?electionId=${election.id}`}>
            <TonalButton className="w-full">Vote</TonalButton>
          </Link>
        )}
        <ResultsNotificationToggle electionId={election.id} />
        {isAdmin ? <CloseElectionControl onCloseElection={onCloseElection} isClosing={isClosing} /> : <></>}
        {closeError ? <ErrorMessage>{closeError}</ErrorMessage> : <></>}
      </Card>
    </>
  )
}

/** Edit (while open) and Duplicate, for the election's administrators. */
const AdminActions: React.FC<{ election: Election }> = ({ election }) => {
  const hasVotes = election.voters.length > 0
  return (
    <div className="flex flex-wrap gap-2 pt-1" role="group" aria-label="Administrator actions">
      {election.isOpen ? (
        <Link href={`/edit-election?electionId=${election.id}`}>
          <TextButton className="ring-1 gap-2"><Pencil size={16} aria-hidden="true" />{hasVotes ? "Change closing time" : "Edit"}</TextButton>
        </Link>
      ) : <></>}
      <Link href={`/create-election?from=${election.id}`}>
        <TextButton className="ring-1 gap-2"><Copy size={16} aria-hidden="true" />Duplicate</TextButton>
      </Link>
    </div>
  )
}

/** How many people have voted so far, for administrators while the election is open. Kept current by polling. */
const TurnoutCard: React.FC<{ count: number }> = ({ count }) => {
  return (
    <Card className="space-y-1">
      <h2 className="text-lg font-bold">Turnout</h2>
      <p aria-live="polite">
        <span className="text-3xl font-bold" data-testid="turnout-count">{formatNumber(count)}</span>{" "}
        <span className="text-sm">{count === 1 ? "person has" : "people have"} voted so far</span>
      </p>
      <p className="text-xs text-on-surface-variant">
        Updates automatically. Results stay hidden until the election closes.
      </p>
    </Card>
  )
}

const SharePanel: React.FC<{ election: Election }> = ({ election }) => {
  const shareableVotingUrl = useShareableVotingUrl(election)
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareableVotingUrl);
      analyticsEvents.trackShare()
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Copy failed", err);
    }
  };

  return (
    <div className="flex flex-col sm:flex-row gap-4 items-center">
      <div className="flex-1 w-full space-y-2 min-w-0">
        <label className="text-sm font-medium text-on-surface-variant" htmlFor="voting-link">Voting link</label>
        <input
          id="voting-link"
          readOnly
          value={shareableVotingUrl}
          onFocus={(e) => e.target.select()}
          className="w-full px-3 py-2 rounded border border-outline bg-surface-container-low text-on-surface text-sm"
        />
        <TonalButton className="w-full" onClick={handleCopy}>
          {copied ? "Copied!" : "Copy link"}
        </TonalButton>
      </div>
      {shareableVotingUrl.startsWith("http") ? (
        <QRCodeSVG
          value={shareableVotingUrl}
          size={128}
          role="img"
          aria-label="QR code for the voting link"
          marginSize={2}
          className="shrink-0 rounded-md"
        />
      ) : <></>}
    </div>
  )
}

const CloseElectionControl: React.FC<{ onCloseElection: () => void, isClosing: boolean }> = ({ onCloseElection, isClosing }) => {
  const [confirming, setConfirming] = useState(false)

  if (isClosing) {
    return <CircularProgress size={24} />
  }

  if (!confirming) {
    return (
      <TextButton className="w-full ring-1" onClick={() => setConfirming(true)}>
        Close election
      </TextButton>
    )
  }

  return (
    <div role="group" aria-label="Confirm closing the election" className="rounded-md border border-outline p-3 space-y-2">
      <p className="text-sm font-medium">Close voting now? No more ballots will be accepted, and this can&apos;t be undone.</p>
      <div className="flex gap-2 justify-end">
        <TextButton className="ring-1" onClick={() => setConfirming(false)}>Cancel</TextButton>
        <TonalButton onClick={onCloseElection}>Close and count</TonalButton>
      </div>
    </div>
  )
}

/** A Material-style expandable section: title on the left, a chevron on the right that flips when open. */
const Collapsible: React.FC<{ title: string, children: React.ReactNode }> = ({ title, children }) => (
  <details className="group">
    <summary className="flex items-center justify-between gap-2 cursor-pointer list-none py-3 font-bold rounded-md hover:bg-surface-container-low focus:outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
      <span>{title}</span>
      <ChevronDown size={20} aria-hidden="true" className="shrink-0 transition-transform duration-200 group-open:rotate-180" />
    </summary>
    <div className="pb-3">
      {children}
    </div>
  </details>
)

const VotingRoundsViewer: React.FC<{ rounds: VoteCountingRound[] }> = ({ rounds }) => {
  const [currentRoundIndex, setCurrentRoundIndex] = useState<number>(0);
  const currentRound = rounds[currentRoundIndex];

  const goPrev = () => {
    if (currentRoundIndex > 0) {
      setCurrentRoundIndex(currentRoundIndex - 1);
    }
  };

  const goNext = () => {
    if (currentRoundIndex < rounds.length - 1) {
      setCurrentRoundIndex(currentRoundIndex + 1);
    }
  };

  return (
    <div className="p-3 w-full mx-auto flex flex-col items-start">
      <h2 className="text-xl font-bold">
        Round {currentRound.roundNumber}
      </h2>
      <h3 className="mb-2">
        Action: {currentRound.action}
      </h3>
      <p className="mb-2">Quota: {new Intl.NumberFormat("en-US").format(currentRound.quota)}</p>

      <div className="w-full mb-4">
        <RoundBarChart rounds={rounds} roundIndex={currentRoundIndex} />
      </div>

      <div className="mb-4">
        <h3 className="font-semibold">Winners:</h3>
        <ul className="list-disc list-inside">
          {currentRound.winners.map((winner) => (
            <li key={winner.candidate.id}>
              {winner.candidate.name} — {new Intl.NumberFormat("en-US").format(winner.votes)} votes
            </li>
          ))}
        </ul>
      </div>

      <div className="mb-4">
        <h3 className="font-semibold">Candidates:</h3>
        <ul className="list-disc list-inside">
          {currentRound.candidates.map((c) => (
            <li key={c.candidate.id}>
              {c.candidate.name} — {new Intl.NumberFormat("en-US").format(c.votes)} votes
            </li>
          ))}
        </ul>
      </div>

      <p className="mb-4">Exhausted votes: {currentRound.exhausted}</p>

      <div className="flex justify-between w-full">
        <TonalButton
          onClick={goPrev}
          disabled={currentRoundIndex === 0}
        >
          Previous
        </TonalButton>

        <TonalButton
          onClick={goNext}
          disabled={currentRoundIndex === rounds.length - 1}
        >
          Next
        </TonalButton>
      </div>
    </div>
  );
};

