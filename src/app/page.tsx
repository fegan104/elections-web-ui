'use client'
import { useCurrentUsersElections, useSetElectionArchived } from "@/data/queries"
import { Election, ElectionId } from "@/data/model/models"
import FloatingActionButton, { TextButton, TonalButton } from "@/components/Buttons";
import { ErrorMessage } from "@/components/ErrorMessage";
import useFirebaseUser from "@/data/useFirebaseUser";
import { Archive, ArchiveRestore, CirclePlus } from "lucide-react";
import { Tabs } from "@/components/Tabs";
import { useEffect, useRef, useState } from "react";
import { formatClosingTime } from "@/data/closingTime"
import Link from "next/link";

export default function Home() {
  const { status } = useFirebaseUser()

  // While Firebase restores the session, render both and let the sign-in hint pick one with CSS
  // (see AUTH_HINT_SCRIPT in layout.tsx). That works in the static HTML before React has loaded,
  // so a returning user never sees the landing page flash. Each keeps its place in the tree, so
  // nothing remounts once auth resolves.
  const loading = status == "loading"
  return (
    <>
      {status != "unauthenticated" && (
        <div className={loading ? "signed-in-only" : undefined}>
          <ViewElections />
        </div>
      )}
      {status != "authenticated" && (
        <div className={loading ? "signed-out-only" : undefined}>
          <LandingPage />
          <FloatingCreateElectionButton />
        </div>
      )}
    </>
  )
}

const LandingPage = () => {
  return (
    <main className="max-w-3xl mx-auto px-4 py-12 space-y-10 text-on-surface">
      <section className="space-y-4 text-center">
        <h1 className="text-3xl font-bold">Run Fair Elections with STV</h1>
        <p>
          This tool helps you run elections using{" "}
          <span className="font-semibold">Single Transferable Vote (STV)</span> — a voting method that gives everyone a fair say and leads to more balanced results.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">What is STV?</h2>
        <p>
          With STV, voters <strong>rank candidates</strong> in order of preference.
        </p>
        <blockquote className="bg-surface-container-low border-l-4 border-outline p-3 italic">
          1. Jamie<br />
          2. Alex<br />
          3. Taylor
        </blockquote>
        <p>
          This helps make sure your vote still counts, even if your top choice doesn&apos;t win.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">How it works</h2>
        <ul className="list-disc list-inside space-y-1">
          <li>Voters rank the candidates</li>
          <li>A quota is calculated</li>
          <li>Candidates who reach the quota are elected</li>
          <li>Extra and eliminated votes are transferred</li>
          <li>This repeats until all seats are filled</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Why use it?</h2>
        <ul className="list-disc list-inside space-y-1">
          <li>More fair and representative</li>
          <li>Less wasted votes</li>
          <li>Encourages honest rankings</li>
          <li>Great for groups, teams, and councils</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">How to get started</h2>
        <ol className="list-decimal list-inside space-y-1">
          <li>Create your election</li>
          <li>Add candidates</li>
          <li>Share the voting link</li>
          <li>See the results when voting ends</li>
        </ol>
      </section>

      <div className="text-center pt-4 space-y-2">
        <Link href="/sign-up">
          <TonalButton className="w-full">Create an Account</TonalButton>
        </Link>
        <p>or</p>
        <Link href="/about">
          <TextButton className="w-full">Learn how STV works in detail</TextButton>
        </Link>
      </div>
    </main>
  );
};

const ViewElections = () => {
  return (
    <main className="pb-12">
      <h1 className="text-lg px-4">Elections</h1>

      <ViewElectionsContent />

      <FloatingCreateElectionButton />
    </main>
  )
}

const ViewElectionsContent = () => {
  const { data, isPending, error } = useCurrentUsersElections()

  if (data) {
    // Possibly last visit's list, refreshing in the background.
    return <ArchivableElectionList elections={data} />
  } else if (isPending) {
    return <ElectionListSkeleton />
  } else if (error) {
    return (
      <ErrorMessage>
        {error.message}
      </ErrorMessage>
    )
  }
}

type ElectionsTab = "active" | "archived"

/** The Archived tab is kept in the URL hash, so Back from an archived election's results returns to it. */
const ARCHIVED_HASH = "#archived"

/** What the snackbar offers to undo: the last archive or unarchive. */
interface ArchiveChange {
  electionId: ElectionId
  name: string
  archived: boolean
  failed?: boolean
}

