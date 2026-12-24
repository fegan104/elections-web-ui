"use client"
import { FilledButton } from "@/components/Buttons"
import { Card } from "@/components/Card"
import { CandidateDetails, CandidateDialog, CandidateDraft, CandidateList } from "@/components/CandidateList"
import { OutlinedField } from "@/components/OutlinedField"
import { Snackbar } from "@/components/Snackbar"
import { ErrorMessage } from "@/components/ErrorMessage"
import { CreateElectionRequest } from "@/data/queries"
import { Election } from "@/data/model/models"
import { fromDateTimeLocal, suggestedClosingTime, toDateTimeLocal } from "@/data/closingTime"
import { ReactNode, useEffect, useId, useRef, useState } from "react"

export interface ElectionFormValues {
  name: string
  candidates: CandidateDraft[]
  seats: string
  closesAutomatically: boolean
  /** A `datetime-local` value. */
  closesAt: string
  whoCanVote: WhoCanVote
  /** Whether the results list who voted. */
  showVoters: boolean
}

let nextKey = 0
const newKey = () => `candidate-${nextKey++}`

export function emptyElectionForm(): ElectionFormValues {
  return { name: "", candidates: [], seats: "1", closesAutomatically: false, closesAt: "", whoCanVote: "signed-in", showVoters: true }
}

/** The form's starting values for editing an existing election. */
export function electionFormFrom(election: Election): ElectionFormValues {
  const closesAt = election.closesAt ?? null
  return {
    name: election.name,
    candidates: election.candidates.map((candidate) => ({
      key: newKey(),
      id: candidate.id,
      name: candidate.name,
      description: candidate.description ?? "",
      photoId: candidate.photoId ?? null,
    })),
    seats: String(election.numWinners),
    closesAutomatically: closesAt != null,
    closesAt: closesAt != null ? toDateTimeLocal(closesAt) : "",
    whoCanVote: election.isPrivate ? "invited" : election.allowsAnonymous ? "anyone" : "signed-in",
    showVoters: election.showVoters ?? true,
  }
}

/**
 * The create and edit election form: name, candidates with optional descriptions and photos, seats, who
 * can vote, and an optional closing time. With `detailsLocked` (people have voted) only the closing time can change.
 */
