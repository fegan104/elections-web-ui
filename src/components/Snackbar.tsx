"use client"
import { TextButton } from "@/components/Buttons"
import { useEffect, useRef } from "react"

/** How long the snackbar stays up, per Material's guidance for snackbars with an action. */
const SNACKBAR_MS = 6000

/**
 * A Material 3 snackbar that reports what just happened, with Undo when it can be undone. It
 * dismisses itself; pass a new [event] object to restart the time for the next change.
 */
export const Snackbar: React.FC<{
  event: object,
  message: string,
  onUndo?: () => void,
  onDismiss: () => void,
  /** Set on pages with a floating Create button: on phones, Material places snackbars above it. */
  aboveFab?: boolean,
  testId?: string,
}> = ({ event, message, onUndo, onDismiss, aboveFab = false, testId }) => {
  const dismiss = useRef(onDismiss)
  dismiss.current = onDismiss

  useEffect(() => {
    const timer = setTimeout(() => dismiss.current(), SNACKBAR_MS)
    return () => clearTimeout(timer)
  }, [event])

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid={testId}
      className={`fixed ${aboveFab ? "bottom-24 md:bottom-4" : "bottom-4"} left-1/2 z-50 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md
        flex items-center gap-2 rounded-md bg-inverse-surface text-inverse-on-surface shadow-lg ps-4 pe-2 py-2`}
    >
      <span className="flex-1 min-w-0 text-sm break-words">{message}</span>
      {onUndo ? (
        <TextButton className="!text-inverse-primary hover:!bg-inverse-on-surface/10" onClick={onUndo}>
          Undo
        </TextButton>
      ) : <></>}
    </div>
  )
}
