/** Scroll a field into view and focus it after validation fails. */
export function focusFormField(id: string) {
  const reveal = () => {
    const el = document.getElementById(id)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    // Modal bodies use overflow-y-auto; also nudge the nearest scroll parent.
    let parent: HTMLElement | null = el.parentElement
    while (parent) {
      const style = window.getComputedStyle(parent)
      const canScroll =
        (style.overflowY === 'auto' || style.overflowY === 'scroll') && parent.scrollHeight > parent.clientHeight
      if (canScroll) {
        const parentRect = parent.getBoundingClientRect()
        const elRect = el.getBoundingClientRect()
        const delta = elRect.top - parentRect.top - parent.clientHeight / 2 + elRect.height / 2
        parent.scrollBy({ top: delta, behavior: 'smooth' })
        break
      }
      parent = parent.parentElement
    }
    const target =
      el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement ||
      el instanceof HTMLButtonElement
        ? el
        : el.querySelector<HTMLElement>(
            'input:not([readonly]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled])',
          )
    target?.focus({ preventScroll: true })
  }
  // Retry: step/modal content may mount after the first attempt
  window.setTimeout(reveal, 60)
  window.setTimeout(reveal, 200)
}