export function ElectionForm({ initial, title, detailsLocked = false, notice, submitLabel, isPending, error, onSubmit }: {
  initial: ElectionFormValues
  title: string
  detailsLocked?: boolean
  /** Shown at the top of the form, e.g. why some fields can't change. */
  notice?: ReactNode
  submitLabel: string
  isPending: boolean
  error: string | null
  onSubmit: (request: CreateElectionRequest) => void
}) {
  const [values, setValues] = useState(initial)
  const update = (patch: Partial<ElectionFormValues>) => setValues((current) => ({ ...current, ...patch }))

  const candidates = values.candidates
  /** The candidate dialog: "new" while adding, a candidate's key while editing it, null while closed. */
  const [dialog, setDialog] = useState<string | null>(null)
  const editing = candidates.find((candidate) => candidate.key === dialog) ?? null
  /** The last candidate removed, while it can still be put back. */
  const [removed, setRemoved] = useState<{ candidate: CandidateDraft, index: number } | null>(null)

  const seatsError = seatsErrorFor(values.seats, candidates.length)
  const seatsAreValid = seatsError === null && Number(values.seats) <= candidates.length
  const closingTime = values.closesAutomatically ? fromDateTimeLocal(values.closesAt) : null
  const closingError = values.closesAutomatically && (closingTime == null || closingTime <= Date.now())
    ? "Pick a time in the future."
    : null

  const canSubmit = values.name.trim() !== "" && candidates.length > 0 && seatsAreValid && closingError === null && !isPending

  const openDialog = (target: string) => {
    setRemoved(null)
    setDialog(target)
  }

  const saveCandidate = (details: CandidateDetails) => {
    if (editing) update({ candidates: candidates.map((c) => c.key === editing.key ? { ...c, ...details } : c) })
    else update({ candidates: [...candidates, { key: newKey(), ...details }] })
  }

  const candidateSection = useRef<HTMLElement>(null)
  /** Where the last removed row was, until focus has moved off it. */
  const focusAfterRemoving = useRef<number | null>(null)

  const removeCandidate = (key: string) => {
    const index = candidates.findIndex((candidate) => candidate.key === key)
    if (index === -1) return
    setDialog(null)
    setRemoved({ candidate: candidates[index], index })
    focusAfterRemoving.current = index
    update({ candidates: candidates.filter((candidate) => candidate.key !== key) })
  }

  const undoRemove = () => {
    if (!removed) return
    update({ candidates: [...candidates.slice(0, removed.index), removed.candidate, ...candidates.slice(removed.index)] })
    setRemoved(null)
  }

  // The removed row had focus, so move it to the row that took its place, or to Add candidate.
  useEffect(() => {
    if (focusAfterRemoving.current === null) return
    const rows = candidateSection.current?.querySelectorAll("li") ?? []
    const row = rows[Math.min(focusAfterRemoving.current, rows.length - 1)]
    const button = (row ?? candidateSection.current)?.querySelector("button")
    button?.focus()
    focusAfterRemoving.current = null
  }, [candidates])

  const submit = () => {
    if (!canSubmit) return
    onSubmit({
      name: values.name.trim(),
      candidates: candidates.map((candidate) => ({
        ...(candidate.id ? { id: candidate.id } : {}),
        name: candidate.name,
        description: candidate.description || null,
        ...(candidate.photoId ? { photoId: candidate.photoId } : {}),
      })),
      numWinners: Number(values.seats),
      closesAt: closingTime,
      isPrivate: values.whoCanVote === "invited",
      allowsAnonymous: values.whoCanVote === "anyone",
      showVoters: values.showVoters,
    })
  }

  // Once people have voted, names can still be hidden but not shown: they may have voted expecting privacy.
  const showVotersInput = (
    <ShowVotersInput
      enabled={values.showVoters}
      canTurnOn={!detailsLocked || initial.showVoters}
      hasAnonymousVoters={values.whoCanVote === "anyone"}
      onToggle={(showVoters) => update({ showVoters })}
    />
  )

  const closingTimeInput = (
    <ClosingTimeInput
      enabled={values.closesAutomatically}
      value={values.closesAt}
      error={closingError}
      onToggle={(closesAutomatically) => update({
        closesAutomatically,
        closesAt: closesAutomatically && !values.closesAt ? toDateTimeLocal(suggestedClosingTime()) : values.closesAt,
      })}
      onChange={(closesAt) => update({ closesAt })}
    />
  )

  const missing = missingText(values.name.trim() === "", candidates.length === 0)

  return (
    <div className="flex flex-col w-full items-center justify-items-center">
      {/* Fixed width so the card doesn't resize as hint/error text changes. */}
      <Card className="w-full md:w-[560px] md:p-6">
        <form action={submit} className="space-y-7">
          <h1 className="text-xl font-medium">{title}</h1>

          {notice}

          {/* When only these can change, put them first instead of below everything locked. */}
          {detailsLocked ? <div className="space-y-6">{closingTimeInput}{showVotersInput}</div> : <></>}

          <fieldset disabled={detailsLocked} className="min-w-0 space-y-7 disabled:opacity-60">
            <OutlinedField
              type="text"
              label="Election name"
              value={values.name}
              onChange={(e) => update({ name: e.target.value })}
            />

            <CandidateList
              ref={candidateSection}
              candidates={candidates}
              locked={detailsLocked}
              onAdd={() => openDialog("new")}
              onEdit={openDialog}
              onRemove={removeCandidate}
            />

            <section className="space-y-6 border-t border-outline-variant pt-6">
              <h2 className="font-medium">Voting</h2>
              <OutlinedField
                type="number"
                inputMode="numeric"
                // No max attribute: it would block the stepper arrows before enough candidates are
                // added. The candidate limit is shown as an error instead.
                min={1}
                step={1}
                label="Seats to fill"
                value={values.seats}
                onChange={(e) => update({ seats: e.target.value })}
                error={seatsError}
                supportingText="How many candidates will be elected. This can't be changed once someone has voted."
              />
              {detailsLocked ? <></> : closingTimeInput}
              <WhoCanVoteInput value={values.whoCanVote} onChange={(whoCanVote) => update({ whoCanVote })} />
              {detailsLocked ? <></> : showVotersInput}
            </section>
          </fieldset>

          <div className="space-y-2">
            <FilledButton type="submit" className="w-full min-h-12" disabled={!canSubmit}>
              {submitLabel}
            </FilledButton>
            {missing ? <p className="text-center text-xs text-on-surface-variant">{missing}</p> : <></>}
          </div>

          {error ? <ErrorMessage>{error}</ErrorMessage> : <></>}
        </form>
      </Card>

      {/* Outside the form above: the dialog has a form of its own. */}
      <CandidateDialog
        target={dialog === "new" ? "new" : editing}
        takenNames={candidates.filter((candidate) => candidate !== editing).map((candidate) => candidate.name)}
        onSave={saveCandidate}
        onRemove={() => { if (editing) removeCandidate(editing.key) }}
        onClose={() => setDialog(null)}
      />
      {removed ? (
        <Snackbar
          event={removed}
          message={`Removed "${removed.candidate.name}"`}
          onUndo={undoRemove}
          onDismiss={() => setRemoved(null)}
        />
      ) : <></>}
    </div>
  )
}

