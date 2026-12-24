import { useT } from '@/lib/i18n'
import { STATUS_COLORS, STATUS_LABELS, type RequestStatus } from '@/types'

function Badge({ color, label }: { color: string; label: string }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap"
      style={{ background: `color-mix(in srgb, ${color} 13%, white)`, color }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />
      {label}
    </span>
  )
}

export function StatusBadge({ status }: { status: RequestStatus }) {
  const t = useT()
  return <Badge color={STATUS_COLORS[status]} label={t(STATUS_LABELS[status])} />
}