/**
 * The elections in two tabs: Active, and Archived for the ones the user has put away. Archiving
 * moves a card at once and shows a snackbar with Undo, as Material does for reversible actions.
 */
const ArchivableElectionList: React.FC<{ elections: Election[] }> = ({ elections }) => {
  const [tab, setTab] = useState<ElectionsTab>("active")
  const [change, setChange] = useState<ArchiveChange | null>(null)
  const setArchived = useSetElectionArchived()

  useEffect(() => {
    if (window.location.hash === ARCHIVED_HASH) setTab("archived")
  }, [])

  const selectTab = (id: string) => {
    const next = id === "archived" ? "archived" : "active"
    setTab(next)
    const url = window.location.pathname + window.location.search + (next === "archived" ? ARCHIVED_HASH : "")
    window.history.replaceState(window.history.state, "", url)
  }

  const archive = (election: Election, archived: boolean) => {
    const next: ArchiveChange = { electionId: election.id, name: election.name, archived }
    setChange(next)
    setArchived.mutate(
      { electionId: election.id, archived },
      { onError: () => setChange({ ...next, failed: true }) },
    )
  }

  const undo = () => {
    if (!change) return
    setArchived.mutate({ electionId: change.electionId, archived: !change.archived })
    setChange(null)
  }

  if (elections.length === 0) return <></>

  const archived = elections.filter(e => e.isArchived)
  const active = elections.filter(e => !e.isArchived)
  const shown = tab === "archived" ? archived : active

  return (
    <div className="px-4">
      <Tabs
        label="Elections"
        selected={tab}
        onSelect={selectTab}
        tabs={[
          { id: "active", label: "Active" },
          {
            id: "archived",
            label: <>Archived{archived.length > 0 ? <span className="text-xs rounded-full bg-secondary-container text-on-secondary-container px-1.5 min-w-5">{archived.length}</span> : <></>}</>,
            name: `Archived (${archived.length})`,
          },
        ]}
      >
        {shown.length > 0
          ? <ElectionList elections={shown} onArchive={archive} />
          : <EmptyTab tab={tab} />}
      </Tabs>
      {change ? <ArchiveSnackbar change={change} onUndo={undo} onDismiss={() => setChange(null)} /> : <></>}
    </div>
  )
}

const EmptyTab: React.FC<{ tab: ElectionsTab }> = ({ tab }) => (
  <div className="flex flex-col items-center text-center gap-2 py-12 px-4 text-on-surface-variant">
    <Archive aria-hidden="true" className="size-10 opacity-60" />
    {tab === "archived" ? (
      <>
        <p className="text-base text-on-surface">No archived elections</p>
        <p className="text-sm max-w-sm">Archive an election to hide it from your list. You can still open it, and unarchive it any time.</p>
      </>
    ) : (
      <>
        <p className="text-base text-on-surface">All your elections are archived</p>
        <p className="text-sm max-w-sm">They&apos;re in the Archived tab. New elections show up here.</p>
      </>
    )}
  </div>
)

/** How long the snackbar stays up, per Material's guidance for snackbars with an action. */
const SNACKBAR_MS = 6000

const ArchiveSnackbar: React.FC<{ change: ArchiveChange, onUndo: () => void, onDismiss: () => void }> = ({ change, onUndo, onDismiss }) => {
  const dismiss = useRef(onDismiss)
  dismiss.current = onDismiss

  useEffect(() => {
    const timer = setTimeout(() => dismiss.current(), SNACKBAR_MS)
    return () => clearTimeout(timer)
  }, [change])

  const message = change.failed
    ? `Couldn't ${change.archived ? "archive" : "unarchive"} "${change.name}". Try again.`
    : `${change.archived ? "Archived" : "Unarchived"} "${change.name}"`

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="archive-snackbar"
      // Above the Create button on phones, as Material places snackbars over a FAB.
      className="fixed bottom-24 md:bottom-4 left-1/2 z-50 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md
        flex items-center gap-2 rounded-md bg-inverse-surface text-inverse-on-surface shadow-lg ps-4 pe-2 py-2"
    >
      <span className="flex-1 min-w-0 text-sm break-words">{message}</span>
      {change.failed ? <></> : (
        <TextButton className="!text-inverse-primary hover:!bg-inverse-on-surface/10" onClick={onUndo}>
          Undo
        </TextButton>
      )}
    </div>
  )
}

