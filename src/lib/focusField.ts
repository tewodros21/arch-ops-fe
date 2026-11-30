/** Scroll a field into view and focus it after validation fails. */
export function focusFormField(id: string) {
  window.setTimeout(() => {
    const el = document.getElementById(id)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    const target =
      el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement ||
      el instanceof HTMLButtonElement
        ? el
        : el.querySelector<HTMLElement>('input:not([readonly]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled])')
    target?.focus({ preventScroll: true })
  }, 60)
}
