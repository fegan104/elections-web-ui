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
import { anyHasPhoto, CandidateAvatar } from "@/components/Avatar";
import { CandidateDescription } from "@/components/CandidateDescription";
import { AnonymousVotingError, ApiError, useAnonymousVoter, useCurrentUser, useElection, useGuestCode, useGuestVoterStatus, useSendVote } from "@/data/queries";
import { TextButton, TonalButton } from "@/components/Buttons";
import { Card } from "@/components/Card";
import useFirebaseUser from "@/data/useFirebaseUser";
import { analyticsEvents } from "@/data/firebaseClient";
import Link from "next/link";
import { ArrowDown, ArrowUp, Check, UserRound, X } from "lucide-react";
import { ResultsNotificationToggle } from "@/components/ResultsNotificationToggle";
import { RefreshIndicator } from "@/components/RefreshIndicator";

export default function Vote() {
  return (
    <Suspense>
      <VoteScreen />
    </Suspense>
  )
}

function VoteScreen() {
  const electionQuery = useElection()
  const { data: election, isPending, error } = electionQuery
  const sendVoteMutation = useSendVote()
  const { status } = useFirebaseUser()
  const { data: currentUser } = useCurrentUser()
  const { data: anonymousVoter } = useAnonymousVoter()
  const guestCode = useGuestCode()
  const guestQuery = useGuestVoterStatus(election?.id)
  const [picked, setItems] = useState<ElectionCandidate[]>([]);
  // The ballot can be started on a saved copy of the election, so follow any edits the refresh brings.
  const items = picked.flatMap(p => election?.candidates.find(c => c.id === p.id) ?? [])
  const [submitted, setSubmitted] = useState(false)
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
      { electionId: election.id, rankings: items, guestCode, allowsAnonymous: election.allowsAnonymous },
      {
        onSuccess: () => {
          setSubmitted(true)
          analyticsEvents.trackVote()
        },
      }
    )
  }

  const errorCode = sendVoteMutation.error instanceof ApiError ? sendVoteMutation.error.code : null
  const guestErrorCode = guestQuery.error instanceof ApiError ? guestQuery.error.code : null
  const guestLabel = guestQuery.data?.label ?? null

  if (submitted && election) {
    return (
      <VoteMessage
        title="Your ballot was submitted ✅"
        detail="Thanks for voting. Results will be shown once the organizer closes the election."
        electionId={election.id}
        offerNotification
      />
    )
  }

  if (isPending) {
    return (<CircularProgress />)
  }

  if (error && !election) {
    return (
      <div>
        <h3 className="flex justify-center">We can&apos;t find that election 🤔</h3>
      </div>
    )
  }

  if (!election) return null

  if (guestCode && guestErrorCode === "guest_voter_not_found") {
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

  // Invite-only elections take ballots only through guest links, so there's no ballot to show
  // without one, even to signed-in visitors and the organizer.
  if ((election.isPrivate && !guestCode) || errorCode === "invite_only") {
    return (
      <VoteMessage
        title="This election is invite only"
        detail="Only invited people can vote, each with their own link. Open the link from your invite, or ask the organizer for one."
        electionId={election.id}
      />
    )
  }

  if (guestQuery.isLoading) {
    return (<CircularProgress />)
  }

  const hasVoted = errorCode === "already_voted" || (guestCode
    ? guestQuery.data?.hasVoted === true
    : [currentUser, anonymousVoter].some(voter => voter != null && election.voters.includes(voter.id)))
  if (hasVoted) {
    return (
      <VoteMessage
        title="You've already voted in this election"
        detail="Each person can vote once. Results will be shown once the organizer closes the election."
        electionId={election.id}
        offerNotification
      />
    )
  }

  const showPhotos = anyHasPhoto(election.candidates)
  // The API also says when public voting was turned off after this page loaded.
  const takesAnonymous = (election.allowsAnonymous ?? false) && errorCode !== "sign_in_required"
  const canVote = guestCode != null || status === 'authenticated' || takesAnonymous

  return (
    <div className="space-y-4">
      <RefreshIndicator query={electionQuery} />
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
            showPhotos={showPhotos}
            removeSelecteditem={removeSelecteditem}
            moveItem={moveItem}
            canVote={canVote}
            showSignIn={!canVote && status === 'unauthenticated'}
            withoutAccount={takesAnonymous && guestCode == null && status === 'unauthenticated'}
            onReview={() => setReviewing(true)}
            electionId={election.id}
            isVoting={sendVoteMutation.isPending}
          />
        </div>

      </div>
      {sendVoteMutation.error ? (
        <p role="alert" className="flex justify-center text-error text-sm">
          {sendVoteMutation.error instanceof AnonymousVotingError || errorCode
            ? sendVoteMutation.error.message
            : "There was a problem submitting your ballot. Try again."}
        </p>
      ) : <></>}
      <BallotReviewDialog
        open={reviewing}
        ranked={items}
        showPhotos={showPhotos}
        unranked={election.candidates.filter(c => !items.some(it => it.id === c.id))}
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
function BallotReviewDialog({ open, ranked, unranked, showPhotos, onCancel, onConfirm }: {
  open: boolean,
  ranked: ElectionCandidate[],
  unranked: ElectionCandidate[],
  showPhotos: boolean,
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
          You can&apos;t change your ballot after you submit it. Your vote goes to your first choice, then move down your list if that candidate is elected or eliminated.
        </p>
        <ol aria-label="Ballot to submit" className="space-y-2 max-h-[40vh] overflow-y-auto">
          {ranked.map((c, index) => (
            <li key={c.id} className="flex items-center gap-3">
              <span className="inline-flex items-center justify-center size-6 shrink-0 rounded-full bg-primary text-on-primary text-xs font-bold" aria-hidden="true">{index + 1}</span>
              {showPhotos ? <CandidateAvatar name={c.name} photoId={c.photoId} className="size-8 text-sm" /> : <></>}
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
          <TonalButton onClick={onConfirm}>Submit ballot</TonalButton>
        </div>
      </div>
    </dialog>
  )
}

function VoteMessage({ title, detail, electionId, offerNotification = false }: {
  title: string,
  detail: string,
  electionId: ElectionId,
  /** Offer a "results are in" notification (only while the election is open). */
  offerNotification?: boolean,
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 text-center">
      <h3 className="text-lg font-bold">{title}</h3>
      <p className="text-sm max-w-md">{detail}</p>
      {offerNotification ? (
        <div className="w-full max-w-md text-left">
          <ResultsNotificationToggle electionId={electionId} />
        </div>
      ) : <></>}
      <Link passHref href={`/view-results?electionId=${electionId}`}>
        <TonalButton>View election results</TonalButton>
      </Link>
    </div>
  )
}

function BallotCard({
  sensors,
  handleDragEnd,
  items,
  showPhotos,
  removeSelecteditem,
  moveItem,
  canVote,
  showSignIn,
  withoutAccount,
  onReview,
  electionId,
  isVoting,
}: {
  sensors: SensorDescriptor<SensorOptions>[],
  handleDragEnd: (event: DragEndEvent) => void,
  items: ElectionCandidate[],
  showPhotos: boolean,
  removeSelecteditem: (id: string) => void,
  moveItem: (index: number, offset: number) => void,
  canVote: boolean,
  showSignIn: boolean,
  /** They're about to vote without an account, so say that's fine and offer signing in. */
  withoutAccount: boolean,
  onReview: () => void,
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
                  showPhoto={showPhotos}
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
        {isVoting ? <CircularProgress size={24} /> : "Cast Vote"}
      </TonalButton>
      {withoutAccount ? (
        <p className="text-center text-xs text-on-surface-variant">
          No account needed. You can also{" "}
          <Link href={`/sign-in?electionId=${electionId}`} className="underline text-primary">sign in to vote</Link>.
        </p>
      ) : <></>}
    </Card>
  </div>;
}

function CandidateNamesCard({ candidates, items, onToggle }: {
  candidates: ElectionCandidate[],
  items: ElectionCandidate[],
  onToggle: (item: ElectionCandidate) => void,
}) {
  const showPhotos = anyHasPhoto(candidates)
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
                {showPhotos ? <CandidateAvatar name={item.name} photoId={item.photoId} /> : <></>}
                <span className="flex-1 break-words min-w-0">{item.name}</span>
                {selected ? (
                  <span className="text-xs font-bold flex items-center gap-1"><Check size={14} aria-hidden="true" />#{rank}</span>
                ) : <></>}
              </button>
              {/* Outside the button: a description can hold a link, and links can't go inside buttons. */}
              <CandidateDescription text={item.description} className="px-2 pb-1 text-xs" />
            </li>
          )
        })}
      </ul>
    </Card>
  </div>;
}

function SortableItem({ candidate, showPhoto, rank, isFirst, isLast, onRemove, onMoveUp, onMoveDown }: {
  candidate: ElectionCandidate,
  showPhoto: boolean,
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
        {showPhoto ? (
          // The rank sits on the photo, so names keep the same room as without photos.
          <span className="relative shrink-0">
            <CandidateAvatar name={candidate.name} photoId={candidate.photoId} className="size-9" />
            <span className="absolute -bottom-1 -right-1 inline-flex items-center justify-center size-5 rounded-full bg-primary text-on-primary text-xs font-bold ring-2 ring-surface-container-high" aria-hidden="true">{rank}</span>
          </span>
        ) : (
          <span className="inline-flex items-center justify-center size-6 shrink-0 rounded-full bg-primary text-on-primary text-xs font-bold" aria-hidden="true">{rank}</span>
        )}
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
