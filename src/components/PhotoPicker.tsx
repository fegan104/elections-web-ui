"use client"
import { TextButton, TonalButton } from "@/components/Buttons"
import CircularProgress from "@/components/CircularProgress"
import { shrinkPhoto } from "@/data/photos"
import { ReactNode, useRef, useState } from "react"

/**
 * A photo with buttons to pick, change or remove it. Picked photos are cropped and shrunk here,
 * then handed to `onPick`, which uploads them. Shows its own progress and errors.
 */
export function PhotoPicker({ avatar, hasPhoto, hint, onPick, onRemove, onBusyChange }: {
  /** The current photo, or what stands in for it. */
  avatar: ReactNode
  hasPhoto: boolean
  hint?: string
  onPick: (photo: Blob) => Promise<void>
  onRemove: () => Promise<void> | void
  /** Told when an upload or removal starts and ends. */
  onBusyChange?: (busy: boolean) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async (action: () => Promise<void> | void) => {
    setError(null)
    setBusy(true)
    onBusyChange?.(true)
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.")
    } finally {
      setBusy(false)
      onBusyChange?.(false)
    }
  }

  return (
    <div className="flex items-center gap-4">
      <div className="relative shrink-0">
        {avatar}
        {busy ? (
          <div role="status" aria-label="Saving photo" className="absolute inset-0 grid place-items-center rounded-full bg-surface/70">
            <CircularProgress size={28} />
          </div>
        ) : <></>}
      </div>
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-1">
          <TonalButton className="min-h-11" disabled={busy} onClick={() => input.current?.click()}>
            {hasPhoto ? "Change photo" : "Add photo"}
          </TonalButton>
          {hasPhoto ? (
            <TextButton className="min-h-11 !px-3" disabled={busy} onClick={() => void run(onRemove)}>Remove photo</TextButton>
          ) : <></>}
        </div>
        <p aria-live="polite" className={`text-xs empty:hidden ${error ? "text-error" : "text-on-surface-variant"}`}>{error ?? hint}</p>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          // Cleared so that picking the same file again still counts as a change.
          e.target.value = ""
          if (file) void run(async () => onPick(await shrinkPhoto(file)))
        }}
      />
    </div>
  )
}
