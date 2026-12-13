"use client"
import { TextButton, TonalButton } from "@/components/Buttons"
import { Card } from "@/components/Card"
import { TextInput } from "@/components/TextInput"
import { ErrorMessage } from "@/components/ErrorMessage"
import { CreateElectionRequest } from "@/data/queries"
import { Election } from "@/data/model/models"
import { fromDateTimeLocal, suggestedClosingTime, toDateTimeLocal } from "@/data/closingTime"
import { X } from "lucide-react"
import { KeyboardEvent, ReactNode, useId, useRef, useState } from "react"

/** Longest candidate description the API accepts. */
export const MAX_DESCRIPTION_LENGTH = 280

/** A candidate row in the form. `id` is set for candidates that already exist (when editing). */
export interface CandidateDraft {
  key: string
  id?: string
  name: string
  description: string
}

export interface ElectionFormValues {
  name: string
  candidates: CandidateDraft[]
  seats: string
  closesAutomatically: boolean
  /** A `datetime-local` value. */
  closesAt: string
  /** Invite-only: only people with a guest link can vote. */
  isPrivate: boolean
  /** Whether the results list who voted. */
  showVoters: boolean
}

let nextKey = 0
const newKey = () => `candidate-${nextKey++}`

export function emptyElectionForm(): ElectionFormValues {
  return { name: "", candidates: [], seats: "1", closesAutomatically: false, closesAt: "", isPrivate: false, showVoters: true }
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
    })),
    seats: String(election.numWinners),
    closesAutomatically: closesAt != null,
    closesAt: closesAt != null ? toDateTimeLocal(closesAt) : "",
    isPrivate: election.isPrivate ?? false,
    showVoters: election.showVoters ?? true,
  }
}

/**
 * The create and edit election form: name, candidates with optional descriptions, seats, invite
 * only, and an optional closing time. With `detailsLocked` (people have voted) only the closing time can change.
 */
