/** Helpers for an election's scheduled closing time, shown and entered in the viewer's own time zone. */

/** e.g. "Dec 14, 2026, 5:00 PM". */
export function formatClosingTime(ms: number): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(ms)
}

/** The value a `datetime-local` input wants for `ms`, in local time, to the minute. */
export function toDateTimeLocal(ms: number): string {
  const date = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Milliseconds for a `datetime-local` value (read as local time), or null if it's empty or invalid. */
export function fromDateTimeLocal(value: string): number | null {
  if (!value) return null
  const ms = new Date(value).getTime()
  return Number.isNaN(ms) ? null : ms
}

/** A sensible first suggestion: this time tomorrow, on the hour. */
export function suggestedClosingTime(now = Date.now()): number {
  const date = new Date(now + 24 * 60 * 60 * 1000)
  date.setMinutes(0, 0, 0)
  return date.getTime()
}