/** Says why the button is disabled while the form is still incomplete. Mistakes show on their own fields. */
function missingText(noName: boolean, noCandidates: boolean): string | null {
  if (noName && noCandidates) return "Add an election name and a candidate to continue."
  if (noName) return "Add an election name to continue."
  if (noCandidates) return "Add a candidate to continue."
  return null
}

/**
 * Returns the error to show under the seats field, or null when it's fine.
 * The candidate count is only checked once there are candidates, so filling in
 * seats before adding candidates doesn't show an error the user can't act on
 * yet (Save stays disabled until there are enough candidates either way).
 */
function seatsErrorFor(raw: string, candidateCount: number): string | null {
  const seats = Number(raw)
  if (raw.trim() === "" || !Number.isInteger(seats) || seats < 1) {
    return "Enter a whole number, 1 or more."
  }
  if (candidateCount > 0 && seats > candidateCount) {
    return candidateCount === 1
      ? `There is only 1 candidate. Add more candidates or fill 1 seat.`
      : `There are only ${candidateCount} candidates. Add more candidates or fill ${candidateCount} seats or fewer.`
  }
  return null
}

/** A Material 3 switch. Label it with a `<label htmlFor={id}>`. */
const Switch: React.FC<{
  id: string,
  describedBy?: string,
  checked: boolean,
  onToggle: (checked: boolean) => void,
  disabled?: boolean,
}> = ({ id, describedBy, checked, onToggle, disabled = false }) => (
  <button
    id={id}
    type="button"
    role="switch"
    aria-checked={checked}
    aria-describedby={describedBy}
    disabled={disabled}
    onClick={() => onToggle(!checked)}
    className={`relative inline-flex disabled:cursor-not-allowed h-8 w-[52px] shrink-0 items-center rounded-full border-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${checked ? "bg-primary border-primary" : "bg-surface-container-highest/40 border-on-surface-variant/60"}`}
  >
    <span
      aria-hidden="true"
      className={`inline-block rounded-full transition-all ${checked ? "size-6 translate-x-[22px] bg-on-primary" : "size-4 translate-x-[6px] bg-on-surface-variant/70"}`}
    />
  </button>
)

/** A setting with its explanation on the left and a switch on the right. */
const SwitchSetting: React.FC<{
  label: string,
  hint: string,
  checked: boolean,
  onToggle: (checked: boolean) => void,
  disabled?: boolean,
}> = ({ label, hint, checked, onToggle, disabled = false }) => {
  const id = useId()
  return (
    <div className={`flex items-center justify-between gap-4 ${disabled ? "opacity-60" : ""}`}>
      <div className="min-w-0 space-y-1">
        <label htmlFor={`${id}-switch`} className="block">{label}</label>
        <p id={`${id}-hint`} className="text-xs text-on-surface-variant">{hint}</p>
      </div>
      <Switch id={`${id}-switch`} describedBy={`${id}-hint`} checked={checked} onToggle={onToggle} disabled={disabled} />
    </div>
  )
}

