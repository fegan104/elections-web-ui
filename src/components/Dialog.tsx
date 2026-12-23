import { RefObject, useEffect } from "react"

/** Styles for a native `<dialog>` as a Material 3 dialog. */
export const dialogClass = "m-auto w-[calc(100%-48px)] max-w-[480px] rounded-[28px] bg-surface-container-high text-on-surface p-0 backdrop:bg-black/40"

/** Opens and closes a native modal `<dialog>` to match [open]. */
export function useDialog(ref: RefObject<HTMLDialogElement | null>, open: boolean) {
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [ref, open])
}
