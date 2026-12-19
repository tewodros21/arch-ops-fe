import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import clsx from 'clsx'
import { AlarmClock, BadgeCheck, HardHat, Hourglass, Inbox, Package, ShoppingBag, Truck, type LucideIcon } from 'lucide-react'
import type { DashboardKpis } from '@/api'
import { STATUS_LABELS, type LaborRequest, type Profile } from '@/types'
import { compactMoney, money, STUCK_HOURS } from './metrics'
import { useT } from '@/lib/i18n'

// Full dollars read best, but big totals get the short form so tiles never overflow on phones
function kpiMoney(n: number) {
  return n >= 100_000 ? compactMoney(n) : money(n)
}

interface Kpi {
  label: string
  value: string | number
  sub: string
  to: string
  icon: LucideIcon
  tone?: 'dark' | 'alert'
  title?: string
}

const EMPTY: DashboardKpis = {
  awaiting_status: null,
  awaiting_count: 0,
  awaiting_stuck: 0,
  ready_to_purchase_count: 0,
  ready_to_purchase_value: 0,
  open_count: 0,
  open_in_review: 0,
  pending_count: 0,
  pending_value: 0,
  purchased_month_count: 0,
  purchased_month_value: 0,
  approved_count: 0,
  approved_value: 0,
  overdue_count: 0,
  stuck_count: 0,
  shopkeeper: { ready: 0, partial: 0, completed: 0, items_outstanding: 0, delayed: 0 },
}

export function KpiCards({
  profile,
  snapshot,
  labor,
  loading,
}: {
  profile: Profile
  snapshot: DashboardKpis | null
  labor: LaborRequest[]
  loading: boolean
}) {
  const t = useT()
  const kpisData = snapshot ?? EMPTY

  if (profile.role === 'shopkeeper') {
    const ready = kpisData.shopkeeper.ready
    const partial = kpisData.shopkeeper.partial
    const completed = kpisData.shopkeeper.completed
    const open = ready + partial
    const itemsOutstanding = kpisData.shopkeeper.items_outstanding
    const delayed = kpisData.shopkeeper.delayed
    const kpis: Kpi[] = [
      {
        label: t('Ready for delivery'),
        value: ready,
        sub: t('Waiting for receipt'),
        to: '/requests?status=done',
        icon: Truck,
        tone: 'dark',
      },
      {
        label: t('Partially received'),
        value: partial,
        sub: t('Quantities outstanding'),
        to: '/requests?status=done',
        icon: Hourglass,
      },
      {
        label: t('Completed deliveries'),
        value: completed,
        sub: t('All quantities received'),
        to: '/requests?status=done',
        icon: BadgeCheck,
      },
      {
        label: t('Open deliveries'),
        value: open,
        sub: t('Ready and partial'),
        to: '/requests?status=done',
        icon: Inbox,
      },
      {
        label: t('Items outstanding'),
        value: itemsOutstanding,
        sub: t('Qty still to receive'),
        to: '/requests?status=done',
        icon: Package,
      },
      {
        label: t('Delayed'),
        value: delayed,
        sub: delayed ? t('{n} past required date', { n: delayed }) : t('Nothing slipping'),
        to: '/requests?status=done',
        icon: AlarmClock,
        tone: delayed ? 'alert' : undefined,
      },
    ]
    return (
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map((k) => (
          <KpiCard key={k.label} kpi={k} loading={loading} />
        ))}
      </div>
    )
  }

  const awaitingStatus = kpisData.awaiting_status
  let mine: Kpi
  if (awaitingStatus) {
    mine = {
      label: 'Awaiting my action',
      value: kpisData.awaiting_count,
      sub: kpisData.awaiting_stuck ? `${kpisData.awaiting_stuck} waiting over ${STUCK_HOURS}h` : `${STATUS_LABELS[awaitingStatus]}`,
      to: '/requests?status=waiting_on_me',
      icon: Inbox,
      tone: 'dark',
    }
  } else if (profile.role === 'admin') {
    mine = {
      label: 'Ready to purchase',
      value: kpisData.ready_to_purchase_count,
      sub: `${money(kpisData.ready_to_purchase_value)} approved`,
      to: '/requests?status=waiting_on_me',
      icon: ShoppingBag,
      tone: 'dark',
    }
  } else {
    mine = {
      label: 'My open requests',
      value: kpisData.open_count,
      sub: `${kpisData.open_in_review} with approvers`,
      to: '/requests?status=mine',
      icon: Inbox,
      tone: 'dark',
    }
  }

  const myLabor = profile.role === 'site_engineer' ? labor.filter((l) => l.requested_by === profile.id) : labor
  const activeLabor = myLabor.filter((l) => !['completed', 'cancelled'].includes(l.status))
  const workers = activeLabor.reduce((s, l) => s + Number(l.workers_required ?? 0), 0)
  const delayed = kpisData.overdue_count + kpisData.stuck_count

  const kpis: Kpi[] = [
    mine,
    {
      label: 'Pending approvals',
      value: kpisData.pending_count,
      sub: `${money(kpisData.pending_value)} in review`,
      to: '/requests?status=review',
      icon: Hourglass,
    },
    {
      label: 'Purchases this month',
      value: kpisData.purchased_month_count,
      sub: `${money(kpisData.purchased_month_value)} spent`,
      to: '/requests?status=done',
      icon: ShoppingBag,
    },
    {
      label: 'Total approved',
      value: kpiMoney(kpisData.approved_value),
      title: money(kpisData.approved_value),
      sub: `Across ${kpisData.approved_count} request${kpisData.approved_count === 1 ? '' : 's'}`,
      to: '/requests?status=approved',
      icon: BadgeCheck,
    },
    {
      label: 'Active labor',
      value: activeLabor.length,
      sub: `${workers} worker${workers === 1 ? '' : 's'} requested`,
      to: '/labor',
      icon: HardHat,
    },
    {
      label: 'Delayed',
      value: delayed,
      sub: delayed ? `${kpisData.overdue_count} overdue · ${kpisData.stuck_count} stuck ${STUCK_HOURS}h+` : 'Nothing slipping',
      to: '/requests',
      icon: AlarmClock,
      tone: delayed ? 'alert' : undefined,
    },
  ]

  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
      {kpis.map((k) => (
        <KpiCard key={k.label} kpi={k} loading={loading} />
      ))}
    </div>
  )
}