/** Who can cast a ballot. The API stores it as two flags that are never both on. */
export type WhoCanVote = "signed-in" | "anyone" | "invited"

const WHO_CAN_VOTE: { value: WhoCanVote, label: string, hint: string }[] = [
  {
    value: "signed-in",
    label: "People who sign in",
    hint: "Anyone with the voting link, after signing in. One ballot per account. You can also invite people without accounts.",
  },
  {
    value: "anyone",
    label: "Anyone with the link",
    hint: "No sign-in needed. It's one ballot per browser, so someone could vote again from another device. Best when you trust the group or the stakes are low.",
  },
  {
    value: "invited",
    label: "Invite only",
    hint: "Only people you invite can vote, each with their own one-time link. There's no public voting link, and signed-in accounts (yours too) can't vote without an invite.",
  },
]

/** Material 3 radio buttons for who can vote. Locked with the other details once someone votes. */
const WhoCanVoteInput: React.FC<{
  value: WhoCanVote,
  onChange: (value: WhoCanVote) => void,
}> = ({ value, onChange }) => {
  const id = useId()
  return (
    <div role="radiogroup" aria-labelledby={`${id}-label`} className="space-y-3">
      <p id={`${id}-label`}>Who can vote</p>
      {WHO_CAN_VOTE.map((option) => (
        <div key={option.value} className="flex items-start gap-3">
          <input
            id={`${id}-${option.value}`}
            type="radio"
            name={id}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
            aria-describedby={`${id}-${option.value}-hint`}
            className="mt-0.5 size-5 shrink-0 accent-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-full"
          />
          <div className="min-w-0 flex-1 space-y-1">
            <label htmlFor={`${id}-${option.value}`} className="block">{option.label}</label>
            <p id={`${id}-${option.value}-hint`} className="text-xs text-on-surface-variant">{option.hint}</p>
          </div>
        </div>
      ))}
    </div>
  )
}

/** Whether the results name who voted, or only say how many. */
const ShowVotersInput: React.FC<{
  enabled: boolean,
  /** False once people have voted with names hidden: they can't be revealed after the fact. */
  canTurnOn: boolean,
  /** People can vote without signing in, so they have no name to list. */
  hasAnonymousVoters: boolean,
  onToggle: (enabled: boolean) => void,
}> = ({ enabled, canTurnOn, hasAnonymousVoters, onToggle }) => {
  const locked = !enabled && !canTurnOn
  return (
    <SwitchSetting
      label="Show who voted"
      checked={enabled}
      onToggle={onToggle}
      disabled={locked}
      hint={locked
        ? "People have voted with their names hidden, so they stay hidden."
        : enabled
          ? hasAnonymousVoters
            ? "The results list the names of voters who signed in or were invited, and count the rest as anonymous (never how they voted)."
            : "The results list the names of everyone who voted (never how they voted)."
          : "The results only say how many people voted. You still see which of your invites were used."}
    />
  )
}

/** A switch to turn the closing time on, and the date and time picker it reveals. */
const ClosingTimeInput: React.FC<{
  enabled: boolean,
  value: string,
  error: string | null,
  onToggle: (enabled: boolean) => void,
  onChange: (value: string) => void,
}> = ({ enabled, value, error, onToggle, onChange }) => (
  <div className="space-y-4">
    <SwitchSetting
      label="Close automatically"
      checked={enabled}
      onToggle={onToggle}
      hint={enabled
        ? "Voting stops at this time and the results are counted. You can still close it early."
        : "Off: you close the election yourself when everyone has voted."}
    />
    {enabled ? (
      <OutlinedField
        type="datetime-local"
        label="Closing time"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        error={error}
      />
    ) : <></>}
  </div>
)
