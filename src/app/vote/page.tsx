"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers"
import {
  DndContext,
  closestCenter,
  useSensor,
  useSensors,
  PointerSensor,
  KeyboardSensor,
  DragEndEvent,
  SensorDescriptor,
  SensorOptions,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import CircularProgress from "@/components/CircularProgress";
import { ElectionCandidate, ElectionId } from "@/data/model/models";
import { ApiError, useCurrentUser, useElection, useGuestCode, useSendVote, useVoterBallot } from "@/data/queries";
import { TextButton, TonalButton } from "@/components/Buttons";
import { Card } from "@/components/Card";
import useFirebaseUser from "@/data/useFirebaseUser";
import { analyticsEvents } from "@/data/firebaseClient";
import Link from "next/link";
import { ArrowDown, ArrowUp, Check, UserRound, X } from "lucide-react";

export default function Vote() {
  return (
    <Suspense>
      <VoteScreen />
    </Suspense>
  )
}

function VoteScreen() {
  const { data: election, isPending, error } = useElection()
  const sendVoteMutation = useSendVote()
  const { status } = useFirebaseUser()
  const { data: currentUser } = useCurrentUser()
  const guestCode = useGuestCode()
  const ballotQuery = useVoterBallot(election?.id)
  const [items, setItems] = useState<ElectionCandidate[]>([]);
  const [submitted, setSubmitted] = useState(false)
  /** True while changing a ballot that was already cast. */
  const [changing, setChanging] = useState(false)
  const [reviewing, setReviewing] = useState(false)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 10 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const itemIds = items.map(it => it.id)
    const oldIndex = itemIds.indexOf(active.id as string);
    const newIndex = itemIds.indexOf(over.id as string);
    setItems(arrayMove(items, oldIndex, newIndex));
  };

  const removeSelecteditem = (id: string) => {
    setItems(items.filter((it) => it.id != id))
  }

  const moveItem = (index: number, offset: number) => {
    const target = index + offset
    if (target < 0 || target >= items.length) return
    setItems(arrayMove(items, index, target))
  }

  const onAddCandidateToRankingList = (item: ElectionCandidate) => {
    if (items.some(c => c.id === item.id)) {
      removeSelecteditem(item.id)
      return
    }
    setItems([...items, item])
  }

  const castVote = () => {
    if (!election) return
    setReviewing(false)
    sendVoteMutation.mutate(
      { electionId: election.id, rankings: items, guestCode },
      {
        onSuccess: () => {
          setSubmitted(true)
          setChanging(false)
          analyticsEvents.trackVote()
        },
      }
    )
  }

  /** Opens the ballot for changes, starting from the one already cast. */
  const changeVote = () => {
    if (!election) return
    const byId = new Map(election.candidates.map(c => [c.id, c]))
    const saved = ballotQuery.data?.rankings ?? []
    if (saved.length > 0) {
      setItems(saved.map(r => byId.get(r.candidateId)).filter((c): c is ElectionCandidate => c != null))
    }
    sendVoteMutation.reset()
    setSubmitted(false)
    setChanging(true)
  }

  const errorCode = sendVoteMutation.error instanceof ApiError ? sendVoteMutation.error.code : null
  const ballotErrorCode = ballotQuery.error instanceof ApiError ? ballotQuery.error.code : null
  const guestLabel = ballotQuery.data?.guestLabel ?? null

  if (submitted && election) {
    return (
      <VoteMessage
        title="Your ballot was submitted ✅"
        detail="Thanks for voting. You can change your vote until the organizer closes the election, and results will be shown then."
        electionId={election.id}
        onChangeVote={changeVote}
      />
    )
  }

  if (isPending) {
    return (<CircularProgress />)
  }

  if (error) {
    return (
      <div>
        <h3 className="flex justify-center">We can&apos;t find that election 🤔</h3>
      </div>
    )
  }

  if (!election) return null

  if (guestCode && ballotErrorCode === "guest_voter_not_found") {
    return (
      <VoteMessage
        title="This voting link isn't valid"
        detail="It may have been removed or mistyped. Ask the organizer for a new link."
        electionId={election.id}
      />
    )
  }

  if (!election.isOpen || errorCode === "election_closed") {
    return (
      <VoteMessage
        title="This election is closed"
        detail="Voting has ended, so it no longer accepts ballots."
        electionId={election.id}
      />
    )
  }

  if (ballotQuery.isLoading) {
    return (<CircularProgress />)
  }

  const ballot = ballotQuery.data
  // Fall back to the election's voter list if the ballot couldn't be loaded.
  const hasVoted = errorCode === "already_voted" || (ballot?.hasVoted ?? (
    !guestCode && status === "authenticated" && currentUser != null && election.voters.includes(currentUser.id)
  ))
  if (hasVoted && !changing) {
    const canChange = ballot?.canChange === true && errorCode !== "already_voted"
    return canChange ? (
      <VoteMessage
        title="You've voted in this election"
        detail="You can change your vote until the organizer closes the election. Results will be shown then."
        electionId={election.id}
        onChangeVote={changeVote}
      />
    ) : (
      <VoteMessage
        title="You've already voted in this election"
        detail="Each person can vote once. Results will be shown once the organizer closes the election."
        electionId={election.id}
      />
    )
  }

  const canVote = guestCode != null || status === 'authenticated'

  return (
    <div className="space-y-4">
      <div className="text-center space-y-1">
        <h1 className="text-xl font-bold">{election.name}</h1>
        {guestLabel ? (
          <p className="flex justify-center">
            <span className="inline-flex items-center gap-1 rounded-lg border border-outline px-3 py-1 text-sm text-on-surface-variant">
              <UserRound size={16} aria-hidden="true" />Voting as {guestLabel}
            </span>
          </p>
        ) : <></>}
        <p className="text-sm text-on-surface-variant">
          {`${election.numWinners} ${election.numWinners === 1 ? "seat" : "seats"} to fill. `}
          Pick candidates in order of preference. You don&apos;t have to rank everyone.
        </p>
      </div>
      <div className="flex justify-center">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full md:w-fit">

          <CandidateNamesCard candidates={election.candidates} items={items} onToggle={onAddCandidateToRankingList} />

          <BallotCard
            sensors={sensors}
            handleDragEnd={handleDragEnd}
            items={items}
            removeSelecteditem={removeSelecteditem}
            moveItem={moveItem}
            canVote={canVote}
            showSignIn={!canVote && status === 'unauthenticated'}
            onReview={() => setReviewing(true)}
            submitLabel={changing ? "Update Vote" : "Cast Vote"}
            electionId={election.id}
            isVoting={sendVoteMutation.isPending}
          />
        </div>

      </div>
      {sendVoteMutation.error ? (
        <p role="alert" className="flex justify-center text-error text-sm">
          {sendVoteMutation.error instanceof ApiError && sendVoteMutation.error.code
            ? sendVoteMutation.error.message
            : "There was a problem submitting your ballot. Try again."}
        </p>
      ) : <></>}
      <BallotReviewDialog
        open={reviewing}
        ranked={items}
        unranked={election.candidates.filter(c => !items.some(it => it.id === c.id))}
        submitLabel={changing ? "Update vote" : "Submit ballot"}
        onCancel={() => setReviewing(false)}
        onConfirm={castVote}
      />
    </div>
  )
}

