"use client"
import { ComponentPropsWithRef, ReactNode, useId } from "react"

type FieldProps = {
  /** Sits inside the field like a placeholder while it's empty, and moves up to its border otherwise. */
  label: string
  /** Hint under the field. An error replaces it. */
  supportingText?: ReactNode
  error?: string | null
  className?: string
}

// On a surface other than the default, set --field-surface so the label hides the border behind it.
const controlClasses = (hasError: boolean) => `peer block w-full rounded border bg-[var(--field-surface,rgb(var(--color-surface)))] px-4 text-base text-on-surface placeholder:text-transparent focus:outline-none focus:ring-1 ${hasError
  ? "border-error focus:border-error focus:ring-error"
  : "border-on-surface-variant/60 focus:border-primary focus:ring-primary"}`

const labelClasses = (hasError: boolean) => `pointer-events-none absolute left-3 -top-2 bg-[var(--field-surface,rgb(var(--color-surface)))] px-1 text-xs transition-all motion-reduce:transition-none
  peer-placeholder-shown:top-4 peer-placeholder-shown:text-base
  peer-focus:-top-2 peer-focus:text-xs ${hasError ? "text-error" : "text-on-surface-variant peer-focus:text-primary"}`

/** The label and hint shared by the outlined fields. The control must come first, for the label's `peer-*` styles. */
function FieldLayout({ id, label, supportingText, error, className = "", children }: FieldProps & { id: string, children: ReactNode }) {
  const hint = error ?? supportingText
  return (
    <div className={`flex min-w-0 flex-col gap-1 ${className}`}>
      <div className="relative">
        {children}
        <label htmlFor={id} className={labelClasses(error != null)}>{label}</label>
      </div>
      {/* Always rendered, so screen readers announce an error that appears later. */}
      <p id={`${id}-hint`} aria-live="polite" className={`px-4 text-xs empty:hidden ${error != null ? "text-error" : "text-on-surface-variant"}`}>
        {hint}
      </p>
    </div>
  )
}

/** A Material 3 outlined text field. `className` sizes the whole field. */
export function OutlinedField({ label, supportingText, error = null, className, ...input }: FieldProps & Omit<ComponentPropsWithRef<"input">, "placeholder" | "id">) {
  const id = useId()
  return (
    <FieldLayout id={id} label={label} supportingText={supportingText} error={error} className={className}>
      <input
        {...input}
        id={id}
        // The label's resting position depends on the (invisible) placeholder showing.
        placeholder=" "
        aria-describedby={`${id}-hint`}
        aria-invalid={error != null}
        className={`${controlClasses(error != null)} h-14 [color-scheme:light] dark:[color-scheme:dark]`}
      />
    </FieldLayout>
  )
}

/** A multi-line Material 3 outlined text field that grows with its text where the browser supports it. */
export function OutlinedTextArea({ label, supportingText, error = null, className, ...textarea }: FieldProps & Omit<ComponentPropsWithRef<"textarea">, "placeholder" | "id">) {
  const id = useId()
  return (
    <FieldLayout id={id} label={label} supportingText={supportingText} error={error} className={className}>
      <textarea
        rows={2}
        {...textarea}
        id={id}
        placeholder=" "
        aria-describedby={`${id}-hint`}
        aria-invalid={error != null}
        className={`${controlClasses(error != null)} min-h-14 resize-none py-4 [field-sizing:content]`}
      />
    </FieldLayout>
  )
}
