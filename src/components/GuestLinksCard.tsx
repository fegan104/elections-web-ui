"use client"
import { FormEvent, useEffect, useId, useRef, useState } from "react";
import { ClipboardPaste, Copy, Check, Link2, Mail, Plus, Send, Trash2, X } from "lucide-react";
import { Card } from "@/components/Card";
import { FilledButton, TextButton, TonalButton } from "@/components/Buttons";
import CircularProgress from "@/components/CircularProgress";
import { ElectionId, GuestInvitee, GuestVoter } from "@/data/model/models";
import { useCreateGuestVoters, useDeleteGuestVoter, useGuestVoters, useSendGuestEmail } from "@/data/queries";

/** The voting link for one guest. */
export function guestVotingUrl(origin: string, guest: GuestVoter) {
  return `${origin}/vote?electionId=${guest.electionId}&code=${guest.code}`
}

const EMAIL_IN_TEXT = /[^\s<>(),;"]+@[^\s<>(),;"]+\.[^\s<>(),;"]+/g
const EMAIL = /^[^\s<>(),;"@]+@[^\s<>(),;"@]+\.[^\s<>(),;"@]+$/

/** A guest to make a link for: named, emailed, both, or neither ("Guest N"). */
/** A person found in pasted text. */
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
 * Lets an election's administrator invite people without an account: a batch of email invites sent
 * together, or (for sharing by hand) a single link to copy. Lists every link with who has voted.
 */
export function GuestLinksCard({ electionId }: { electionId: ElectionId }) {
  const { data: guests, isPending, error } = useGuestVoters(electionId, true)
  const deleteMutation = useDeleteGuestVoter()
  const emailMutation = useSendGuestEmail()
  const [origin, setOrigin] = useState("")
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [sharing, setSharing] = useState(false)

  useEffect(() => setOrigin(window.location.origin), [])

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
    <Card className="space-y-4">
      <header className="space-y-1">
        <h2 className="text-lg font-bold">Guest links</h2>
        <p className="text-sm">
          Let people vote without an account. Each link is for one person and works once. Their name appears in the list of voters.
        </p>
      </header>

      <EmailInvites
        electionId={electionId}
        existingEmails={(guests ?? []).map(g => g.email).filter((e): e is string => !!e)}
      />

      <div className="flex flex-wrap items-center gap-x-1 text-sm text-on-surface-variant">
        <span>Sharing a link yourself?</span>
        <TextButton className="gap-1 -ml-2 sm:ml-0" onClick={() => setSharing(true)}>
          <Link2 size={18} aria-hidden="true" />Create a link
        </TextButton>
      </div>
      <ShareLinkDialog
        open={sharing}
        electionId={electionId}
        origin={origin}
        onClose={() => setSharing(false)}
      />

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

const fieldClass = "w-full px-3 py-2 rounded border bg-surface text-on-surface text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"

/**
 * The main way to invite guests: add people one at a time (or paste a list) to a batch, check it,
 * then send every invite with one button. Nothing is created or emailed until Send.
 */
function EmailInvites({ electionId, existingEmails }: { electionId: ElectionId, existingEmails: string[] }) {
  const createMutation = useCreateGuestVoters()
  const [batch, setBatch] = useState<GuestInvitee[]>([])
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [emailError, setEmailError] = useState<string | null>(null)
  const [pasting, setPasting] = useState(false)
  /** What happened to the last batch sent. */
  const [result, setResult] = useState<{ sent: number, unsent: number } | null>(null)
  const nameId = useId()
  const emailId = useId()
  const errorId = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const taken = new Set([...existingEmails, ...batch.map(g => g.email)].map(e => e.toLowerCase()))

  const addToBatch = (e: FormEvent) => {
    e.preventDefault()
    const trimmedName = name.trim()
    const trimmedEmail = email.trim()
    if (!EMAIL.test(trimmedEmail)) {
      setEmailError(trimmedEmail ? "Enter an email address like name@example.com" : "Enter an email address")
      return
    }
    if (taken.has(trimmedEmail.toLowerCase())) {
      setEmailError("This address is already on the list")
      return
    }
    setBatch([...batch, trimmedName ? { email: trimmedEmail, name: trimmedName } : { email: trimmedEmail }])
    setResult(null)
    setName("")
    setEmail("")
    setEmailError(null)
    nameRef.current?.focus()
  }

  const send = async () => {
    if (batch.length === 0 || createMutation.isPending) return
    try {
      const created = await createMutation.mutateAsync({ electionId, labels: [], invitees: batch, count: 0 })
      const unsent = created.filter(g => g.email && !g.emailed).length
      setResult({ sent: created.length - unsent, unsent })
      setBatch([])
    } catch {
      // The error is shown below; the batch stays so it can be sent again.
    }
  }

  return (
    <section aria-labelledby={`${nameId}-heading`} className="space-y-3 min-w-0">
      <h3 id={`${nameId}-heading`} className="font-medium">Invite by email</h3>
      <form onSubmit={addToBatch} noValidate aria-label="Add someone to invite" className="flex flex-col sm:flex-row sm:items-start gap-2">
        <div className="flex flex-col gap-1 flex-1 min-w-0">
          <label htmlFor={nameId} className="text-sm font-medium text-on-surface-variant">Name (optional)</label>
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
          <label htmlFor={emailId} className="text-sm font-medium text-on-surface-variant">Email</label>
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
          <Plus size={18} aria-hidden="true" />Add
        </TonalButton>
      </form>
      <TextButton className="gap-1 -ml-2" onClick={() => setPasting(true)}>
        <ClipboardPaste size={18} aria-hidden="true" />Paste a list
      </TextButton>
      <PasteEmailsDialog
        open={pasting}
        taken={taken}
        onClose={() => setPasting(false)}
        onAdd={(added) => { setBatch([...batch, ...added]); setResult(null); setPasting(false) }}
      />

      {batch.length > 0 ? (
        <ul aria-label="Invites to send" className="flex flex-wrap gap-2">
          {batch.map(invitee => (
            <li key={invitee.email} className="flex items-center gap-1 max-w-full min-w-0 rounded-lg border border-outline-variant pl-3 pr-1 py-0.5 text-sm">
              <span className="truncate min-w-0">
                {invitee.name ? <>{invitee.name} <span className="text-on-surface-variant">{invitee.email}</span></> : invitee.email}
              </span>
              <button
                type="button"
                aria-label={`Don't invite ${invitee.name ?? invitee.email}`}
                title="Remove"
                onClick={() => setBatch(batch.filter(g => g !== invitee))}
                className="p-1 rounded-full text-on-surface-variant hover:bg-surface-container-highest focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : <></>}

      <div className="flex flex-wrap items-center gap-3">
        <FilledButton onClick={send} disabled={batch.length === 0 || createMutation.isPending} className="gap-2">
          {createMutation.isPending ? <CircularProgress size={20} /> : <Send size={18} aria-hidden="true" />}
          {batch.length === 0 ? "Send invites" : batch.length === 1 ? "Send 1 invite" : `Send ${batch.length} invites`}
        </FilledButton>
        {batch.length === 0 && !result ? (
          <span className="text-xs text-on-surface-variant">Add people above. Nothing is sent until you press Send.</span>
        ) : <></>}
      </div>
      {createMutation.error ? <p role="alert" className="text-sm text-error">{createMutation.error.message}</p> : <></>}
      {result && result.unsent > 0 ? (
        <p role="alert" className="text-sm text-error">
          {result.unsent === 1 ? "1 email couldn't be sent." : `${result.unsent} emails couldn't be sent.`} Check the address, then use Send email to try again.
        </p>
      ) : result ? (
        <p role="status" className="text-sm text-on-surface-variant">
          {result.sent === 1 ? "1 invite sent." : `${result.sent} invites sent.`}
        </p>
      ) : <></>}
    </section>
  )
}

/** A Material 3 dialog for adding many addresses to the batch at once. */
function PasteEmailsDialog({ open, taken, onClose, onAdd }: {
  open: boolean,
  taken: Set<string>,
  onClose: () => void,
  onAdd: (invitees: GuestInvitee[]) => void,
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [text, setText] = useState("")
  const textId = useId()

  useDialog(ref, open)
  useEffect(() => { if (!open) setText("") }, [open])

  const parsed = parsePastedGuests(text)
  const seen = new Set(taken)
  const fresh: GuestInvitee[] = []
  for (const g of parsed.guests) {
    const key = g.email!.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    fresh.push(g.name ? { email: g.email!, name: g.name } : { email: g.email! })
  }
  const duplicates = parsed.guests.length - fresh.length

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
      className={dialogClass}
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
            Paste a column from a spreadsheet or a list from your email. Names next to an address are kept. You can check the list before sending.
          </p>
        </div>
        {notes.length > 0 ? <p className="text-sm text-on-surface-variant">{notes.join(" ")}</p> : <></>}
        <div className="flex justify-end gap-2 pt-2">
          <TextButton onClick={onClose}>Cancel</TextButton>
          <TonalButton onClick={() => onAdd(fresh)} disabled={fresh.length === 0}>
            {fresh.length === 0 ? "Add to list" : fresh.length === 1 ? "Add 1 person" : `Add ${fresh.length} people`}
          </TonalButton>
        </div>
      </div>
    </dialog>
  )
}

/**
 * The secondary, manual option: make one link (optionally named) and copy it to share however you
 * like. The link is created when you press Create and shown ready to copy.
 */
function ShareLinkDialog({ open, electionId, origin, onClose }: {
  open: boolean,
  electionId: ElectionId,
  origin: string,
  onClose: () => void,
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const createMutation = useCreateGuestVoters()
  const [name, setName] = useState("")
  const [created, setCreated] = useState<GuestVoter | null>(null)
  const [copied, setCopied] = useState(false)
  const nameId = useId()
  const linkId = useId()

  useDialog(ref, open)
  useEffect(() => {
    if (!open) {
      setName("")
      setCreated(null)
      setCopied(false)
      createMutation.reset()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const create = async (e: FormEvent) => {
    e.preventDefault()
    if (createMutation.isPending) return
    const trimmed = name.trim()
    try {
      const [guest] = await createMutation.mutateAsync({
        electionId, labels: trimmed ? [trimmed] : [], invitees: [], count: trimmed ? 0 : 1,
      })
      setCreated(guest ?? null)
    } catch {
      // Shown below.
    }
  }

  const copy = async () => {
    if (!created) return
    try {
      await navigator.clipboard.writeText(guestVotingUrl(origin, created))
      setCopied(true)
    } catch (err) {
      console.error("Copy failed", err)
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby="share-link-title"
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      className={dialogClass}
    >
      {created ? (
        <div className="p-6 space-y-4">
          <h2 id="share-link-title" className="text-2xl">Link for {created.label}</h2>
          <div className="flex flex-col gap-1">
            <label htmlFor={linkId} className="text-sm font-medium text-on-surface-variant">Voting link</label>
            <input id={linkId} readOnly value={guestVotingUrl(origin, created)} onFocus={(e) => e.target.select()} className={`${fieldClass} border-outline`} />
            <p className="text-xs text-on-surface-variant">Send it to one person. It works once. You can copy it again from the list.</p>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <TextButton onClick={onClose}>Done</TextButton>
            <TonalButton onClick={copy} className="gap-1">
              {copied ? <><Check size={18} aria-hidden="true" />Copied</> : <><Copy size={18} aria-hidden="true" />Copy link</>}
            </TonalButton>
          </div>
        </div>
      ) : (
        <form onSubmit={create} noValidate className="p-6 space-y-4">
          <h2 id="share-link-title" className="text-2xl">Create a link</h2>
          <p className="text-sm text-on-surface-variant">For sharing yourself, by text message or chat. Nothing is emailed.</p>
          <div className="flex flex-col gap-1">
            <label htmlFor={nameId} className="text-sm font-medium text-on-surface-variant">Name (optional)</label>
            <input
              id={nameId}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ada Lovelace"
              autoComplete="off"
              maxLength={60}
              className={`${fieldClass} border-outline`}
            />
            <p className="text-xs text-on-surface-variant">Shown in the list of voters. Leave blank for &ldquo;Guest&nbsp;N&rdquo;.</p>
          </div>
          {createMutation.error ? <p role="alert" className="text-sm text-error">{createMutation.error.message}</p> : <></>}
          <div className="flex justify-end gap-2 pt-2">
            <TextButton onClick={onClose}>Cancel</TextButton>
            <TonalButton type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? <CircularProgress size={20} /> : "Create link"}
            </TonalButton>
          </div>
        </form>
      )}
    </dialog>
  )
}

const dialogClass = "m-auto w-[calc(100%-48px)] max-w-[480px] rounded-[28px] bg-surface-container-high text-on-surface p-0 backdrop:bg-black/40"

/** Opens and closes a native modal `<dialog>` to match [open]. */
function useDialog(ref: React.RefObject<HTMLDialogElement | null>, open: boolean) {
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [ref, open])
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
