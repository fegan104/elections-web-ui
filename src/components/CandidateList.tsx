"use client"
import { TextButton, TonalButton } from "@/components/Buttons"
import { anyHasPhoto, CandidateAvatar } from "@/components/Avatar"
import { dialogClass, useDialog } from "@/components/Dialog"
import { OutlinedField, OutlinedTextArea } from "@/components/OutlinedField"
import { PhotoPicker } from "@/components/PhotoPicker"
import { PhotoId } from "@/data/model/models"
import { useUploadPhoto } from "@/data/queries"
import { Pencil, Plus, X } from "lucide-react"
import { FormEvent, KeyboardEvent, RefObject, useId, useRef, useState } from "react"

/** Longest candidate description the API accepts. */
export const MAX_DESCRIPTION_LENGTH = 280

/** A candidate in the election form. `id` is set for candidates that already exist (when editing). */
export interface CandidateDraft {
  key: string
  id?: string
  name: string
  description: string
  photoId: PhotoId | null
}

/** What the candidate dialog's fields hold. */
export type CandidateDetails = Pick<CandidateDraft, "name" | "description" | "photoId">

/** The candidates as short rows. Adding and editing happen in [CandidateDialog]. */
export const CandidateList: React.FC<{
  ref: RefObject<HTMLElement | null>,
  candidates: CandidateDraft[],
  locked: boolean,
  onAdd: () => void,
  onEdit: (key: string) => void,
  onRemove: (key: string) => void,
}> = ({ ref, candidates, locked, onAdd, onEdit, onRemove }) => {
  const headingId = useId()
  const showPhotos = anyHasPhoto(candidates)
  return (
    <section ref={ref} aria-labelledby={headingId} className="space-y-4">
      <div className="space-y-1">
        <h2 id={headingId} className="font-medium">Candidates</h2>
        <p className="text-xs text-on-surface-variant">Voters rank these in order of preference.</p>
      </div>
      {candidates.length === 0 ? (
        <p className="rounded-xl border border-dashed border-on-surface-variant/60 p-4 text-center text-sm text-on-surface-variant">
          No candidates yet.
        </p>
      ) : (
        <ul aria-labelledby={headingId} className="divide-y divide-outline-variant border-b border-outline-variant">
          {candidates.map((candidate) => (
            <CandidateRow
              key={candidate.key}
              candidate={candidate}
              locked={locked}
              showPhoto={showPhotos}
              onEdit={() => onEdit(candidate.key)}
              onRemove={() => onRemove(candidate.key)}
            />
          ))}
        </ul>
      )}
      {locked ? <></> : (
        <TonalButton className="min-h-11 gap-2 !pr-5" onClick={onAdd}>
          <Plus size={20} aria-hidden="true" />Add candidate
        </TonalButton>
      )}
    </section>
  )
}

/** A candidate's name and, if there is one, the start of their description. Tapping it opens the dialog. */
const CandidateRow: React.FC<{
  candidate: CandidateDraft,
  locked: boolean,
  showPhoto: boolean,
  onEdit: () => void,
  onRemove: () => void,
}> = ({ candidate, locked, showPhoto, onEdit, onRemove }) => {
  const descriptionId = useId()
  const avatar = showPhoto ? <CandidateAvatar name={candidate.name} photoId={candidate.photoId} /> : <></>
  const text = (
    <span className="min-w-0 flex-1">
      <span data-testid="candidate-name" className="block break-words">{candidate.name}</span>
      {candidate.description ? (
        <span id={descriptionId} className="block truncate text-sm text-on-surface-variant">{candidate.description}</span>
      ) : <></>}
    </span>
  )
  if (locked) return <li className="flex min-h-14 items-center gap-3 py-2">{avatar}{text}</li>
  return (
    <li className="flex items-center">
      <button
        type="button"
        aria-label={`Edit ${candidate.name}`}
        aria-describedby={candidate.description ? descriptionId : undefined}
        onClick={onEdit}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded py-2 text-left hover:bg-on-surface/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {avatar}
        {text}
        <span className="grid size-11 shrink-0 place-items-center text-on-surface-variant">
          <Pencil size={18} aria-hidden="true" />
        </span>
      </button>
      <button
        type="button"
        aria-label={`Remove ${candidate.name}`}
        title={`Remove ${candidate.name}`}
        onClick={onRemove}
        className="grid size-11 shrink-0 place-items-center rounded-full text-on-surface-variant hover:bg-on-surface/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <X size={20} aria-hidden="true" />
      </button>
    </li>
  )
}

/**
 * The dialog that adds a candidate, or edits the one passed as `target`. Render it outside the
 * election's own `<form>`, because it is a form itself.
 */
