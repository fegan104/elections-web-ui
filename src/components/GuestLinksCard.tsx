"use client"
import { useEffect, useId, useState } from "react";
import { Copy, Check, Mail, Trash2 } from "lucide-react";
import { Card } from "@/components/Card";
import { TextButton, TonalButton } from "@/components/Buttons";
import CircularProgress from "@/components/CircularProgress";
import { ElectionId, GuestInvitee, GuestVoter } from "@/data/model/models";
import { useCreateGuestVoters, useDeleteGuestVoter, useGuestVoters, useSendGuestEmail } from "@/data/queries";

/** The voting link for one guest. */
export function guestVotingUrl(origin: string, guest: GuestVoter) {
  return `${origin}/vote?electionId=${guest.electionId}&code=${guest.code}`
}

const EMAIL = /[^\s<>(),;"]+@[^\s<>(),;"]+\.[^\s<>(),;"]+/

/**
 * Splits what the organizer typed into names and people to email. Each line is a name, an email
 * address, or both in any common form: `Ada Lovelace <ada@example.com>`, `Ada Lovelace, ada@example.com`
 * or a row pasted from a spreadsheet.
 */
export function parseGuestLines(text: string): { labels: string[], invitees: GuestInvitee[] } {
  const labels: string[] = []
  const invitees: GuestInvitee[] = []
  for (const raw of text.split("\n")) {
    const line = raw.trim()
    if (!line) continue
    const match = line.match(EMAIL)
    if (!match) {
      labels.push(line)
      continue
    }
    const name = line.replace(match[0], " ").replace(/[<>(),;"\t]/g, " ").replace(/\s+/g, " ").trim()
    invitees.push(name ? { email: match[0], name } : { email: match[0] })
  }
  return { labels, invitees }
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
  const [names, setNames] = useState("")
  const [count, setCount] = useState("")
  const [origin, setOrigin] = useState("")
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const namesId = useId()
  const countId = useId()

  useEffect(() => setOrigin(window.location.origin), [])

  const { labels, invitees } = parseGuestLines(names)
  const extra = Math.max(0, Math.floor(Number(count) || 0))
  const canCreate = (labels.length > 0 || invitees.length > 0 || extra > 0) && !createMutation.isPending

  const create = () => {
    createMutation.mutate(
      { electionId, labels, invitees, count: extra },
      {
        onSuccess: (created) => {
          setNames("")
          setCount("")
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

      <div className="space-y-2">
        <label htmlFor={namesId} className="text-sm font-medium text-on-surface-variant">Names or email addresses, one per line</label>
        <textarea
          id={namesId}
          value={names}
          onChange={(e) => setNames(e.target.value)}
          rows={4}
          placeholder={"Ada Lovelace <ada@example.com>\ngrace@example.com\nAlan Turing"}
          className="w-full px-3 py-2 rounded border border-outline bg-surface text-on-surface text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
        />
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor={countId} className="text-sm font-medium text-on-surface-variant">Unnamed links</label>
            <input
              id={countId}
              type="number"
              min={0}
              inputMode="numeric"
              value={count}
              onChange={(e) => setCount(e.target.value)}
              placeholder="0"
              className="w-28 px-3 py-2 rounded border border-outline bg-surface text-on-surface text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
            />
          </div>
          <TonalButton className="flex-1" onClick={create} disabled={!canCreate}>
            {createMutation.isPending ? <CircularProgress size={20} /> : invitees.length > 0 ? `Make links and email ${invitees.length}` : "Make links"}
          </TonalButton>
        </div>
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
