"use client"
import { FilledButton, TextButton, TonalButton } from "@/components/Buttons"
import { Card } from "@/components/Card"
import { OutlinedField, OutlinedTextArea } from "@/components/OutlinedField"
import { ErrorMessage } from "@/components/ErrorMessage"
import { CreateElectionRequest } from "@/data/queries"
import { Election } from "@/data/model/models"
import { fromDateTimeLocal, suggestedClosingTime, toDateTimeLocal } from "@/data/closingTime"
import { Plus, X } from "lucide-react"
import { KeyboardEvent, ReactNode, useEffect, useId, useRef, useState } from "react"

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
const blankCandidate = (): CandidateDraft => ({ key: newKey(), name: "", description: "" })

/** An untouched row. It's left out of the election, so spare empty rows don't get in the way. */
const isBlank = (candidate: CandidateDraft) =>
  candidate.id === undefined && candidate.name.trim() === "" && candidate.description.trim() === ""

/** Starts with two empty candidate rows, so it's clear where names go and that there can be several. */
export function emptyElectionForm(): ElectionFormValues {
  return { name: "", candidates: [blankCandidate(), blankCandidate()], seats: "1", closesAutomatically: false, closesAt: "", isPrivate: false, showVoters: true }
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

  const candidates = values.candidates.filter((candidate) => !isBlank(candidate))
  const candidateErrors = candidateErrorsFor(candidates)
  const seatsError = seatsErrorFor(values.seats, candidates.length)
  const seatsAreValid = seatsError === null && Number(values.seats) <= candidates.length
  const closingTime = values.closesAutomatically ? fromDateTimeLocal(values.closesAt) : null
  const closingError = values.closesAutomatically && (closingTime == null || closingTime <= Date.now())
    ? "Pick a time in the future."
    : null

  const canSubmit = values.name.trim() !== "" && candidates.length > 0 && candidateErrors.size === 0 &&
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
              candidates={values.candidates}
              onChange={(next) => update({ candidates: next })}
              errors={candidateErrors}
              locked={detailsLocked}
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
              <InviteOnlyInput enabled={values.isPrivate} onToggle={(isPrivate) => update({ isPrivate })} />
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

/** What's wrong with each candidate's name, by row key. A repeated name is an error on the later row. */
function candidateErrorsFor(candidates: CandidateDraft[]): Map<string, string> {
  const errors = new Map<string, string>()
  const seen = new Set<string>()
  for (const candidate of candidates) {
    const name = candidate.name.trim()
    if (name === "") errors.set(candidate.key, "Enter a name or remove this candidate.")
    else if (seen.has(name)) errors.set(candidate.key, "Each candidate needs a different name.")
    seen.add(name)
  }
  return errors
}

/**
 * The candidates, one row each. A row looks the same empty or filled in; its optional description
 * stays behind a button until it's wanted.
 */
const CandidateList: React.FC<{
  candidates: CandidateDraft[],
  onChange: (value: CandidateDraft[]) => void,
  errors: Map<string, string>,
  locked: boolean,
}> = ({ candidates, onChange, errors, locked }) => {
  const list = useRef<HTMLUListElement>(null)
  /** The index of the row to move focus to once it has rendered. */
  const focusNext = useRef<number | null>(null)
  const headingId = useId()

  const focusName = (index: number) => list.current?.children[index]?.querySelector("input")?.focus()

  useEffect(() => {
    if (focusNext.current === null) return
    focusName(focusNext.current)
    focusNext.current = null
  }, [candidates])

  const add = () => {
    focusNext.current = candidates.length
    onChange([...candidates, blankCandidate()])
  }

  const remove = (index: number) => {
    focusNext.current = Math.min(index, candidates.length - 2)
    onChange(candidates.filter((_, i) => i !== index))
  }

  /** Enter goes to the next row, adding one after the last, so a list of names can be typed straight through. */
  const handleEnter = (e: KeyboardEvent, index: number) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return
    e.preventDefault()
    if (index < candidates.length - 1) focusName(index + 1)
    else if (candidates[index].name.trim() !== "") add()
  }

  return (
    <section aria-labelledby={headingId} className="space-y-4">
      <div className="space-y-1">
        <h2 id={headingId} className="font-medium">Candidates</h2>
        <p className="text-xs text-on-surface-variant">Voters rank these in order of preference.</p>
      </div>
      <ul ref={list} className="space-y-4" aria-labelledby={headingId}>
        {candidates.map((candidate, index) => (
          <CandidateRow
            key={candidate.key}
            candidate={candidate}
            number={index + 1}
            error={errors.get(candidate.key) ?? null}
            locked={locked}
            onChange={(patch) => onChange(candidates.map((c) => c.key === candidate.key ? { ...c, ...patch } : c))}
            onEnter={(e) => handleEnter(e, index)}
            // The last row stays, so there is always somewhere to type a name.
            onRemove={candidates.length > 1 ? () => remove(index) : null}
          />
        ))}
      </ul>
      {locked ? <></> : (
        <TonalButton className="min-h-11 gap-2 !pr-5" onClick={add}>
          <Plus size={20} aria-hidden="true" />Add candidate
        </TonalButton>
      )}
    </section>
  )
}

