"use client"
import { FormEvent, useEffect, useId, useRef, useState } from "react";
import { ClipboardPaste, Copy, Check, Mail, Plus, Trash2, X } from "lucide-react";
import { Card } from "@/components/Card";
import { TextButton, TonalButton } from "@/components/Buttons";
import CircularProgress from "@/components/CircularProgress";
import { ElectionId, GuestInvitee, GuestVoter } from "@/data/model/models";
import { useCreateGuestVoters, useDeleteGuestVoter, useGuestVoters, useSendGuestEmail } from "@/data/queries";

/** The voting link for one guest. */
export function guestVotingUrl(origin: string, guest: GuestVoter) {
  return `${origin}/vote?electionId=${guest.electionId}&code=${guest.code}`
}

const EMAIL_IN_TEXT = /[^\s<>(),;"]+@[^\s<>(),;"]+\.[^\s<>(),;"]+/g
const EMAIL = /^[^\s<>(),;"@]+@[^\s<>(),;"@]+\.[^\s<>(),;"@]+$/

/** A guest waiting to get a link: named, emailed, both, or neither ("Guest N"). */
export interface PendingGuest {
  name?: string
  email?: string
}

/**
 * Pulls people to email out of pasted text: a column from a spreadsheet, an email client's
 * `Ada Lovelace <ada@example.com>, grace@example.com` list, or one address per line. A line with a
 * single address keeps the rest of the line as the name. Returns how many lines had no address.
 */
export function parsePastedGuests(text: string): { guests: PendingGuest[], skipped: number } {
  const guests: PendingGuest[] = []
  let skipped = 0
  for (const raw of text.split(/\n|;/)) {
    const line = raw.trim()
    if (!line) continue
    const emails = line.match(EMAIL_IN_TEXT) ?? []
    if (emails.length === 0) {
      skipped++
    } else if (emails.length === 1) {
      const name = line.replace(emails[0], " ").replace(/[<>(),"\t]/g, " ").replace(/\s+/g, " ").trim()
      guests.push(name ? { name, email: emails[0] } : { email: emails[0] })
    } else {
      // Several addresses on one line ("a@x.com, b@y.com"): keep any "Name <address>" names.
      for (const part of line.split(",")) {
        const email = part.match(EMAIL_IN_TEXT)?.[0]
        if (!email) continue
        const name = part.replace(email, " ").replace(/[<>()"\t]/g, " ").replace(/\s+/g, " ").trim()
        guests.push(name ? { name, email } : { email })
      }
    }
  }
  return { guests, skipped }
}

/**
 * Lets an election's administrator make one-time voting links for people without an account, see
 * who has used theirs, copy them, and remove unused ones.
 */
export function GuestLinksCard({ electionId }: { electionId: ElectionId }) {
  const { data: guests, isPending, error } = useGuestVoters(electionId, true)
  const createMutation = useCreateGuestVoters()
  const deleteMutation = useDeleteGuestVoter()
  const emailMutation = useSendGuestEmail()
  /** How many emails from the last batch couldn't be sent. */
  const [unsent, setUnsent] = useState(0)
  const [pending, setPending] = useState<PendingGuest[]>([])
  const [origin, setOrigin] = useState("")
  const [copiedId, setCopiedId] = useState<string | null>(null)

  useEffect(() => setOrigin(window.location.origin), [])

  const emailCount = pending.filter(g => g.email).length

  const create = () => {
    const invitees: GuestInvitee[] = pending.filter(g => g.email).map(g => g.name ? { email: g.email!, name: g.name } : { email: g.email! })
    const labels = pending.filter(g => !g.email && g.name).map(g => g.name!)
    const count = pending.filter(g => !g.email && !g.name).length
    createMutation.mutate(
      { electionId, labels, invitees, count },
      {
        onSuccess: (created) => {
          setPending([])
          setUnsent(created.filter(g => g.email && !g.emailed).length)
        },
      },
    )
  }

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(key)
      setTimeout(() => setCopiedId(current => current === key ? null : current), 2000)
    } catch (err) {
      console.error("Copy failed", err)
    }
  }

  const voted = guests?.filter(g => g.hasVoted).length ?? 0

  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-bold">Guest links</h2>
      <p className="text-sm">
        Let people vote without an account. Each link is for one person and works once. Their name appears in the list of voters.
        Add an email address to send someone their link. Only you can see the addresses.
      </p>

      <div className="space-y-3 min-w-0">
        <AddGuestForm
          existingEmails={[...pending.map(g => g.email), ...(guests ?? []).map(g => g.email)].filter((e): e is string => !!e)}
          onAdd={(added) => setPending(current => [...current, ...added])}
        />

        {pending.length > 0 ? (
          <div className="space-y-3 rounded-lg border border-outline-variant p-3 min-w-0">
            <ul aria-label="Guests to add" className="flex flex-wrap gap-2 min-w-0">
              {pending.map((guest, index) => {
                const text = guest.name ?? guest.email ?? "Unnamed guest"
                return (
                  <li key={index} className="inline-flex items-center gap-1 rounded-lg border border-outline pl-3 pr-1 py-1 text-sm max-w-full min-w-0">
                    {guest.email ? <Mail size={14} aria-hidden="true" className="shrink-0 text-on-surface-variant" /> : <></>}
                    <span className="min-w-0 truncate" title={guest.name && guest.email ? `${guest.name} <${guest.email}>` : text}>
                      {text}
                      {guest.name && guest.email ? <span className="text-on-surface-variant"> · {guest.email}</span> : <></>}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${text}`}
                      onClick={() => setPending(current => current.filter((_, i) => i !== index))}
                      className="p-1 rounded-full hover:bg-surface-container-highest focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </li>
                )
              })}
            </ul>
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <TextButton onClick={() => setPending([])}>Clear</TextButton>
              <TonalButton className="whitespace-normal" onClick={create} disabled={createMutation.isPending}>
                {createMutation.isPending ? <CircularProgress size={20} /> : createLabel(pending.length, emailCount)}
              </TonalButton>
            </div>
          </div>
        ) : <></>}

        {createMutation.error ? <p role="alert" className="text-sm text-error">{createMutation.error.message}</p> : <></>}
        {unsent > 0 ? (
          <p role="alert" className="text-sm text-error">
            {unsent === 1 ? "1 email couldn't be sent." : `${unsent} emails couldn't be sent.`} Check the address, then use Send email to try again.
          </p>
        ) : <></>}
      </div>

      {isPending ? <CircularProgress size={24} /> : <></>}
      {error ? <p role="alert" className="text-sm text-error">Guest links couldn&apos;t be loaded. {error.message}</p> : <></>}

      {guests && guests.length > 0 ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-on-surface-variant">{voted} of {guests.length} guests have voted</p>
            <TextButton
              onClick={() => copy("all", guests.map(g => `${g.label}: ${guestVotingUrl(origin, g)}`).join("\n"))}
            >
              {copiedId === "all" ? "Copied!" : "Copy all links"}
            </TextButton>
          </div>
          <ul aria-label="Guest links" className="divide-y divide-outline-variant rounded-lg border border-outline-variant">
            {guests.map(guest => (
              <li key={guest.id} className="flex items-center gap-2 px-3 py-1">
                <span className="flex-1 min-w-0 break-words text-sm">
                  {guest.label}
                  {guest.email ? <span className="block text-xs text-on-surface-variant break-all">{guest.email}</span> : <></>}
                </span>
                <GuestStatus guest={guest} />
                {guest.email && !guest.hasVoted ? (
                  <IconButton
                    label={`${guest.emailed ? "Email again" : "Send email"} to ${guest.label}`}
                    onClick={() => emailMutation.mutate({ electionId, guestVoterId: guest.id })}
                    disabled={emailMutation.isPending}
                  >
                    <Mail size={18} />
                  </IconButton>
                ) : <></>}
                <IconButton
                  label={copiedId === guest.id ? `Copied link for ${guest.label}` : `Copy link for ${guest.label}`}
                  onClick={() => copy(guest.id, guestVotingUrl(origin, guest))}
                >
                  {copiedId === guest.id ? <Check size={18} /> : <Copy size={18} />}
                </IconButton>
                <IconButton
                  label={`Remove link for ${guest.label}`}
                  onClick={() => deleteMutation.mutate({ electionId, guestVoterId: guest.id })}
                  disabled={guest.hasVoted || deleteMutation.isPending}
                  title={guest.hasVoted ? "This link has been used to vote, so it can't be removed." : undefined}
                >
                  <Trash2 size={18} />
                </IconButton>
              </li>
            ))}
          </ul>
          {deleteMutation.error ? <p role="alert" className="text-sm text-error">{deleteMutation.error.message}</p> : <></>}
          {emailMutation.error ? <p role="alert" className="text-sm text-error">{emailMutation.error.message}</p> : <></>}
          {emailMutation.data && !emailMutation.data.emailed ? (
            <p role="alert" className="text-sm text-error">The email to {emailMutation.data.email} couldn&apos;t be sent. Try again later.</p>
          ) : <></>}
        </div>
      ) : <></>}
    </Card>
  )
}

function createLabel(links: number, emails: number) {
  const linkText = links === 1 ? "Create 1 link" : `Create ${links} links`
  if (emails === 0) return linkText
  return `${linkText} and send ${emails === 1 ? "1 email" : `${emails} emails`}`
}

const fieldClass = "w-full px-3 py-2 rounded border bg-surface text-on-surface text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"

/**
 * Name and email fields for adding one guest at a time, plus a dialog for pasting a whole list.
 * Both fields are optional: a guest without a name is listed as "Guest N", and one without an
 * email gets a link to share yourself.
 */
function AddGuestForm({ existingEmails, onAdd }: { existingEmails: string[], onAdd: (guests: PendingGuest[]) => void }) {
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [emailError, setEmailError] = useState<string | null>(null)
  const [pasting, setPasting] = useState(false)
  const nameId = useId()
  const emailId = useId()
  const errorId = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const taken = new Set(existingEmails.map(e => e.toLowerCase()))

  const add = (e: FormEvent) => {
    e.preventDefault()
    const trimmedName = name.trim()
    const trimmedEmail = email.trim()
    if (trimmedEmail && !EMAIL.test(trimmedEmail)) {
      setEmailError("Enter an email address like name@example.com")
      return
    }
    if (trimmedEmail && taken.has(trimmedEmail.toLowerCase())) {
      setEmailError("This address is already on the list")
      return
    }
    const guest: PendingGuest = {}
    if (trimmedName) guest.name = trimmedName
    if (trimmedEmail) guest.email = trimmedEmail
    onAdd([guest])
    setName("")
    setEmail("")
    setEmailError(null)
    nameRef.current?.focus()
  }

  return (
    <>
      <form onSubmit={add} noValidate aria-label="Add a guest" className="flex flex-col sm:flex-row sm:items-start gap-2">
        <div className="flex flex-col gap-1 flex-1 min-w-0">
          <label htmlFor={nameId} className="text-sm font-medium text-on-surface-variant">Name</label>
          <input
            id={nameId}
            ref={nameRef}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ada Lovelace"
            autoComplete="off"
            maxLength={60}
            className={`${fieldClass} border-outline`}
          />
        </div>
        <div className="flex flex-col gap-1 flex-1 min-w-0">
          <label htmlFor={emailId} className="text-sm font-medium text-on-surface-variant">Email (optional)</label>
          <input
            id={emailId}
            type="email"
            inputMode="email"
            value={email}
            onChange={(e) => { setEmail(e.target.value); setEmailError(null) }}
            placeholder="ada@example.com"
            autoComplete="off"
            aria-invalid={emailError != null}
            aria-describedby={emailError ? errorId : undefined}
            className={`${fieldClass} ${emailError ? "border-error" : "border-outline"}`}
          />
          {emailError ? <p id={errorId} className="text-xs text-error">{emailError}</p> : <></>}
        </div>
        <TonalButton type="submit" className="sm:mt-6 gap-1">
          <Plus size={18} aria-hidden="true" />Add guest
        </TonalButton>
      </form>
      <TextButton className="gap-1 -ml-2" onClick={() => setPasting(true)}>
        <ClipboardPaste size={18} aria-hidden="true" />Paste a list
      </TextButton>
      <PasteGuestsDialog
        open={pasting}
        existingEmails={taken}
        onClose={() => setPasting(false)}
        onAdd={(guests) => { onAdd(guests); setPasting(false) }}
      />
    </>
  )
}

/**
 * A Material 3 dialog for adding many guests at once: email addresses pasted from a spreadsheet
 * or email, and/or a number of links without names.
 */
function PasteGuestsDialog({ open, existingEmails, onClose, onAdd }: {
  open: boolean,
  existingEmails: Set<string>,
  onClose: () => void,
  onAdd: (guests: PendingGuest[]) => void,
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [text, setText] = useState("")
  const [count, setCount] = useState("")
  const textId = useId()
  const countId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  const parsed = parsePastedGuests(text)
  const seen = new Set(existingEmails)
  const fresh = parsed.guests.filter(g => {
    const key = g.email!.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const duplicates = parsed.guests.length - fresh.length
  const unnamed = Math.min(500, Math.max(0, Math.floor(Number(count) || 0)))
  const total = fresh.length + unnamed

  const add = () => {
    onAdd([...fresh, ...Array.from({ length: unnamed }, () => ({}))])
    setText("")
    setCount("")
  }

  const notes = [
    parsed.skipped > 0 ? `${parsed.skipped} ${parsed.skipped === 1 ? "line has" : "lines have"} no email address and will be skipped.` : "",
    duplicates > 0 ? `${duplicates} ${duplicates === 1 ? "address is" : "addresses are"} already on the list.` : "",
  ].filter(Boolean)

  return (
    <dialog
      ref={ref}
      aria-labelledby="paste-guests-title"
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      className="m-auto w-[calc(100%-48px)] max-w-[480px] rounded-[28px] bg-surface-container-high text-on-surface p-0 backdrop:bg-black/40"
    >
      <div className="p-6 space-y-4">
        <h2 id="paste-guests-title" className="text-2xl">Paste a list</h2>
        <div className="flex flex-col gap-1">
          <label htmlFor={textId} className="text-sm font-medium text-on-surface-variant">Email addresses</label>
          <textarea
            id={textId}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={6}
            placeholder={"Ada Lovelace <ada@example.com>, grace@example.com"}
            className={`${fieldClass} border-outline`}
          />
          <p className="text-xs text-on-surface-variant">
            Paste a column from a spreadsheet or a list from your email. Names next to an address are kept.
          </p>
        </div>
        {notes.length > 0 ? <p className="text-sm text-on-surface-variant">{notes.join(" ")}</p> : <></>}
        <div className="flex flex-col gap-1">
          <label htmlFor={countId} className="text-sm font-medium text-on-surface-variant">Links without a name or email</label>
          <input
            id={countId}
            type="number"
            min={0}
            max={500}
            inputMode="numeric"
            value={count}
            onChange={(e) => setCount(e.target.value)}
            placeholder="0"
            className={`${fieldClass} border-outline w-32`}
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <TextButton onClick={onClose}>Cancel</TextButton>
          <TonalButton onClick={add} disabled={total === 0}>
            {total === 0 ? "Add guests" : total === 1 ? "Add 1 guest" : `Add ${total} guests`}
          </TonalButton>
        </div>
      </div>
    </dialog>
  )
}

/** Voted, or for a guest who hasn't: whether their email went out. */
function GuestStatus({ guest }: { guest: GuestVoter }) {
  const [text, style] = guest.hasVoted
    ? ["Voted", "bg-success-container text-on-success-container"]
    : guest.email && !guest.emailed
      ? ["Not sent", "bg-error-container text-on-error-container"]
      : guest.email
        ? ["Emailed", "bg-surface-container-high text-on-surface-variant"]
        : ["Not voted", "bg-surface-container-high text-on-surface-variant"]
  return <span className={`text-xs font-medium rounded-full px-2 py-0.5 whitespace-nowrap ${style}`}>{text}</span>
}

function IconButton({ label, onClick, disabled = false, title, children }: {
  label: string,
  onClick: () => void,
  disabled?: boolean,
  title?: string,
  children: React.ReactNode,
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={title ?? label}
      onClick={onClick}
      disabled={disabled}
      className="p-2 rounded-full text-on-surface-variant hover:bg-surface-container-highest disabled:opacity-30 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span aria-hidden="true">{children}</span>
    </button>
  )
}
