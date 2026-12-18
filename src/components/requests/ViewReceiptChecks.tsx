import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { format } from 'date-fns'
import { Check } from 'lucide-react'
import { ROLE_LABELS, type ApprovalViewReceipt, type ApprovalViewStatus } from '@/types'

type TipCoords = { top: number; left: number; flipUp: boolean }

/**
 * WhatsApp-style view receipts for the requester:
 * one check = waiting, not fully seen; two checks = every waiting approval row opened.
 * Hover lists only people who have seen (name + time), not the full PM roster.
 * Tooltip is portaled so list overflow / row clipping cannot hide it.
 */
export function ViewReceiptChecks({
  status,
  receipts = [],
  className,
}: {
  status: ApprovalViewStatus | null | undefined
  receipts?: ApprovalViewReceipt[]
  className?: string
}) {
  const tipId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [open, setOpen] = useState(false)
  const [coords, setCoords] = useState<TipCoords | null>(null)

  function clearCloseTimer() {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }

  function showTip() {
    clearCloseTimer()
    setOpen(true)
  }

  function scheduleHide() {
    clearCloseTimer()
    // Short delay so the pointer can move from the ticks onto the popup
    closeTimer.current = setTimeout(() => setOpen(false), 180)
  }

  function placeTooltip() {
    const el = triggerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const tipHeight = 160
    const below = rect.bottom + 8
    const flipUp = below + tipHeight > window.innerHeight - 8
    setCoords({
      top: flipUp ? rect.top - 8 : below,
      left: Math.min(Math.max(rect.left + rect.width / 2, 120), window.innerWidth - 120),
      flipUp,
    })
  }

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null)
      return
    }
    placeTooltip()
  }, [open])

  useEffect(() => {
    if (!open) return
    function onReposition() {
      placeTooltip()
    }
    window.addEventListener('scroll', onReposition, true)
    window.addEventListener('resize', onReposition)
    return () => {
      window.removeEventListener('scroll', onReposition, true)
      window.removeEventListener('resize', onReposition)
    }
  }, [open])

  useEffect(() => () => clearCloseTimer(), [])

  if (!status) return null

  const seen = status === 'seen'
  const viewers = [...new Map(receipts.map((row) => [row.viewer_id, row])).values()]
  const canTip = viewers.length > 0

  return (
    <span
      className={clsx('relative inline-flex', className)}
      onMouseEnter={() => canTip && showTip()}
      onMouseLeave={() => scheduleHide()}
      onFocus={() => canTip && showTip()}
      onBlur={() => scheduleHide()}
    >
      <button
        ref={triggerRef}
        type="button"
        className={clsx(
          'inline-flex min-h-[1.25rem] min-w-[1.75rem] items-center justify-center rounded-md px-0.5',
          canTip ? 'cursor-pointer' : 'cursor-default',
          seen ? 'text-[#0f7a6b]' : 'text-slate-500',
        )}
        aria-label={seen ? 'Seen by all waiting approvers' : 'Waiting — not seen by all approvers yet'}
        aria-describedby={open && canTip ? tipId : undefined}
        tabIndex={canTip ? 0 : -1}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          if (!canTip) return
          clearCloseTimer()
          setOpen((v) => !v)
        }}
      >
        <span className="relative inline-flex h-4 w-[1.35rem] items-center" aria-hidden>
          <Check size={16} strokeWidth={3} className="absolute left-0" />
          {seen ? <Check size={16} strokeWidth={3} className="absolute left-[0.45rem]" /> : null}
        </span>
      </button>
      {open && canTip && coords
        ? createPortal(
            <span
              id={tipId}
              role="tooltip"
              className="fixed z-[200] w-[15rem] max-w-[calc(100vw-1.5rem)] rounded-lg bg-[var(--ink)] px-2.5 py-2 text-left text-xs leading-snug text-white shadow-lg"
              style={{
                top: coords.top,
                left: coords.left,
                transform: coords.flipUp ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
              }}
              onMouseEnter={showTip}
              onMouseLeave={scheduleHide}
              onClick={(e) => e.stopPropagation()}
            >
              <span className="mb-1.5 flex items-baseline justify-between gap-2 font-semibold tracking-wide text-white/70 uppercase">
                <span>Seen by</span>
                <span className="tabular-nums normal-case tracking-normal text-white/55">{viewers.length}</span>
              </span>
              {/* Scroll instead of dumping 10–20 names in one tall popup */}
              <ul className="max-h-56 space-y-1.5 overflow-y-auto overscroll-contain pr-0.5 [scrollbar-width:thin]">
                {viewers.map((row) => (
                  <li key={row.viewer_id}>
                    <span className="block font-medium">{row.viewer_name}</span>
                    <span className="block text-white/65">{ROLE_LABELS[row.viewer_role] ?? row.viewer_role}</span>
                    <span className="block text-white/55">{format(new Date(row.viewed_at), 'MMM d, yyyy · h:mm a')}</span>
                  </li>
                ))}
              </ul>
            </span>,
            document.body,
          )
        : null}
    </span>
  )
}