/**
 * A Material 3 dialog that shows the ballot as it will be counted before it is sent: the ranking in
 * order and the candidates left unranked.
 */
function BallotReviewDialog({ open, ranked, unranked, submitLabel, onCancel, onConfirm }: {
  open: boolean,
  ranked: ElectionCandidate[],
  unranked: ElectionCandidate[],
  submitLabel: string,
  onCancel: () => void,
  onConfirm: () => void,
}) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-labelledby="review-title"
      onCancel={(e) => { e.preventDefault(); onCancel() }}
      onClick={(e) => { if (e.target === e.currentTarget) onCancel() }}
      className="m-auto w-[calc(100%-48px)] max-w-[400px] rounded-[28px] bg-surface-container-high text-on-surface p-0 backdrop:bg-black/40"
    >
      <div className="p-6 space-y-4">
        <h2 id="review-title" className="text-2xl">Review your ballot</h2>
        <p className="text-sm text-on-surface-variant">
          Your votes go to your first choice, then move down your list if that candidate is elected or eliminated.
        </p>
        <ol aria-label="Ballot to submit" className="space-y-2 max-h-[40vh] overflow-y-auto">
          {ranked.map((c, index) => (
            <li key={c.id} className="flex items-center gap-3">
              <span className="inline-flex items-center justify-center size-6 shrink-0 rounded-full bg-primary text-on-primary text-xs font-bold" aria-hidden="true">{index + 1}</span>
              <span className="break-words min-w-0"><span className="sr-only">{ordinal(index + 1)} choice: </span>{c.name}</span>
            </li>
          ))}
        </ol>
        {unranked.length > 0 ? (
          <p className="text-sm text-on-surface-variant">
            Not ranked: {unranked.map(c => c.name).join(", ")}. Your ballot won&apos;t count toward them.
          </p>
        ) : <></>}
        <div className="flex justify-end gap-2 pt-2">
          <TextButton onClick={onCancel}>Keep editing</TextButton>
          <TonalButton onClick={onConfirm}>{submitLabel}</TonalButton>
        </div>
      </div>
    </dialog>
  )
}

