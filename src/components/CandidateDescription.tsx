const URL_PATTERN = /(https?:\/\/[^\s]+)/g

/**
 * A candidate's description, with any web address in it turned into a link that opens in a new tab.
 * Renders nothing when there's no description.
 */
export function CandidateDescription({ text, className = "" }: { text?: string | null, className?: string }) {
  if (!text) return <></>
  const parts = text.split(URL_PATTERN)
  return (
    <p className={`text-sm text-on-surface-variant break-words ${className}`}>
      {parts.map((part, index) =>
        // split() with a capture group puts the matches at odd indexes.
        index % 2 === 1 ? (
          <a key={index} href={part} target="_blank" rel="noopener noreferrer" className="text-primary underline">
            {part}
          </a>
        ) : part
      )}
    </p>
  )
}
