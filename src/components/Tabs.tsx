"use client"
import { KeyboardEvent, ReactNode, useId, useRef } from "react";

export interface Tab {
  id: string
  label: ReactNode
  /** The tab's accessible name, when [label] has more than text (a count, an icon). */
  name?: string
}

/**
 * Material 3 primary tabs: equal-width labels over a divider, with the selected one underlined in
 * the primary color. Arrow keys, Home and End move between tabs, as WAI-ARIA tabs do.
 */
export function Tabs({ tabs, selected, onSelect, label, children }: {
  tabs: Tab[]
  selected: string
  onSelect: (id: string) => void
  /** Names the tab list for screen readers. */
  label: string
  /** The selected tab's content. */
  children: ReactNode
}) {
  const baseId = useId()
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const index = Math.max(0, tabs.findIndex(t => t.id === selected))

  const onKeyDown = (e: KeyboardEvent) => {
    const next = e.key === "ArrowRight" ? index + 1
      : e.key === "ArrowLeft" ? index - 1
        : e.key === "Home" ? 0
          : e.key === "End" ? tabs.length - 1
            : null
    if (next == null) return
    e.preventDefault()
    const wrapped = (next + tabs.length) % tabs.length
    onSelect(tabs[wrapped].id)
    refs.current[wrapped]?.focus()
  }

  return (
    <div>
      <div role="tablist" aria-label={label} className="flex border-b border-outline-variant" onKeyDown={onKeyDown}>
        {tabs.map((tab, i) => {
          const isSelected = i === index
          return (
            <button
              key={tab.id}
              ref={el => { refs.current[i] = el }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${tab.id}`}
              aria-selected={isSelected}
              aria-controls={`${baseId}-panel`}
              aria-label={tab.name}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => onSelect(tab.id)}
              className={`relative flex-1 min-w-0 px-2 pt-3 pb-3 text-sm font-medium transition-colors hover:bg-on-surface/5 focus:outline-none focus-visible:bg-on-surface/10 ${isSelected ? "text-primary" : "text-on-surface-variant"}`}
            >
              <span className="inline-flex items-center justify-center gap-1.5 truncate">{tab.label}</span>
              {isSelected ? <span aria-hidden="true" className="absolute inset-x-4 bottom-0 h-[3px] rounded-t-full bg-primary" /> : <></>}
            </button>
          )
        })}
      </div>
      <div role="tabpanel" id={`${baseId}-panel`} aria-labelledby={`${baseId}-tab-${tabs[index]?.id}`} className="pt-4">
        {children}
      </div>
    </div>
  )
}
