"use client"
import { ReactNode, useEffect, useId, useRef, useState, KeyboardEvent } from "react";
import { EllipsisVertical } from "lucide-react";

export interface MenuItem {
  label: string
  icon?: ReactNode
  onSelect: () => void
}

/**
 * A Material 3 overflow menu: a three-dot icon button that opens a menu of actions below it.
 * Follows the WAI-ARIA menu button pattern: Escape or a click outside closes it, arrow keys move
 * between items, and focus returns to the button when it closes.
 */
export function OverflowMenu({ label, items, className = "", buttonClassName = "text-on-surface-variant hover:bg-on-surface/10" }: {
  /** The button's accessible name, such as "More options for Board 2026". */
  label: string
  items: MenuItem[]
  className?: string
  /** Colors for the button, to match the surface it sits on. */
  buttonClassName?: string
}) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    if (!open) return
    itemRefs.current[0]?.focus()
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("pointerdown", onPointerDown)
    return () => document.removeEventListener("pointerdown", onPointerDown)
  }, [open])

  const close = () => {
    setOpen(false)
    button.current?.focus()
  }

  const onMenuKeyDown = (e: KeyboardEvent) => {
    const current = itemRefs.current.findIndex(el => el === document.activeElement)
    const last = items.length - 1
    const next = e.key === "ArrowDown" ? (current + 1) % items.length
      : e.key === "ArrowUp" ? (current - 1 + items.length) % items.length
        : e.key === "Home" ? 0
          : e.key === "End" ? last
            : null
    if (e.key === "Escape" || e.key === "Tab") {
      if (e.key === "Escape") e.preventDefault()
      close()
    } else if (next != null) {
      e.preventDefault()
      itemRefs.current[next]?.focus()
    }
  }

  return (
    <div ref={root} className={`relative ${className}`}>
      <button
        ref={button}
        type="button"
        aria-label={label}
        title="More options"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(o => !o)}
        className={`size-10 inline-flex items-center justify-center rounded-full ${buttonClassName}
          focus:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
      >
        <EllipsisVertical aria-hidden="true" className="size-5" />
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
          className="absolute right-0 top-full z-40 mt-1 min-w-[112px] max-w-[280px] py-2 rounded
            bg-surface-container text-on-surface shadow-md"
        >
          {items.map((item, i) => (
            <button
              key={item.label}
              ref={el => { itemRefs.current[i] = el }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                setOpen(false)
                item.onSelect()
              }}
              className="w-full h-12 flex items-center gap-3 px-3 text-sm text-left whitespace-nowrap
                hover:bg-on-surface/10 focus:outline-none focus-visible:bg-on-surface/10"
            >
              {item.icon ? <span aria-hidden="true" className="text-on-surface-variant">{item.icon}</span> : <></>}
              <span className="pe-3">{item.label}</span>
            </button>
          ))}
        </div>
      ) : <></>}
    </div>
  )
}
