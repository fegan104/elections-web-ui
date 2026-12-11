"use client"
import { TextButton, TonalButton } from "@/components/Buttons";
import { Card } from "@/components/Card";
import { TextInput } from "@/components/TextInput";
import { useShareableVotingUrl } from "@/data/electionsClient";
import { useElectionResults, useCloseElection, useCurrentUser } from "@/data/queries";
import { analyticsEvents } from "@/data/firebaseClient";
import { Election, ElectionWinnersResponse, VoteCountingRound } from "@/data/model/models";
import CircularProgress from "@/components/CircularProgress";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ErrorMessage } from "@/components/ErrorMessage";
import { useQueryNumWinners } from "@/data/useQueryParams";
import { RoundBarChart } from "@/components/RoundBarChart";
import { QRCodeSVG } from "qrcode.react";
import Link from "next/link";

export default function ViewResults() {

  return (
    <Suspense>
      <ViewResultsScreen />
    </Suspense>
  )
}

function ViewResultsScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const justCreated = searchParams.get("created") === "1";
  const numWinnersQueryParam = useQueryNumWinners()
  const { data: response, isPending, error } = useElectionResults()
  const { data: currentUser } = useCurrentUser()
  const closeElectionMutation = useCloseElection()

  const handleCloseElection = async () => {
    if (!response?.election?.id) return
    // Elections with stored seats ignore this; older ones are counted for the seats in the URL.
    closeElectionMutation.mutate({ electionId: response.election.id, numWinners: numWinnersQueryParam.data })
  }

  const isAdmin = response != null && currentUser != null &&
    (response.election.administrators ?? []).includes(currentUser.id)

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
          numWinners={numWinnersQueryParam.data}
          onUpdateNumWinners={(newValue) => {
            router.replace(`/view-results?electionId=${response.election.id}&numWinners=${newValue}`)
          }} />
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
  numWinners: number;
  onUpdateNumWinners: (winners: number) => void;
}

const formatNumber = (value: number) => new Intl.NumberFormat("en-US").format(value)
const plural = (count: number, one: string, many: string) => `${formatNumber(count)} ${count === 1 ? one : many}`

const ElectionResults: React.FC<ElectionResultsProps> = ({ data, isAdmin, justCreated, onCloseElection, isClosing, closeError, numWinners, onUpdateNumWinners }) => {
  const { election, voters, voteCountingResponse } = data
  // Elections created before seats were stored take them from the URL.
  const seats = election.numWinners ?? numWinners

  return (
    <div className="flex flex-col items-center w-full space-y-4">
      <div className="w-full max-w-[560px] space-y-4">
        <Card className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold flex-1">{election.name}</h1>
            <StatusBadge isOpen={election.isOpen} />
          </div>
          <p className="text-sm text-gray-700">
            {plural(seats, "seat", "seats")} · {plural(election.candidates.length, "candidate", "candidates")} · {plural(voters.length, "ballot", "ballots")} cast
          </p>
        </Card>

        {election.isOpen ? (
          <OpenElection
            election={election}
            isAdmin={isAdmin}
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
              <p className="text-sm text-gray-700">Exhausted votes: {formatNumber(voteCountingResponse.exhausted)}</p>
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

        <Card className="space-y-2">
          <details>
            <summary className="cursor-pointer font-bold">Candidates ({election.candidates.length})</summary>
            <ul className="list-disc list-inside my-2">
              {election.candidates.map((candidate) => (
                <li key={candidate.id} className="text-sm">
                  {candidate.name}
                </li>
              ))}
            </ul>
          </details>

          <details>
            <summary className="cursor-pointer font-bold">Voters ({voters.length})</summary>
            <ul className="list-disc list-inside my-2">
              {voters.map((voter) => (
                <li key={voter.id} className="text-sm">
                  {voter.name === "" ? `Anonymous (${voter.id})` : voter.name}
                </li>
              ))}
            </ul>
          </details>

          {(voteCountingResponse != null && election.numWinners == null) ? (
            <details>
              <summary className="cursor-pointer font-bold">Count for a different number of seats</summary>
              <RecountForm numWinners={numWinners} onUpdateNumWinners={onUpdateNumWinners} />
            </details>
          ) : <></>}
        </Card>
      </div>
    </div>
  );
};

const StatusBadge: React.FC<{ isOpen: boolean }> = ({ isOpen }) => (
  <span className={`text-xs font-bold uppercase tracking-wide rounded-full px-3 py-1 ${isOpen ? "bg-green-100 text-green-900" : "bg-gray-200 text-gray-800"}`}>
    {isOpen ? "Open" : "Closed"}
  </span>
)

const OpenElection: React.FC<{
  election: Election,
  isAdmin: boolean,
  justCreated: boolean,
  onCloseElection: () => void,
  isClosing: boolean,
  closeError: string | null,
}> = ({ election, isAdmin, justCreated, onCloseElection, isClosing, closeError }) => {
  return (
    <>
      {isAdmin ? (
        <Card className="space-y-3">
          <h2 className="text-lg font-bold">{justCreated ? "Your election is ready" : "Invite voters"}</h2>
          <p className="text-sm">Share this link with voters. Each person can vote once.</p>
          <SharePanel election={election} />
        </Card>
      ) : <></>}

      <Card className="space-y-3">
        <p className="text-sm">
          {isAdmin
            ? "Voting is open. When everyone has voted, close the election to count the ballots and show the results."
            : "Voting is open. Results will appear here once the organizer closes the election."}
        </p>
        <Link href={`/vote?electionId=${election.id}`}>
          <TonalButton className="w-full">Vote</TonalButton>
        </Link>
        {isAdmin ? <CloseElectionControl onCloseElection={onCloseElection} isClosing={isClosing} /> : <></>}
        {closeError ? <ErrorMessage>{closeError}</ErrorMessage> : <></>}
      </Card>
    </>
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
        <label className="text-sm font-medium text-gray-700" htmlFor="voting-link">Voting link</label>
        <input
          id="voting-link"
          readOnly
          value={shareableVotingUrl}
          onFocus={(e) => e.target.select()}
          className="w-full px-3 py-2 rounded border border-gray-300 bg-gray-50 text-sm"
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
          className="shrink-0"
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
    <div role="group" aria-label="Confirm closing the election" className="rounded-md border border-gray-300 p-3 space-y-2">
      <p className="text-sm font-medium">Close voting now? No more ballots will be accepted, and this can&apos;t be undone.</p>
      <div className="flex gap-2 justify-end">
        <TextButton className="ring-1" onClick={() => setConfirming(false)}>Cancel</TextButton>
        <TonalButton onClick={onCloseElection}>Close and count</TonalButton>
      </div>
    </div>
  )
}

const RecountForm: React.FC<{ numWinners: number, onUpdateNumWinners: (winners: number) => void }> = ({ numWinners, onUpdateNumWinners }) => {
  const [rawNumWinners, setRawNumWinners] = useState(numWinners.toString())
  return (
    <div className="mt-2 space-y-2">
      <p className="text-sm">This election was created before the number of seats was saved with it. These are the results for {plural(numWinners, "seat", "seats")}.</p>
      <TextInput label="Number of seats" type="number" value={rawNumWinners} onChange={setRawNumWinners} />
      <TonalButton className="w-full" disabled={isNaN(parseInt(rawNumWinners))} onClick={() => {
        if (!isNaN(parseInt(rawNumWinners))) {
          onUpdateNumWinners(parseInt(rawNumWinners))
        }
      }}>
        Re-run results
      </TonalButton>
    </div>
  )
}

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