const CandidateRow: React.FC<{
  candidate: CandidateDraft,
  number: number,
  error: string | null,
  locked: boolean,
  onChange: (patch: Partial<CandidateDraft>) => void,
  onEnter: (e: KeyboardEvent) => void,
  onRemove: (() => void) | null,
}> = ({ candidate, number, error, locked, onChange, onEnter, onRemove }) => {
  const [describing, setDescribing] = useState(candidate.description !== "")
  // Only focus the description when the button opened it, not when editing starts with one.
  const [justOpened, setJustOpened] = useState(false)
  const label = candidate.name.trim() || `candidate ${number}`

  return (
    <li className="space-y-1">
      <div className="flex items-start gap-1">
        <OutlinedField
          type="text"
          className="flex-1"
          label={`Candidate ${number}`}
          value={candidate.name}
          onChange={(e) => onChange({ name: e.target.value })}
          onKeyDown={onEnter}
          error={error}
        />
        {/* Keeps its space when there's no button, so the fields don't change width. */}
        <div className={`size-11 shrink-0 mt-1.5 ${locked ? "hidden" : ""}`}>
          {onRemove ? (
            <button
              type="button"
              aria-label={`Remove ${label}`}
              title={`Remove ${label}`}
              onClick={onRemove}
              className="grid size-11 place-items-center rounded-full text-on-surface-variant hover:bg-on-surface/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <X size={20} aria-hidden="true" />
            </button>
          ) : <></>}
        </div>
      </div>
      {describing ? (
        <OutlinedTextArea
          className={`pt-2 pb-2 ${locked ? "" : "mr-12"}`}
          label="Description (optional)"
          aria-label={`Description (optional) for ${label}`}
          autoFocus={justOpened}
          maxLength={MAX_DESCRIPTION_LENGTH}
          value={candidate.description}
          // Descriptions are a single paragraph, so pasted line breaks become spaces.
          onChange={(e) => onChange({ description: e.target.value.replace(/\s*\n\s*/g, " ") })}
          onKeyDown={onEnter}
          supportingText="Shown on the ballot. Links work too."
        />
      ) : locked ? <></> : (
        <TextButton
          className="min-h-11 gap-2 !px-3"
          ariaLabel={`Add description for ${label}`}
          onClick={() => { setJustOpened(true); setDescribing(true) }}
        >
          <Plus size={18} aria-hidden="true" />Add description
        </TextButton>
      )}
    </li>
  )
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

/** Whether only invited people (guest links) can vote. Locked with the other details once someone votes. */
const InviteOnlyInput: React.FC<{
  enabled: boolean,
  onToggle: (enabled: boolean) => void,
}> = ({ enabled, onToggle }) => (
  <SwitchSetting
    label="Invite only"
    checked={enabled}
    onToggle={onToggle}
    hint={enabled
      ? "Only people you invite can vote, each with their own one-time link. There's no public voting link, and signed-in accounts (yours too) can't vote without an invite."
      : "Off: anyone with the voting link can sign in and vote. You can also invite people without accounts."}
  />
)

/** Whether the results name who voted, or only say how many. */
const ShowVotersInput: React.FC<{
  enabled: boolean,
  /** False once people have voted with names hidden: they can't be revealed after the fact. */
  canTurnOn: boolean,
  onToggle: (enabled: boolean) => void,
}> = ({ enabled, canTurnOn, onToggle }) => {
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
          ? "The results list the names of everyone who voted (never how they voted)."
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