/** Placeholder cards in the shape of the election cards while the list loads. */
const ElectionListSkeleton = () => {
  return (
    <div role="status" aria-label="Loading elections" className="grid lg:grid-cols-3 md:grid-cols-2 sm:grid-cols-1 gap-4 p-4">
      {[0, 1, 2].map((i) => (
        <div key={i} data-testid="election-skeleton" className="bg-surface-container-high rounded-lg p-4 space-y-3 motion-safe:animate-pulse">
          <div className="h-5 w-2/3 rounded bg-surface-container-highest" />
          <div className="h-4 w-1/3 rounded bg-surface-container-highest" />
          <div className="space-y-2 pt-1">
            <div className="h-3 w-1/2 rounded bg-surface-container-highest" />
            <div className="h-3 w-2/5 rounded bg-surface-container-highest" />
            <div className="h-3 w-1/2 rounded bg-surface-container-highest" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <div className="h-10 w-16 rounded-full bg-surface-container-highest" />
            <div className="h-10 w-28 rounded-full bg-surface-container-highest" />
          </div>
        </div>
      ))}
    </div>
  )
}

const ElectionList: React.FC<{ elections: Election[], onArchive: (election: Election, archived: boolean) => void }> = ({ elections, onArchive }) => {
  return (
    <div className="grid lg:grid-cols-3 md:grid-cols-2 sm:grid-cols-1 gap-4 pb-4">
      {elections.map((election) => <div key={election.id} data-testid="election-card" className="bg-primary-container rounded-lg p-4">
        <div className="space-y-3 flex flex-col h-full">

          <div className="flex items-start gap-2">
            <div className="flex-1 min-w-0">
              <ElectionStatus election={election} />
            </div>
            <ArchiveButton election={election} onArchive={onArchive} />
          </div>

          <div className="flex flex-1 flex-col place-content-end">

            <div className="flex flex-wrap justify-end items-center gap-2">

              <Link href={`/vote?electionId=${election.id}`} className={`${!election.isOpen || election.isPrivate ? "hidden" : ""}`}>
                <TextButton className="ring-primary ring-1"> {"Vote"} </TextButton>
              </Link>

              <Link href={`/view-results?electionId=${election.id}`}>
                <TextButton className="ring-primary ring-1"> {"View Results"} </TextButton>
              </Link>
            </div>

          </div>
        </div>
      </div>)}
    </div>
  )
};

const ElectionStatus: React.FC<{ election: Election }> = ({ election }) => {
  return (
    <div>
      <h2 className="text-lg font-bold underline">{election.name}</h2>
      <div>
        <span className="text-base font-bold">Status: </span>
        <span className="text-base">{election.isOpen ? "Open" : "Closed"}{election.isPrivate ? " · Invite only" : ""}</span>
      </div>
      {election.isOpen && election.closesAt != null ? (
        <div className="text-sm">Closes {formatClosingTime(election.closesAt)}</div>
      ) : <></>}

      <div>
        <h3 className="font-bold">Candidates:</h3>
        <ul className="my-1 list-disc list-inside">
          {election.candidates.map((candidate) => (
            <li key={candidate.id} className="text-sm">
              {candidate.name}
            </li>
          ))}
        </ul>
      </div>

      <div>
        <h3 className="font-bold">Voters: {election.voters.length} total votes</h3>
      </div>
    </div>
  )
}

/** A Material standard icon button that archives the election, or unarchives an archived one. */
const ArchiveButton: React.FC<{ election: Election, onArchive: (election: Election, archived: boolean) => void }> = ({ election, onArchive }) => {
  const label = `${election.isArchived ? "Unarchive" : "Archive"} ${election.name}`
  return (
    <button
      type="button"
      aria-label={label}
      title={election.isArchived ? "Unarchive" : "Archive"}
      onClick={() => onArchive(election, !election.isArchived)}
      className="-mt-2 -me-2 shrink-0 size-10 inline-flex items-center justify-center rounded-full text-on-primary-container
        hover:bg-on-primary-container/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {election.isArchived
        ? <ArchiveRestore aria-hidden="true" className="size-5" />
        : <Archive aria-hidden="true" className="size-5" />}
    </button>
  )
}

function FloatingCreateElectionButton() {
  return <div className="md:hidden">
    <Link href="/create-election">
      <FloatingActionButton label={"Create"} icon={<CirclePlus className="size-6" />} />
    </Link>
  </div>;
}
