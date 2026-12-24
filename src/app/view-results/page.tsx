"use client"
import { FilledButton, TextButton, TonalButton } from "@/components/Buttons";
import { Card } from "@/components/Card";
import { useShareableVotingUrl } from "@/data/electionsClient";
import { useElectionResults, useCloseElection, useCurrentUser, useGuestVoters } from "@/data/queries";
import { analyticsEvents } from "@/data/firebaseClient";
import { Election, ElectionUser, ElectionWinnersResponse, VoteCountingRound } from "@/data/model/models";
import CircularProgress from "@/components/CircularProgress";
import { Suspense, useEffect, useState } from "react";
import { anyHasPhoto, CandidateAvatar } from "@/components/Avatar";
import { CandidateDescription } from "@/components/CandidateDescription";
import { formatClosingTime } from "@/data/closingTime";
import { useSearchParams } from "next/navigation";
import { ErrorMessage } from "@/components/ErrorMessage";
import { RoundBarChart } from "@/components/RoundBarChart";
import { QRCodeSVG } from "qrcode.react";
import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight, Clock, EyeOff, Globe, Link2, Lock, Mail, PartyPopper, Pencil, Square, Users } from "lucide-react";
import { Tab, Tabs } from "@/components/Tabs";
import { ResultsNotificationToggle } from "@/components/ResultsNotificationToggle";
import { GuestInvites } from "@/components/GuestInvites";
import { RefreshIndicator } from "@/components/RefreshIndicator";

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
  const query = useElectionResults({
    pollMs: TURNOUT_POLL_MS,
    shouldPoll: (data) => isAdminOf(data) && data!.election.isOpen,
  })
  const { data: response, isPending, error, refetch } = query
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
      <RefreshIndicator query={query} />
      {error && response == null ? (<ErrorMessage> {error.message} </ErrorMessage>) : <></>}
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

/**
 * The page is three parts, top to bottom: the election (status, what to do now, admin actions),
 * then either the administrator's Voters card (open) or the results (closed), then the details.
 */
