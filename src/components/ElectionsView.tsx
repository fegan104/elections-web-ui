"use client"
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Archive, ArchiveRestore, ChevronRight } from "lucide-react";
import { useCurrentUsersElections, useSetElectionArchived } from "@/data/queries";
import { Election, ElectionId } from "@/data/model/models";
import { formatClosingTime } from "@/data/closingTime";
import { TextButton } from "@/components/Buttons";
import { ErrorMessage } from "@/components/ErrorMessage";
import { OverflowMenu } from "@/components/OverflowMenu";

/**
 * The signed-in user's elections: the active ones, or with `archived` the ones they put away.
 * Archiving or unarchiving moves a card out at once and shows a snackbar with Undo, as Material
 * does for reversible actions.
 */
export function ElectionsView({ archived }: { archived: boolean }) {
  const { data, isPending, error } = useCurrentUsersElections()

  if (data) {
    // Possibly last visit's list, refreshing in the background.
    return <ArchivableElectionList elections={data} archived={archived} />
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

const ArchivableElectionList: React.FC<{ elections: Election[], archived: boolean }> = ({ elections, archived }) => {
  const [change, setChange] = useState<ArchiveChange | null>(null)
  const setArchived = useSetElectionArchived()

  const archive = (election: Election, isArchived: boolean) => {
    const next: ArchiveChange = { electionId: election.id, name: election.name, archived: isArchived }
    setChange(next)
    setArchived.mutate(
      { electionId: election.id, archived: isArchived },
      { onError: () => setChange({ ...next, failed: true }) },
    )
  }

  const undo = () => {
    if (!change) return
    setArchived.mutate({ electionId: change.electionId, archived: !change.archived })
    setChange(null)
  }

  const archivedElections = elections.filter(e => e.isArchived)
  const shown = archived ? archivedElections : elections.filter(e => !e.isArchived)

  return (
    <div className="px-4 pt-2">
      {archived ? <></> : <ArchivedRow count={archivedElections.length} />}
      {shown.length > 0
        ? <ElectionList elections={shown} onArchive={archive} />
        : <EmptyState archived={archived} anyElections={elections.length > 0} />}
      {change ? <ArchiveSnackbar change={change} onUndo={undo} onDismiss={() => setChange(null)} /> : <></>}
    </div>
  )
}

/**
 * On phones, where there's no navigation drawer, a list item at the top of the list leads to the
 * archived elections, like the Archived row atop a chat list. Desktop has it in the drawer.
 */
const ArchivedRow: React.FC<{ count: number }> = ({ count }) => {
  if (count === 0) return <></>
  return (
    <Link
      href="/archived"
      data-testid="archived-row"
      className="md:hidden flex items-center gap-4 h-14 -mx-4 px-4 mb-2 text-on-surface hover:bg-on-surface/5
        focus:outline-none focus-visible:bg-on-surface/10"
    >
      <Archive aria-hidden="true" className="size-6 text-on-surface-variant" />
      <span className="flex-1 text-base">Archived</span>
      <span className="text-sm text-on-surface-variant">{count}</span>
      <ChevronRight aria-hidden="true" className="size-5 text-on-surface-variant" />
    </Link>
  )
}

const EmptyState: React.FC<{ archived: boolean, anyElections: boolean }> = ({ archived, anyElections }) => {
  if (!archived && !anyElections) return <></>
  return (
    <div className="flex flex-col items-center text-center gap-2 py-12 px-4 text-on-surface-variant">
      <Archive aria-hidden="true" className="size-10 opacity-60" />
      {archived ? (
        <>
          <p className="text-base text-on-surface">No archived elections</p>
          <p className="text-sm max-w-sm">Archive an election from its menu to hide it from your list. You can still open it, and unarchive it any time.</p>
        </>
      ) : (
        <>
          <p className="text-base text-on-surface">All your elections are archived</p>
          <p className="text-sm max-w-sm">
            Find them in <Link href="/archived" className="text-primary underline">Archived</Link>. New elections show up here.
          </p>
        </>
      )}
    </div>
  )
}

/** What the snackbar offers to undo: the last archive or unarchive. */
interface ArchiveChange {
  electionId: ElectionId
  name: string
  archived: boolean
  failed?: boolean
}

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
            <ElectionMenu election={election} onArchive={onArchive} />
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

/** The card's overflow menu, holding Archive (or Unarchive on an archived election). */
const ElectionMenu: React.FC<{ election: Election, onArchive: (election: Election, archived: boolean) => void }> = ({ election, onArchive }) => (
  <OverflowMenu
    label={`More options for ${election.name}`}
    className="-mt-2 -me-2 shrink-0"
    buttonClassName="text-on-primary-container hover:bg-on-primary-container/10"
    items={[
      election.isArchived
        ? { label: "Unarchive", icon: <ArchiveRestore className="size-5" />, onSelect: () => onArchive(election, false) }
        : { label: "Archive", icon: <Archive className="size-5" />, onSelect: () => onArchive(election, true) },
    ]}
  />
)