function VoteMessage({ title, detail, electionId, onChangeVote }: {
  title: string,
  detail: string,
  electionId: ElectionId,
  onChangeVote?: () => void,
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 text-center">
      <h3 className="text-lg font-bold">{title}</h3>
      <p className="text-sm max-w-md">{detail}</p>
      <div className="flex flex-wrap justify-center gap-2">
        {onChangeVote ? <TextButton className="ring-1" onClick={onChangeVote}>Change my vote</TextButton> : <></>}
        <Link passHref href={`/view-results?electionId=${electionId}`}>
          <TonalButton>View election results</TonalButton>
        </Link>
      </div>
    </div>
  )
}

function BallotCard({
  sensors,
  handleDragEnd,
  items,
  removeSelecteditem,
  moveItem,
  canVote,
  showSignIn,
  onReview,
  submitLabel,
  electionId,
  isVoting,
}: {
  sensors: SensorDescriptor<SensorOptions>[],
  handleDragEnd: (event: DragEndEvent) => void,
  items: ElectionCandidate[],
  removeSelecteditem: (id: string) => void,
  moveItem: (index: number, offset: number) => void,
  canVote: boolean,
  showSignIn: boolean,
  onReview: () => void,
  submitLabel: string,
  electionId: ElectionId,
  isVoting: boolean,
}) {
  return <div className="flex flex-col items-center w-full md:w-[320px] h-fit">
    <Card className="space-y-2 h-full w-full">
      <h4>Your Ballot</h4>

      <div className="p-4 border rounded-lg w-full">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd} modifiers={[restrictToVerticalAxis]}>
          <SortableContext items={items} strategy={verticalListSortingStrategy}>
            {(items.length == 0) ? <span className="font-medium text-sm">Choose your first choice from Available Candidates, then your second, and so on. Drag or use the arrows to reorder.</span> : <></>}
            <ol className="space-y-2" aria-label="Your ranking">
              {items.map((c, index) => (
                <SortableItem
                  key={c.id}
                  candidate={c}
                  rank={index + 1}
                  isFirst={index === 0}
                  isLast={index === items.length - 1}
                  onRemove={() => removeSelecteditem(c.id)}
                  onMoveUp={() => moveItem(index, -1)}
                  onMoveDown={() => moveItem(index, 1)}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      </div>

      <div className={`${showSignIn ? "" : "hidden"} flex flex-col justify-center items-center`}>
        <p className="font-medium text-sm my-2">You must be signed in to cast a ballot.</p>

        <div className="w-full">
          <Link passHref href={`/sign-up?electionId=${electionId}`}>
            <TonalButton className="w-full">Create an Account</TonalButton>
          </Link>
        </div>

        <p>or</p>

        <div className="w-full">
          <Link passHref href={`/sign-in?electionId=${electionId}`}>
            <TextButton className="w-full ring-1">Sign In</TextButton>
          </Link>
        </div>

      </div>

      <TonalButton className={`w-full ${canVote ? "" : "hidden"}`} onClick={onReview} disabled={(items.length == 0) || isVoting}>
        {isVoting ? <CircularProgress size={24} /> : submitLabel}
      </TonalButton>
    </Card>
  </div>;
}

function CandidateNamesCard({ candidates, items, onToggle }: {
  candidates: ElectionCandidate[],
  items: ElectionCandidate[],
  onToggle: (item: ElectionCandidate) => void,
}) {
  return <div className="w-full md:w-[256px]">
    <Card className="flex-col space-y-2 w-full">
      <h4>Available Candidates</h4>
      <ul className="space-y-1 p-2 border rounded-lg w-full">
        {candidates.map(item => {
          const rank = items.findIndex(c => c.id === item.id) + 1
          const selected = rank > 0
          return (
            <li key={item.id}>
              <button
                type="button"
                aria-pressed={selected}
                onClick={() => onToggle(item)}
                className={`w-full flex items-center gap-2 text-left px-2 py-2 rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${selected ? "bg-tertiary-container text-on-tertiary-container" : "hover:bg-surface-container"}`}
              >
                <span className="flex-1 break-words min-w-0">{item.name}</span>
                {selected ? (
                  <span className="text-xs font-bold flex items-center gap-1"><Check size={14} aria-hidden="true" />#{rank}</span>
                ) : <></>}
              </button>
            </li>
          )
        })}
      </ul>
    </Card>
  </div>;
}

function SortableItem({ candidate, rank, isFirst, isLast, onRemove, onMoveUp, onMoveDown }: {
  candidate: ElectionCandidate,
  rank: number,
  isFirst: boolean,
  isLast: boolean,
  onRemove: () => void,
  onMoveUp: () => void,
  onMoveDown: () => void,
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: candidate.id },);

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <li ref={setNodeRef} style={style} className="flex items-center gap-1 p-1 bg-surface-container-high text-on-surface rounded-lg">
      <span
        {...attributes}
        {...listeners}
        aria-label={`${ordinal(rank)} choice: ${candidate.name}. Press space to drag.`}
        style={{ touchAction: "none" }}
        className="flex flex-1 items-center gap-2 p-1 cursor-grab min-w-0 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span className="inline-flex items-center justify-center size-6 shrink-0 rounded-full bg-primary text-on-primary text-xs font-bold" aria-hidden="true">{rank}</span>
        <span className="flex-1 break-words min-w-0">{candidate.name}</span>
      </span>
      <IconButton label={`Move ${candidate.name} up`} onClick={onMoveUp} disabled={isFirst}><ArrowUp size={16} /></IconButton>
      <IconButton label={`Move ${candidate.name} down`} onClick={onMoveDown} disabled={isLast}><ArrowDown size={16} /></IconButton>
      <IconButton label={`Remove ${candidate.name}`} onClick={onRemove}><X size={16} /></IconButton>
    </li>
  );
}

function IconButton({ label, onClick, disabled = false, children }: { label: string, onClick: () => void, disabled?: boolean, children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="p-2 rounded-full hover:bg-surface-container-highest disabled:opacity-30 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span aria-hidden="true">{children}</span>
    </button>
  );
}

function ordinal(n: number): string {
  const suffixes: Record<string, string> = { one: "st", two: "nd", few: "rd", other: "th" }
  return `${n}${suffixes[new Intl.PluralRules("en-US", { type: "ordinal" }).select(n)]}`
}