function KpiCard({ kpi: k, loading }: { kpi: Kpi; loading: boolean }) {
  const dark = k.tone === 'dark'
  const Icon = k.icon
  return (
    <Link
      to={k.to}
      className={clsx(
        'focus-ring group relative flex min-w-0 flex-col overflow-hidden rounded-[1.75rem] p-5 transition-transform hover:-translate-y-0.5',
        dark ? 'panel-dark text-white' : 'bg-white text-[var(--ink)]',
      )}
    >
      <div className="relative flex items-start justify-between gap-2">
        <p className={clsx('text-sm leading-tight', dark ? 'text-white/70' : 'text-[var(--ink-soft)]')}>{k.label}</p>
        <IconDot tone={k.tone}>
          <Icon size={16} />
        </IconDot>
      </div>
      <p
        title={k.title}
        className={clsx(
          'relative mt-4 truncate text-[2rem] leading-none font-black tracking-tight sm:text-[2.5rem]',
          k.tone === 'alert' && 'text-[var(--accent)]',
        )}
      >
        {loading ? '–' : k.value}
      </p>
      <p className={clsx('relative mt-2 truncate text-xs', dark ? 'text-white/50' : 'text-slate-500')}>{loading ? 'Loading…' : k.sub}</p>
    </Link>
  )
}

function IconDot({ tone, children }: { tone?: Kpi['tone']; children: ReactNode }) {
  return (
    <span
      className={clsx(
        'flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
        tone === 'dark' && 'bg-[var(--sun)] text-[var(--ink)]',
        tone === 'alert' && 'bg-[var(--accent-soft)] text-[var(--accent)]',
        !tone && 'bg-[var(--canvas)] text-[var(--ink)]',
      )}
    >
      {children}
    </span>
  )
}