const ElectionResults: React.FC<ElectionResultsProps> = ({ data, isAdmin, justCreated, onCloseElection, isClosing, closeError }) => {
  const { election, voters, voteCountingResponse } = data
  // An election can hide who voted; then only the number is shown, from voterCount.
  const ballots = data.voterCount ?? voters.length
  const seats = election.numWinners
  const showPhotos = anyHasPhoto(election.candidates)
  const showsVoters = election.showVoters ?? true
  const showVoterList = showsVoters && !(isAdmin && election.isOpen)

  return (
    <div className="flex flex-col items-center w-full space-y-4">
      <div className="w-full max-w-[560px] space-y-4">
        <Card className="space-y-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold flex-1">{election.name}</h1>
              {election.isPrivate ? <InviteOnlyBadge /> : election.allowsAnonymous ? <PublicBadge /> : <></>}
              <StatusBadge isOpen={election.isOpen} />
            </div>
            <p className="text-sm text-on-surface-variant">
              {plural(seats, "seat", "seats")} · {plural(election.candidates.length, "candidate", "candidates")} · {plural(ballots, "ballot", "ballots")} cast
            </p>
            {election.isOpen && election.closesAt != null ? (
              <p className="text-sm text-on-surface-variant flex items-center gap-1">
                <Clock size={16} aria-hidden="true" /> Closes {formatClosingTime(election.closesAt)}
              </p>
            ) : <></>}
          </div>

          {isAdmin && justCreated && election.isOpen ? (
            <p role="status" className="flex items-center gap-2 rounded-md bg-primary-container text-on-primary-container px-3 py-2 text-sm">
              <PartyPopper size={18} aria-hidden="true" className="shrink-0" />
              {election.isPrivate ? "Your election is ready. Invite voters below." : "Your election is ready. Share the link below with voters."}
            </p>
          ) : <></>}

          {election.isOpen ? <VotingStatus election={election} isAdmin={isAdmin} /> : <></>}

          {isAdmin && election.isOpen ? (
            <AdminActions
              election={election}
              hasVotes={election.voters.length > 0}
              onCloseElection={onCloseElection}
              isClosing={isClosing}
            />
          ) : <></>}
          {closeError ? <ErrorMessage>{closeError}</ErrorMessage> : <></>}
        </Card>

        {isAdmin && election.isOpen ? <VotersCard data={data} ballots={ballots} /> : <></>}

        {voteCountingResponse != null ? (
          <>
            <Card className="space-y-2">
              <h2 className="text-lg font-bold">{voteCountingResponse.winners.length === 1 ? "Winner" : "Winners"}</h2>
              <ol className="space-y-1" aria-label="Winners">
                {voteCountingResponse.winners.map((winner) => (
                  <li key={winner.candidate.id} className={`flex ${showPhotos ? "items-center" : "items-baseline"} justify-between gap-4 rounded-md bg-primary-container text-on-primary-container px-3 py-2`}>
                    {showPhotos ? <CandidateAvatar name={winner.candidate.name} photoId={winner.candidate.photoId} className="size-12 text-lg" /> : <></>}
                    <span className="flex-1 font-bold text-lg break-words min-w-0">{winner.candidate.name}</span>
                    <span className="text-sm whitespace-nowrap">{formatNumber(winner.votes)} votes</span>
                  </li>
                ))}
              </ol>
              <p className="text-sm text-on-surface-variant">Exhausted votes: {formatNumber(voteCountingResponse.exhausted)}</p>
            </Card>

            {voteCountingResponse.rounds.length > 0 ? (
              <Card className="space-y-1">
                <h2 className="text-lg font-bold">Step-by-Step</h2>
                <VotingRoundsViewer rounds={voteCountingResponse.rounds} />
              </Card>
            ) : <></>}
          </>
        ) : <></>}

        <Card className="divide-y divide-outline-variant py-1">
          <Collapsible title={`Candidates (${election.candidates.length})`}>
            {showPhotos ? (
              <ul className="space-y-3">
                {election.candidates.map((candidate) => (
                  <li key={candidate.id} className="flex items-center gap-3 text-sm">
                    <CandidateAvatar name={candidate.name} photoId={candidate.photoId} />
                    <div className="min-w-0 flex-1 break-words">
                      {candidate.name}
                      <CandidateDescription text={candidate.description} className="text-xs" />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="list-disc list-inside">
                {election.candidates.map((candidate) => (
                  <li key={candidate.id} className="text-sm">
                    {candidate.name}
                    <CandidateDescription text={candidate.description} className="ml-5 text-xs" />
                  </li>
                ))}
              </ul>
            )}
          </Collapsible>

          {showVoterList ? (
            <Collapsible title={`Voters (${voters.length})`}>
              <VoterList voters={voters} groupUnnamed={election.allowsAnonymous} />
            </Collapsible>
          ) : !showsVoters && !(isAdmin && election.isOpen) ? (
            <div className="py-3"><HiddenVotersNote /></div>
          ) : <></>}
        </Card>
      </div>
    </div>
  );
};

/** With `groupUnnamed` (public elections, where most voters may have no name) unnamed voters are only counted. */
const VoterList: React.FC<{ voters: ElectionUser[], groupUnnamed?: boolean }> = ({ voters, groupUnnamed = false }) => {
  if (voters.length === 0) return <p className="text-sm text-on-surface-variant">Nobody has voted yet.</p>
  const listed = groupUnnamed ? voters.filter((voter) => voter.name !== "") : voters
  const unnamed = voters.length - listed.length
  return (
    <ul className="list-disc list-inside" aria-label="Who voted">
      {listed.map((voter) => (
        <li key={voter.id} className="text-sm">
          {voter.name === "" ? `Anonymous (${voter.id})` : voter.name}
          {voter.isGuest ? <span className="text-on-surface-variant"> (guest)</span> : <></>}
        </li>
      ))}
      {unnamed > 0 ? <li className="text-sm">{plural(unnamed, "anonymous voter", "anonymous voters")}</li> : <></>}
    </ul>
  )
}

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

const PublicBadge: React.FC = () => (
  <span className="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wide rounded-full px-3 py-1 bg-secondary-container text-on-secondary-container">
    <Globe size={12} aria-hidden="true" />Public
  </span>
)

/** What happens next while voting is open, and the voter's way in: Vote, or the invite note. */
const VotingStatus: React.FC<{ election: Election, isAdmin: boolean }> = ({ election, isAdmin }) => (
  <div className="space-y-3">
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
      <Link href={`/vote?electionId=${election.id}`} className="block">
        <FilledButton className="w-full">Vote</FilledButton>
      </Link>
    )}
    <ResultsNotificationToggle electionId={election.id} />
  </div>
)

/** Edit and Close, for the election's administrators while voting is open. */
const AdminActions: React.FC<{
  election: Election,
  hasVotes: boolean,
  onCloseElection: () => void,
  isClosing: boolean,
}> = ({ election, hasVotes, onCloseElection, isClosing }) => {
  const [confirming, setConfirming] = useState(false)
  return (
    <div className="space-y-2 border-t border-outline-variant pt-3">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Administrator actions">
        {election.isOpen ? (
          <Link href={`/edit-election?electionId=${election.id}`}>
            <TextButton className="ring-1 ring-outline gap-2"><Pencil size={16} aria-hidden="true" />{hasVotes
              ? <><span className="sm:hidden">Edit</span><span className="hidden sm:inline">Change closing time</span></>
              : "Edit"}</TextButton>
          </Link>
        ) : <></>}
        {election.isOpen ? (
          isClosing
            ? <CircularProgress size={24} />
            : (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                disabled={confirming}
                className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-error ring-1 ring-outline hover:bg-error/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-error disabled:opacity-40 whitespace-nowrap"
              >
                <Square size={14} aria-hidden="true" />Close election
              </button>
            )
        ) : <></>}
      </div>
      {confirming && !isClosing ? (
        <div role="group" aria-label="Confirm closing the election" className="rounded-md border border-outline p-3 space-y-2">
          <p className="text-sm font-medium">Close voting now? No more ballots will be accepted, and this can&apos;t be undone.</p>
          <div className="flex gap-2 justify-end">
            <TextButton className="ring-1 ring-outline" onClick={() => setConfirming(false)}>Cancel</TextButton>
            <FilledButton onClick={() => { setConfirming(false); onCloseElection() }}>Close and count</FilledButton>
          </div>
        </div>
      ) : <></>}
    </div>
  )
}

/**
 * Everything about who votes, for administrators while the election is open: how many have voted
 * (kept current by polling), and tabs to share the link, invite people and see who voted.
 * Invite-only elections have no public link and don't list voters, so they show only invites.
 */
const VotersCard: React.FC<{ data: ElectionWinnersResponse, ballots: number }> = ({ data, ballots }) => {
  const { election, voters } = data
  const { data: guests } = useGuestVoters(election.id, true)
  const showsVoters = election.showVoters ?? true
  const isPrivate = election.isPrivate ?? false

  // Invite-only elections have no public link; elections that hide voters have no list of them.
  const tabs: (Tab & { panel: React.ReactNode })[] = [
    ...(isPrivate ? [] : [{ id: "link", label: <><Link2 size={16} aria-hidden="true" className="hidden sm:inline" />Link</>, name: "Link", panel: <SharePanel election={election} /> }]),
    { id: "invites", label: <><Mail size={16} aria-hidden="true" className="hidden sm:inline" />Invites{guests?.length ? <Count n={guests.length} /> : <></>}</>, name: "Invites", panel: <GuestInvites electionId={election.id} isPrivate={isPrivate} isPublic={election.allowsAnonymous} /> },
    ...(showsVoters ? [{ id: "voted", label: <><Users size={16} aria-hidden="true" className="hidden sm:inline" />Voted<Count n={voters.length} /></>, name: "Voted", panel: <VoterList voters={voters} groupUnnamed={election.allowsAnonymous} /> }] : []),
  ]
  const [tab, setTab] = useState(tabs[0].id)
  const selected = tabs.find(t => t.id === tab) ?? tabs[0]

  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold">Voters</h2>
          <p className="text-xs text-on-surface-variant">Updates automatically. Results stay hidden until the election closes.</p>
        </div>
        <p aria-live="polite" className="text-right shrink-0">
          <span className="block text-3xl font-bold leading-none" data-testid="turnout-count">{formatNumber(ballots)}</span>
          <span className="text-xs text-on-surface-variant">voted so far</span>
        </p>
      </div>
      {showsVoters ? <></> : <HiddenVotersNote />}

      {tabs.length === 1 ? (
        <div className="space-y-3 border-t border-outline-variant pt-3">
          <h3 className="font-medium flex items-center gap-2"><Mail size={18} aria-hidden="true" />Invites</h3>
          {selected.panel}
        </div>
      ) : (
        <Tabs label="Ways to vote" selected={selected.id} onSelect={setTab} tabs={tabs}>
          {selected.panel}
        </Tabs>
      )}
    </Card>
  )
}