export function CandidateDialog({ target, takenNames, onSave, onRemove, onClose }: {
  /** "new" to add candidates, a candidate to edit, or null while closed. */
  target: "new" | CandidateDraft | null
  /** The other candidates' names, which can't be used again. */
  takenNames: string[]
  onSave: (details: CandidateDetails) => void
  onRemove: () => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useDialog(ref, target !== null)
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      className={`${dialogClass} [--field-surface:rgb(var(--color-surface-container-high))]`}
    >
      {target !== null ? (
        <CandidateDialogForm
          key={target === "new" ? "new" : target.key}
          titleId={titleId}
          candidate={target === "new" ? null : target}
          takenNames={takenNames}
          onSave={onSave}
          onRemove={onRemove}
          onClose={onClose}
        />
      ) : <></>}
    </dialog>
  )
}

function CandidateDialogForm({ titleId, candidate, takenNames, onSave, onRemove, onClose }: {
  titleId: string
  /** The candidate to edit, or null to add one. */
  candidate: CandidateDraft | null
  takenNames: string[]
  onSave: (details: CandidateDetails) => void
  onRemove: () => void
  onClose: () => void
}) {
  const [name, setName] = useState(candidate?.name ?? "")
  const [description, setDescription] = useState(candidate?.description ?? "")
  const [photoId, setPhotoId] = useState(candidate?.photoId ?? null)
  const [savingPhoto, setSavingPhoto] = useState(false)
  const uploadPhoto = useUploadPhoto()
  const [error, setError] = useState<string | null>(null)
  /** The last candidate saved with "Add another". */
  const [added, setAdded] = useState<string | null>(null)
  const nameInput = useRef<HTMLInputElement>(null)

  /** Saves what's in the fields, or shows what's wrong. Returns whether it saved. */
  const save = () => {
    // Enter submits even while the buttons are disabled.
    if (savingPhoto) return false
    const trimmed = name.trim()
    const problem = trimmed === "" ? "Enter a name."
      : takenNames.includes(trimmed) ? "Each candidate needs a different name."
        : null
    setError(problem)
    if (problem !== null) {
      nameInput.current?.focus()
      return false
    }
    onSave({ name: trimmed, description: description.trim(), photoId })
    return true
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (save()) onClose()
  }

  const addAnother = () => {
    if (!save()) return
    setAdded(name.trim())
    setName("")
    setDescription("")
    setPhotoId(null)
    nameInput.current?.focus()
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5 p-6">
      <h2 id={titleId} className="text-2xl">{candidate ? "Edit candidate" : "Add candidate"}</h2>
      <OutlinedField
        ref={nameInput}
        type="text"
        label="Name"
        value={name}
        onChange={(e) => { setName(e.target.value); setError(null) }}
        error={error}
      />
      <OutlinedTextArea
        label="Description (optional)"
        maxLength={MAX_DESCRIPTION_LENGTH}
        value={description}
        // Descriptions are a single paragraph, so pasted line breaks become spaces and Enter submits.
        onChange={(e) => setDescription(e.target.value.replace(/\s*\n\s*/g, " "))}
        onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return
          e.preventDefault()
          e.currentTarget.form?.requestSubmit()
        }}
        supportingText="Shown on the ballot. Links work too."
      />
      <PhotoPicker
        // A new picker for each candidate, so one's upload error doesn't carry over to the next.
        key={added}
        avatar={<CandidateAvatar name={name} photoId={photoId} className="size-16 text-2xl" />}
        hasPhoto={photoId !== null}
        hint="Optional. Cropped to a circle."
        onPick={async (photo) => setPhotoId(await uploadPhoto.mutateAsync(photo))}
        onRemove={() => setPhotoId(null)}
        onBusyChange={setSavingPhoto}
      />
      <p role="status" className="text-sm text-on-surface-variant empty:hidden">{added ? `${added} added.` : ""}</p>
      <div className="-mx-2 flex flex-wrap items-center justify-end gap-x-1">
        {candidate ? (
          <TextButton className="mr-auto min-h-11 !px-3 !text-error hover:!bg-error/10" onClick={onRemove}>Remove</TextButton>
        ) : <></>}
        {/* Once some are added, there's nothing left to cancel. */}
        <TextButton className="min-h-11 !px-3" onClick={onClose}>{added ? "Close" : "Cancel"}</TextButton>
        {candidate ? <></> : <TextButton className="min-h-11 !px-3" disabled={savingPhoto} onClick={addAnother}>Add another</TextButton>}
        <TextButton type="submit" className="min-h-11 !px-3" disabled={savingPhoto}>{candidate ? "Save" : "Add"}</TextButton>
      </div>
    </form>
  )
}
