"use client"
import { CloudOff } from "lucide-react";
import { TextButton } from "@/components/Buttons";

/** The parts of a query result that say whether the data on screen is still being checked. */
interface RefreshableQuery {
  data: unknown
  isFetching: boolean
  isPaused: boolean
  isStale: boolean
  error: Error | null
  refetch: () => unknown
}

/**
 * Sits above data that may be from an earlier visit: a thin Material progress bar while the server
 * is asked for the latest, or a note with Retry if it couldn't be reached. Shows nothing while there
 * is no data (the page has its own loader then) or once the data is up to date.
 */
export function RefreshIndicator({ query, waiting = false }: {
  query: RefreshableQuery,
  /** The refresh can't start yet but will, e.g. while the sign-in is being restored. */
  waiting?: boolean,
}) {
  const { data, isFetching, isPaused, isStale, error, refetch } = query
  if (data == null) return null

  // Fresh data being polled isn't stale, so an administrator's turnout updates don't flash the bar.
  if (waiting || (isFetching && isStale)) {
    return (
      // Zero height and sticky: it never moves the content, and stays in view while scrolling.
      <div className="sticky top-0 z-10 h-0">
        <div
          role="progressbar"
          aria-label="Checking for updates"
          className="refresh-bar absolute -top-1.5 inset-x-0 h-1 overflow-hidden rounded-full bg-primary-container"
        >
          <div className="refresh-bar-indicator h-full w-2/5 rounded-full bg-primary" />
        </div>
      </div>
    )
  }

  if (error || isPaused) {
    return (
      <div role="status" className="flex items-center justify-center gap-2 text-sm text-on-surface-variant">
        <CloudOff size={16} aria-hidden="true" className="shrink-0" />
        <span>{isPaused ? "You're offline. This may be out of date." : "Couldn't refresh. This may be out of date."}</span>
        {isPaused ? <></> : <TextButton onClick={() => refetch()}>Retry</TextButton>}
      </div>
    )
  }

  return null
}
