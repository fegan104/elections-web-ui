"use client"
import { useEffect, useId, useState } from "react";
import { Copy, Check, Trash2 } from "lucide-react";
import { Card } from "@/components/Card";
import { TextButton, TonalButton } from "@/components/Buttons";
import CircularProgress from "@/components/CircularProgress";
import { ElectionId, GuestVoter } from "@/data/model/models";
import { useCreateGuestVoters, useDeleteGuestVoter, useGuestVoters } from "@/data/queries";

/** The voting link for one guest. */
export function guestVotingUrl(origin: string, guest: GuestVoter) {
  return `${origin}/vote?electionId=${guest.electionId}&code=${guest.code}`
}

/**
 * Lets an election's administrator make one-time voting links for people without an account, see
 * who has used theirs, copy them, and remove unused ones.
 */
export function GuestLinksCard({ electionId }: { electionId: ElectionId }) {
  const { data: guests, isPending, error } = useGuestVoters(electionId, true)
  const createMutation = useCreateGuestVoters()
  const deleteMutation = useDeleteGuestVoter()
  const [names, setNames] = useState("")
  const [count, setCount] = useState("")
  const [origin, setOrigin] = useState("")
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const namesId = useId()
  const countId = useId()

  useEffect(() => setOrigin(window.location.origin), [])

  const labels = names.split("\n").map(n => n.trim()).filter(n => n.length > 0)
  const extra = Math.max(0, Math.floor(Number(count) || 0))
  const canCreate = (labels.length > 0 || extra > 0) && !createMutation.isPending

  const create = () => {
    createMutation.mutate(
      { electionId, labels, count: extra },
      { onSuccess: () => { setNames(""); setCount("") } },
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
        Let people vote without an account. Each link is for one person, who can change their vote until you close the election.
        Their name appears in the list of voters.
      </p>

      <div className="space-y-2">
        <label htmlFor={namesId} className="text-sm font-medium text-on-surface-variant">Guest names, one per line</label>
        <textarea
          id={namesId}
          value={names}
          onChange={(e) => setNames(e.target.value)}
          rows={3}
          placeholder={"Ada Lovelace\nGrace Hopper"}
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
            {createMutation.isPending ? <CircularProgress size={20} /> : "Make links"}
          </TonalButton>
        </div>
        {createMutation.error ? <p role="alert" className="text-sm text-error">{createMutation.error.message}</p> : <></>}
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
                <span className="flex-1 min-w-0 break-words text-sm">{guest.label}</span>
                <span className={`text-xs font-medium rounded-full px-2 py-0.5 whitespace-nowrap ${guest.hasVoted ? "bg-success-container text-on-success-container" : "bg-surface-container-high text-on-surface-variant"}`}>
                  {guest.hasVoted ? "Voted" : "Not voted"}
                </span>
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
        </div>
      ) : <></>}
    </Card>
  )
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