const HiddenVotersNote: React.FC = () => (
  <p className="text-sm text-on-surface-variant flex items-center gap-2">
    <EyeOff size={16} aria-hidden="true" className="shrink-0" />
    Voters&apos; names are hidden for this election. Only the number who voted is shown.
  </p>
)

const Count: React.FC<{ n: number }> = ({ n }) => (
  <span className="rounded-full bg-surface-container-high text-on-surface-variant text-xs px-1.5 min-w-5 text-center">{formatNumber(n)}</span>
)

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
        <p className="text-sm text-on-surface-variant">{election.allowsAnonymous
          ? "Anyone with this link can vote without signing in, once per browser."
          : "Anyone with this link can sign in and vote once."}</p>
        <label className="sr-only" htmlFor="voting-link">Voting link</label>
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

  const votes = (n: number) => `${formatNumber(n)} votes`

  return (
    <div className="w-full flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <TonalButton onClick={goPrev} disabled={currentRoundIndex === 0} className="gap-1 px-2 sm:pl-3 sm:pr-4">
          <ChevronLeft size={18} aria-hidden="true" /><span className="sr-only sm:not-sr-only">Previous</span>
        </TonalButton>
        <h3 className="text-base font-bold text-center whitespace-nowrap" aria-live="polite">
          Round {currentRound.roundNumber} of {rounds.length}
        </h3>
        <TonalButton onClick={goNext} disabled={currentRoundIndex === rounds.length - 1} className="gap-1 px-2 sm:pl-4 sm:pr-3">
          <span className="sr-only sm:not-sr-only">Next</span><ChevronRight size={18} aria-hidden="true" />
        </TonalButton>
      </div>
      <p className="text-sm text-on-surface-variant">
        Action: {currentRound.action} · Quota: {formatNumber(currentRound.quota)}
      </p>

      <RoundBarChart rounds={rounds} roundIndex={currentRoundIndex} />

      <div className="border-t border-outline-variant">
        <Collapsible title={`Round ${currentRound.roundNumber} in numbers`}>
          <div className="space-y-3 text-sm">
            <div>
              <h4 className="font-semibold">Winners</h4>
              {currentRound.winners.length === 0
                ? <p className="text-on-surface-variant">None yet</p>
                : (
                  <ul className="list-disc list-inside">
                    {currentRound.winners.map((winner) => (
                      <li key={winner.candidate.id}>{winner.candidate.name} — {votes(winner.votes)}</li>
                    ))}
                  </ul>
                )}
            </div>
            <div>
              <h4 className="font-semibold">Candidates</h4>
              <ul className="list-disc list-inside">
                {currentRound.candidates.map((c) => (
                  <li key={c.candidate.id}>{c.candidate.name} — {votes(c.votes)}</li>
                ))}
              </ul>
            </div>
            <p>Exhausted votes: {formatNumber(currentRound.exhausted)}</p>
          </div>
        </Collapsible>
      </div>
    </div>
  );
};

