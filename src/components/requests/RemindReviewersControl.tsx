import { format, formatDistanceToNowStrict } from 'date-fns'
import type { RemindStatus } from '@/types'

type Props = {
  remindStatus: RemindStatus | null | undefined
  busy?: boolean
  /** Shorter label for tight list rows */
  compact?: boolean
  className?: string
  onRemind: () => void
}

/** Requester/admin nudge while awaiting PM/Finance — works whether reviewers have opened it or not. */
export function RemindReviewersControl({
  remindStatus,
  busy = false,
  compact = false,
  className,
  onRemind,
}: Props) {
  if (remindStatus == null) return null

  const ready = !!remindStatus.can_remind
  const label = compact ? 'Remind' : 'Remind reviewers'
  const cooldownTitle = remindStatus.next_available_at
    ? `${remindStatus.unavailable_reason || 'A reminder was already sent.'} You can remind again ${format(new Date(remindStatus.next_available_at), 'MMM d, yyyy · h:mm a')}.`
    : remindStatus.unavailable_reason || 'No reviewers are available to remind right now'

  const readyClass = compact
    ? 'focus-ring relative z-[1] inline-flex h-7 items-center rounded-full bg-[var(--accent-soft)] px-2.5 text-[11px] font-semibold text-[var(--accent)] transition-transform active:scale-[0.98] disabled:opacity-60'
    : 'focus-ring inline-flex h-8 items-center rounded-full bg-[var(--accent-soft)] px-3 text-xs font-semibold text-[var(--accent)] transition-transform active:scale-[0.98] disabled:opacity-60'
  const idleClass = compact
    ? 'relative z-[1] inline-flex h-7 items-center rounded-full bg-[var(--canvas)] px-2.5 text-[11px] font-medium text-slate-500'
    : 'inline-flex h-8 items-center rounded-full bg-[var(--canvas)] px-3 text-xs font-medium text-slate-500'

  if (ready) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          if (!busy) onRemind()
        }}
        disabled={busy}
        title="Send a reminder to everyone still waiting to approve — works even if they have not opened it yet"
        className={className ?? readyClass}
      >
        {busy ? 'Sending…' : label}
      </button>
    )
  }

  return (
    <span
      className={className ?? idleClass}
      title={cooldownTitle}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      {remindStatus.last_reminded_at
        ? compact
          ? 'Reminded'
          : `Reminded · ${formatDistanceToNowStrict(new Date(remindStatus.last_reminded_at), { addSuffix: true })}`
        : compact
          ? 'Unavailable'
          : 'Remind unavailable'}
    </span>
  )
}

export function canShowRemindControl(
  status: string,
  isRequesterOrAdmin: boolean,
  remindStatus: RemindStatus | null | undefined,
): boolean {
  const waiting = status === 'awaiting_pm' || status === 'awaiting_finance'
  return waiting && isRequesterOrAdmin && remindStatus != null
}