export function ElectionForm({ initial, detailsLocked = false, notice, submitLabel, isPending, error, onSubmit }: {
  initial: ElectionFormValues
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
  const candidatesError = candidatesErrorFor(candidates)
  const seatsError = seatsErrorFor(values.seats, candidates.length)
  const seatsAreValid = seatsError === null && Number(values.seats) <= candidates.length
  const closingTime = values.closesAutomatically ? fromDateTimeLocal(values.closesAt) : null
  const closingError = values.closesAutomatically && (closingTime == null || closingTime <= Date.now())
    ? "Pick a time in the future."
    : null

  const canSubmit = values.name.trim() !== "" && candidates.length > 0 && candidatesError === null &&
    seatsAreValid && closingError === null && !isPending

  const submit = () => {
    if (!canSubmit) return
    onSubmit({
      name: values.name.trim(),
      candidates: candidates.map((candidate) => ({
        ...(candidate.id ? { id: candidate.id } : {}),
        name: candidate.name.trim(),
        description: candidate.description.trim() || null,
      })),
      numWinners: Number(values.seats),
      closesAt: closingTime,
      isPrivate: values.isPrivate,
      showVoters: values.showVoters,
    })
  }

  // Once people have voted, names can still be hidden but not shown: they may have voted expecting privacy.
  const showVotersInput = (
    <ShowVotersInput
      enabled={values.showVoters}
      canTurnOn={!detailsLocked || initial.showVoters}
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

  return (
    <div className="flex flex-col w-full items-center justify-items-center">
      {/* Fixed width so the card doesn't resize as hint/error text changes. */}
      <Card className="w-full md:w-[512px]">
        <form action={submit} className="space-y-4">
          {notice}

          {/* When only the closing time can change, put it first instead of below everything locked. */}
          {detailsLocked ? closingTimeInput : <></>}

          <fieldset disabled={detailsLocked} className="space-y-4 disabled:opacity-60">
            <TextInput
              type="text"
              label="Election Details"
              placeholder="Election Name"
              value={values.name}
              onChange={(name) => update({ name })}
            />

            <CandidateList
              candidates={candidates}
              onChange={(next) => update({ candidates: next })}
              error={candidatesError}
            />

            <SeatsInput value={values.seats} onChange={(seats) => update({ seats })} error={seatsError} />

            <InviteOnlyInput enabled={values.isPrivate} onToggle={(isPrivate) => update({ isPrivate })} />
          </fieldset>

          {showVotersInput}

          {detailsLocked ? <></> : closingTimeInput}

          <TonalButton type="submit" className="w-full" disabled={!canSubmit}>
            {submitLabel}
          </TonalButton>

          {error ? <ErrorMessage>{error}</ErrorMessage> : <></>}
        </form>
      </Card>
    </div>
  )
}

function candidatesErrorFor(candidates: CandidateDraft[]): string | null {
  const names = candidates.map((candidate) => candidate.name.trim())
  if (names.some((name) => name === "")) return "Every candidate needs a name."
  if (new Set(names).size !== names.length) return "Each candidate needs a different name."
  return null
}

const CandidateList: React.FC<{
  candidates: CandidateDraft[],
  onChange: (value: CandidateDraft[]) => void,
  error: string | null,
}> = ({ candidates, onChange, error }) => {
  const [name, setName] = useState("")
  const newNameInput = useRef<HTMLInputElement>(null)

  const handleAddItem = () => {
    const trimmed = name.trim()
    if (trimmed === "") return
    if (!candidates.some((candidate) => candidate.name.trim() === trimmed)) {
      onChange([...candidates, { key: newKey(), name: trimmed, description: "" }])
    }
    setName("") // Clear input after adding
  }

  const handleEnterKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault()
      handleAddItem()
    }
  }

  const change = (key: string, patch: Partial<CandidateDraft>) =>
    onChange(candidates.map((candidate) => candidate.key === key ? { ...candidate, ...patch } : candidate))

  return (
    <div className="flex flex-col w-full gap-1">
      <h6 className="text-sm font-medium text-on-surface-variant">Candidates</h6>
      <ul className="space-y-2" aria-label="Candidates">
        {candidates.map((candidate, index) => {
          const label = candidate.name.trim() || `candidate ${index + 1}`
          return (
            <li key={candidate.key} className="flex items-start gap-1 rounded-md bg-surface-container-low p-2">
              <div className="flex flex-col flex-1 gap-1 min-w-0">
                <input
                  type="text"
                  aria-label={`Candidate ${index + 1} name`}
                  value={candidate.name}
                  onChange={(e) => change(candidate.key, { name: e.target.value })}
                  className={inputClasses}
                />
                <input
                  type="text"
                  aria-label={`Description for ${label}`}
                  placeholder="Short description or link (optional)"
                  maxLength={MAX_DESCRIPTION_LENGTH}
                  value={candidate.description}
                  onChange={(e) => change(candidate.key, { description: e.target.value })}
                  className={`${inputClasses} text-xs`}
                />
              </div>
              <button
                type="button"
                aria-label={`Remove ${label}`}
                title={`Remove ${label}`}
                onClick={() => {
                  onChange(candidates.filter((c) => c.key !== candidate.key))
                  newNameInput.current?.focus()
                }}
                className="p-2 rounded-full text-on-surface-variant hover:bg-surface-container-highest focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
      {error ? <p role="alert" className="text-xs text-error">{error}</p> : <></>}

      <div className="flex items-center gap-x-1 flex-1 pt-1">
        <input
          ref={newNameInput}
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Candidate name"
          aria-label="New candidate name"
          className={`${inputClasses} flex-1`}
          onKeyDown={handleEnterKeyDown}
        />
        <TextButton className="ring-0.5" type="button" onClick={handleAddItem}>Add</TextButton>
      </div>
    </div>
  )
}

const inputClasses = "px-4 py-2 rounded border border-outline bg-surface text-on-surface focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition duration-200 text-sm"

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

const SeatsInput: React.FC<{
  value: string,
  onChange: (value: string) => void,
  error: string | null,
}> = ({ value, onChange, error }) => {
  const id = useId()
  const isValid = error === null
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-on-surface-variant">Seats to fill</label>
      {/* No max attribute: it would block the stepper arrows before enough
          candidates are added. The candidate limit is shown as an error instead. */}
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
        aria-describedby={`${id}-hint`}
        aria-invalid={!isValid}
        className={`px-4 py-2 rounded border bg-surface text-on-surface focus:outline-none focus:ring-2 focus:border-transparent text-sm w-24 ${isValid ? "border-outline focus:ring-primary" : "border-error focus:ring-error"}`}
      />
      <p id={`${id}-hint`} aria-live="polite" className={`text-xs ${isValid ? "text-on-surface-variant" : "text-error"}`}>
        {error ?? "How many candidates will be elected. This can't be changed once someone has voted."}
      </p>
    </div>
  )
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
    className={`relative inline-flex disabled:cursor-not-allowed h-8 w-[52px] shrink-0 items-center rounded-full border-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${checked ? "bg-primary border-primary" : "bg-surface-container-highest border-outline"}`}
  >
    <span
      aria-hidden="true"
      className={`inline-block rounded-full transition-all ${checked ? "size-6 translate-x-[22px] bg-on-primary" : "size-4 translate-x-[6px] bg-outline"}`}
    />
  </button>
)

/** Whether only invited people (guest links) can vote. Locked with the other details once someone votes. */
const InviteOnlyInput: React.FC<{
  enabled: boolean,
  onToggle: (enabled: boolean) => void,
}> = ({ enabled, onToggle }) => {
  const id = useId()
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-4">
        <label htmlFor={`${id}-switch`} className="text-sm font-medium text-on-surface-variant">
          Invite only
        </label>
        <Switch id={`${id}-switch`} describedBy={`${id}-hint`} checked={enabled} onToggle={onToggle} />
      </div>
      <p id={`${id}-hint`} className="text-xs text-on-surface-variant">
        {enabled
          ? "Only people you invite can vote, each with their own one-time link. There's no public voting link, and signed-in accounts (yours too) can't vote without an invite."
          : "Off: anyone with the voting link can sign in and vote. You can also invite people without accounts."}
      </p>
    </div>
  )
}

/** Whether the results name who voted, or only say how many. */
const ShowVotersInput: React.FC<{
  enabled: boolean,
  /** False once people have voted with names hidden: they can't be revealed after the fact. */
  canTurnOn: boolean,
  onToggle: (enabled: boolean) => void,
}> = ({ enabled, canTurnOn, onToggle }) => {
  const id = useId()
  const locked = !enabled && !canTurnOn
  return (
    <div className={`flex flex-col gap-2 ${locked ? "opacity-60" : ""}`}>
      <div className="flex items-center justify-between gap-4">
        <label htmlFor={`${id}-switch`} className="text-sm font-medium text-on-surface-variant">
          Show who voted
        </label>
        <Switch id={`${id}-switch`} describedBy={`${id}-hint`} checked={enabled} onToggle={onToggle} disabled={locked} />
      </div>
      <p id={`${id}-hint`} className="text-xs text-on-surface-variant">
        {locked
          ? "People have voted with their names hidden, so they stay hidden."
          : enabled
            ? "The results list the names of everyone who voted (never how they voted)."
            : "The results only say how many people voted. You still see which of your invites were used."}
      </p>
    </div>
  )
}

/** A Material 3 switch to turn the closing time on, and the date and time picker it reveals. */
const ClosingTimeInput: React.FC<{
  enabled: boolean,
  value: string,
  error: string | null,
  onToggle: (enabled: boolean) => void,
  onChange: (value: string) => void,
}> = ({ enabled, value, error, onToggle, onChange }) => {
  const id = useId()
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-4">
        <label id={`${id}-label`} htmlFor={`${id}-switch`} className="text-sm font-medium text-on-surface-variant">
          Close automatically
        </label>
        <Switch id={`${id}-switch`} checked={enabled} onToggle={onToggle} />
      </div>
      {enabled ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-time`} className="sr-only">Closing time</label>
          <input
            id={`${id}-time`}
            type="datetime-local"
            value={value}
            onChange={(e) => onChange(e.currentTarget.value)}
            aria-describedby={`${id}-hint`}
            aria-invalid={error !== null}
            className={`px-4 py-2 rounded border bg-surface text-on-surface focus:outline-none focus:ring-2 focus:border-transparent text-sm [color-scheme:light] dark:[color-scheme:dark] ${error === null ? "border-outline focus:ring-primary" : "border-error focus:ring-error"}`}
          />
          <p id={`${id}-hint`} aria-live="polite" className={`text-xs ${error === null ? "text-on-surface-variant" : "text-error"}`}>
            {error ?? "Voting stops at this time and the results are counted. You can still close it early."}
          </p>
        </div>
      ) : (
        <p className="text-xs text-on-surface-variant">Off: you close the election yourself when everyone has voted.</p>
      )}
    </div>
  )
}
