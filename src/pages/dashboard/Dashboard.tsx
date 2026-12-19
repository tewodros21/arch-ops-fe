import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import clsx from 'clsx'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { differenceInCalendarDays, format, isSameDay, startOfDay, subDays } from 'date-fns'
import { CalendarDays, Clock, Copy, HardHat, MapPin, MoreVertical } from 'lucide-react'
import type { PurchaseDashboard } from '@/api'
import { fetchAuditEvents, fetchLaborRequests, peekAuditEvents, peekLaborRequests } from '@/services'
import { isLiveConnected, onLiveEvent, onLiveState } from '@/lib/live'
import { invalidateQueries } from '@/lib/queryCache'
import { fetchPurchaseDashboard, peekPurchaseDashboard, PURCHASE_SAVED_EVENT } from '@/services/requests'
import { useAuth } from '@/context/AuthContext'
import { Avatar, StatusBadge } from '@/components/ui'
import { KpiCards } from '@/components/dashboard/KpiCards'
import { SpendCharts } from '@/components/dashboard/SpendCharts'
import { RangeSelect } from '@/components/dashboard/kit'
import { COLORS, DONE, isOverdue, money } from '@/components/dashboard/metrics'
import { formatDuration } from '@/services/labor'
import { useCalendarPreference } from '@/hooks/useCalendarPreference'
import { formatDueLabel, projectLabel } from '@/utils'
import { notify } from '@/lib/notify'
import { useT } from '@/lib/i18n'
import { LanguageSwitch } from '@/components/ui/LanguageSwitch'
import {
  LABOR_STATUS_LABELS,
  ROLE_LABELS,
  STATUS_LABELS,
  type AuditEvent,
  type LaborRequest,
  type PurchaseRequest,
  type RequestStatus,
  type Role,
} from '@/types'

const AWAITING_BY_ROLE: Record<Role, RequestStatus | null> = {
  admin: null,
  ceo: null,
  project_manager: 'awaiting_pm',
  finance: 'awaiting_finance',
  site_engineer: null,
  shopkeeper: null,
}

const PIPELINE: { title: string; statuses: RequestStatus[] }[] = [
  { title: 'New', statuses: ['draft', 'proforma_received'] },
  { title: 'In review', statuses: ['awaiting_pm', 'awaiting_finance'] },
  { title: 'Approved', statuses: ['approved'] },
  { title: 'Delivery & completed', statuses: ['purchased', 'partially_received', 'completed'] },
]

// How far along the approval chain a request is, for the progress bars
const PROGRESS: Record<RequestStatus, number> = {
  draft: 8,
  proforma_received: 20,
  awaiting_pm: 38,
  awaiting_finance: 40,
  approved: 100,
  rejected: 100,
  purchased: 100,
  partially_received: 100,
  completed: 100,
}

const HEAT_HOURS = [8, 10, 12, 14, 16, 18]
const RANGE_OPTIONS = [
  { value: 7, label: 'This week' },
  { value: 14, label: 'Last 2 weeks' },
  { value: 30, label: 'Last 30 days' },
  { value: 90, label: 'Last 90 days' },
]

const SERIES = [
  { key: 'approved', name: 'Approved', color: COLORS.accent },
  { key: 'review', name: 'In review', color: COLORS.sun },
  { key: 'other', name: 'New & other', color: COLORS.ink },
] as const
const SERIES_COLORS: Record<string, string> = Object.fromEntries(SERIES.map((s) => [s.name, s.color]))

function dueLabel(date: string | null, calendar: 'ethiopian' | 'gregorian') {
  if (!date) return 'No due date'
  const local = new Date(`${date}T00:00`)
  const diff = differenceInCalendarDays(local, new Date())
  if (diff < 0) return `Overdue ${-diff} day${diff === -1 ? '' : 's'}`
  if (diff === 0) return 'Due today'
  if (diff === 1) return 'Due tomorrow'
  return `Due ${formatDueLabel(date, calendar)}`
}

export function Dashboard() {
  const { profile } = useAuth()
  const { calendar } = useCalendarPreference()
  const t = useT()
  const cachedDashboard = peekPurchaseDashboard()
  const [dashboard, setDashboard] = useState<PurchaseDashboard | null>(cachedDashboard ?? null)
  const [labor, setLabor] = useState<LaborRequest[]>(() => peekLaborRequests() ?? [])
  const [activity, setActivity] = useState<AuditEvent[]>(() => {
    const since = startOfDay(subDays(new Date(), 89)).toISOString()
    return peekAuditEvents({ since, limit: 1000 }) ?? []
  })
  const [loading, setLoading] = useState(!cachedDashboard)
  const [requestRangeDays, setRequestRangeDays] = useState(7)
  const [activityRangeDays, setActivityRangeDays] = useState(14)

  useEffect(() => {
    const since = startOfDay(subDays(new Date(), 89)).toISOString()
    const auditQuery = { since, limit: 1000 }
    const cached = peekPurchaseDashboard()
    if (cached) {
      setDashboard(cached)
      setLoading(false)
    }
    const cachedLabor = peekLaborRequests()
    const cachedActivity = peekAuditEvents(auditQuery)
    if (cachedLabor) setLabor(cachedLabor)
    if (cachedActivity) setActivity(cachedActivity)

    async function load() {
      if (profile?.role === 'shopkeeper') {
        setDashboard(await fetchPurchaseDashboard())
        setLoading(false)
        return
      }
      const [summary, laborRows, events] = await Promise.all([
        fetchPurchaseDashboard(),
        fetchLaborRequests(),
        fetchAuditEvents(auditQuery),
      ])
      setDashboard(summary)
      setLabor(laborRows)
      setActivity(events)
      setLoading(false)
    }
    void load()
    function reload() {
      void load()
    }
    window.addEventListener(PURCHASE_SAVED_EVENT, reload)
    const stopLive = onLiveEvent((event) => {
      if (event.type !== 'purchase') return
      invalidateQueries('purchase')
      reload()
    })
    const stopState = onLiveState((connected) => {
      if (!connected) return
      invalidateQueries('purchase')
      reload()
    })
    const timer = window.setInterval(() => {
      if (!document.hidden && !isLiveConnected()) reload()
    }, 10000)
    return () => {
      window.removeEventListener(PURCHASE_SAVED_EVENT, reload)
      window.clearInterval(timer)
      stopLive()
      stopState()
    }
  }, [profile?.role])

  if (!profile) return null

  const isShopkeeper = profile.role === 'shopkeeper'
  const awaitingStatus = AWAITING_BY_ROLE[profile.role]
  const openDeliveries = dashboard?.deliveries.filter((r) => r.status === 'purchased' || r.status === 'partially_received') ?? []
  const deliveryView = dashboard?.deliveries ?? []
  const shopkeeperKpis = dashboard?.kpis.shopkeeper
  const deliveryStatusGroups = [
    { label: t('Ready'), count: shopkeeperKpis?.ready ?? 0, color: 'var(--sun)' },
    { label: t('Partial'), count: shopkeeperKpis?.partial ?? 0, color: 'var(--accent)' },
    { label: t('Completed'), count: shopkeeperKpis?.completed ?? 0, color: 'var(--ink)' },
  ]
  const deliveryStatusTotal = deliveryStatusGroups.reduce((sum, group) => sum + group.count, 0)
  if (isShopkeeper) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <p className="text-sm text-[var(--ink-soft)]">
            {t('Record deliveries by item quantity. Financial details are hidden.')}
          </p>
          <LanguageSwitch />
        </div>

        <KpiCards profile={profile} snapshot={dashboard?.kpis ?? null} labor={labor} loading={loading} />

        <section className="rounded-[1.75rem] bg-white p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-2xl font-normal text-[var(--ink)]">{t('Deliveries by status')}</h2>
              <p className="mt-1 text-xs text-slate-500">
                {deliveryStatusTotal} {deliveryStatusTotal === 1 ? 'request' : 'requests'} in total
              </p>
            </div>
          </div>
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {deliveryStatusGroups.map((group) => (
              <Link
                key={group.label}
                to="/requests?status=done"
                className="focus-ring rounded-2xl bg-[var(--canvas)] px-4 py-4 transition-transform hover:-translate-y-0.5"
              >
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: group.color }} />
                  <p className="text-sm text-[var(--ink-soft)]">{group.label}</p>
                </div>
                <p className="mt-3 text-3xl font-black text-[var(--ink)]">{loading ? '–' : group.count}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {deliveryStatusTotal ? `${Math.round((group.count / deliveryStatusTotal) * 100)}%` : '0%'}
                </p>
              </Link>
            ))}
          </div>
        </section>

        <section className="rounded-[1.75rem] bg-white p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-2xl font-normal text-[var(--ink)]">{t('Awaiting you')}</h2>
              <p className="mt-1 text-xs text-slate-500">{t('Store Keeper queue')}</p>
            </div>
            <span className="text-4xl font-medium text-[var(--ink)]">{loading ? '–' : openDeliveries.length}</span>
          </div>
          <div className="mt-5 space-y-3">
            {loading && <p className="text-sm text-slate-500">{t('Loading delivery requests…')}</p>}
            {!loading && deliveryView.length === 0 && (
              <p className="rounded-[1.5rem] bg-[var(--canvas)] p-8 text-center text-sm text-slate-500">
                {t('No purchased requests are waiting for delivery.')}
              </p>
            )}
            {deliveryView.map((request) => (
              <Link
                key={request.id}
                to={`/requests/${request.id}`}
                className="focus-ring block rounded-[1.5rem] bg-[var(--canvas)] p-5 transition-transform hover:-translate-y-0.5 sm:p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500">{request.request_number} · {projectLabel(request)}</p>
                    <h3 className="mt-1 text-lg font-bold text-[var(--ink)]">{request.title}</h3>
                  </div>
                  <StatusBadge status={request.status} />
                </div>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {(request.items ?? []).map((item) => (
                    <p key={item.id} className="rounded-xl bg-white px-3 py-2 text-sm text-[var(--ink-soft)]">
                      <span className="font-semibold text-[var(--ink)]">{item.name}</span>
                      <span className="ml-2">
                        {Number(item.received_quantity ?? 0).toLocaleString()} / {Number(item.quantity).toLocaleString()} {item.unit}
                      </span>
                      {Number(item.quantity_remaining ?? item.quantity) > 0 && (
                        <span className="ml-2 text-[var(--accent)]">
                          · {t('{n} remaining', { n: Number(item.quantity_remaining ?? item.quantity).toLocaleString() })}
                        </span>
                      )}
                    </p>
                  ))}
                </div>
                <p className="mt-4 text-sm font-semibold text-[var(--accent)]">{t('Open delivery details →')}</p>
              </Link>
            ))}
          </div>
        </section>
      </div>
    )
  }

  const priority = dashboard?.priority.items ?? []
  const priorityCount = dashboard?.priority.count ?? 0

  // ── Request volume for the selected range ──
  const today = startOfDay(new Date())
  const requestRangeStart = startOfDay(subDays(today, requestRangeDays - 1))
  const volumeByDate = new Map((dashboard?.volume ?? []).map((row) => [row.date, row]))
  const bucketSize = requestRangeDays > 30 ? 7 : 1
  const bucketCount = Math.ceil(requestRangeDays / bucketSize)
  const volume = Array.from({ length: bucketCount }, (_, i) => {
    const start = subDays(today, requestRangeDays - 1 - i * bucketSize)
    const end = i === bucketCount - 1 ? today : subDays(today, requestRangeDays - 1 - i * bucketSize - (bucketSize - 1))
    const days: string[] = []
    for (let cursor = start; cursor <= end; cursor = subDays(cursor, -1)) days.push(format(cursor, 'yyyy-MM-dd'))
    const onBucket = days.map((day) => volumeByDate.get(day)).filter((row): row is NonNullable<typeof row> => !!row)
    return {
      day: bucketSize === 1 ? format(start, requestRangeDays <= 7 ? 'EEE' : 'MMM d') : `${format(start, 'MMM d')}–${format(end, 'd')}`,
      approved: onBucket.reduce((sum, row) => sum + row.approved, 0),
      review: onBucket.reduce((sum, row) => sum + row.review, 0),
      other: onBucket.reduce((sum, row) => sum + row.other, 0),
    }
  })
  const dayCount = (from: Date, to: Date) =>
    (dashboard?.volume ?? [])
      .filter((row) => {
        const day = startOfDay(new Date(`${row.date}T00:00`))
        return day >= from && day < to
      })
      .reduce((sum, row) => sum + row.approved + row.review + row.other, 0)
  const currentCount = dayCount(requestRangeStart, subDays(today, -1))
  const previousStart = subDays(requestRangeStart, requestRangeDays)
  const previousCount = dayCount(previousStart, requestRangeStart)
  const trend = previousCount === 0 ? null : Math.round(((currentCount - previousCount) / previousCount) * 100)
  const approvedSpend = dashboard?.approved_spend ?? 0

  // ── Activity heatmap: time slot × day ──
  const activityRangeStart = startOfDay(subDays(today, activityRangeDays - 1))
  const heatDays = Array.from({ length: activityRangeDays }, (_, i) => subDays(today, activityRangeDays - 1 - i))
  const heat = HEAT_HOURS.map((_, row) =>
    heatDays.map((day) =>
      activity.filter((a) => {
        const d = new Date(a.created_at)
        const h = d.getHours()
        const slot = Math.min(HEAT_HOURS.length - 1, Math.max(0, Math.floor((h - HEAT_HOURS[0]) / 2)))
        return slot === row && isSameDay(d, day)
      }).length,
    ),
  )

  const activeLabor = labor.filter((l) => !['completed', 'cancelled'].includes(l.status))

  return (
    <div className="space-y-4">
      <KpiCards profile={profile} snapshot={dashboard?.kpis ?? null} labor={labor} loading={loading} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-[1.1fr_1.25fr_0.9fr]">
        {/* Request volume */}
        <section className="rounded-[1.75rem] bg-white p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-2xl font-normal text-[var(--ink)]">Requests</h2>
              <p className="mt-1 text-xs text-slate-500">
                {trend === null ? `${currentCount} in selected period` : `${trend >= 0 ? '+' : ''}${trend}% vs previous period`} · {money(approvedSpend)} approved
              </p>
            </div>
            <RangeSelect value={requestRangeDays} onChange={setRequestRangeDays} options={RANGE_OPTIONS} ariaLabel="Requests chart time range" />
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
            {SERIES.map((sr) => (
              <span key={sr.key} className="flex items-center gap-1.5 text-xs text-[var(--ink-soft)]">
                <span className="h-0.5 w-3.5 rounded-full" style={{ background: sr.color }} />
                {sr.name}
              </span>
            ))}
          </div>
          <div className="mt-2 h-48">
            <ResponsiveContainer width="100%" height="100%">
              {/* Remount once data arrives so the lines draw in on real values */}
              <LineChart key={loading ? 'loading' : 'ready'} data={volume} className="chart-draw" margin={{ top: 8, right: 12, left: -24, bottom: 0 }}>
                <CartesianGrid stroke="rgba(24,20,18,0.08)" horizontal={false} />
                <XAxis dataKey="day" tick={{ fill: '#6b635e', fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: '#6b635e', fontSize: 12 }} axisLine={false} tickLine={false} />
                <Tooltip content={<VolumeTooltip />} cursor={{ stroke: COLORS.ink, strokeOpacity: 0.3, strokeDasharray: '4 4' }} />
                {SERIES.map((sr, i) => (
                  <Line
                    key={sr.key}
                    type="monotone"
                    dataKey={sr.key}
                    name={sr.name}
                    stroke={sr.color}
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    dot={false}
                    activeDot={{ r: 4.5, fill: sr.color, stroke: '#fff', strokeWidth: 2 }}
                    // Drawn by the .chart-draw CSS animation instead (smoother than per-frame JS)
                    isAnimationActive={false}
                    pathLength={1}
                    style={{ animationDelay: `${i * 140}ms` }}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Team activity */}
        <section className="rounded-[1.75rem] bg-white p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-2xl font-normal text-[var(--ink)]">Team activity</h2>
              <p className="mt-1 text-xs text-slate-500">{activity.filter((a) => new Date(a.created_at) >= activityRangeStart).length} action{activity.filter((a) => new Date(a.created_at) >= activityRangeStart).length === 1 ? '' : 's'} in selected period</p>
            </div>
            <RangeSelect value={activityRangeDays} onChange={setActivityRangeDays} options={RANGE_OPTIONS} ariaLabel="Team activity time range" />
          </div>
          <div className="mt-5 grid grid-cols-[auto_1fr] gap-x-3">
            <div className="grid gap-1.5">
              {HEAT_HOURS.map((h) => (
                <span key={h} className="flex h-full items-center text-xs whitespace-nowrap text-[var(--ink-soft)]">
                  {format(new Date(2000, 0, 1, h), 'h a')}
                </span>
              ))}
              <span className="pt-1 text-xs text-[var(--ink-soft)]">{format(today, 'MMM')}</span>
            </div>
            <div className="min-w-0 overflow-x-auto">
            <div className="grid min-w-[460px] gap-1.5" style={{ minWidth: activityRangeDays > 30 ? `${activityRangeDays * 12}px` : undefined }}>
              {heat.map((row, r) => (
                <div key={r} className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${activityRangeDays}, minmax(0, 1fr))` }}>
                  {row.map((count, c) => (
                    <span
                      key={c}
                      title={`${count} action${count === 1 ? '' : 's'} · ${format(heatDays[c], 'MMM d')}, ${format(new Date(2000, 0, 1, HEAT_HOURS[r]), 'h a')}`}
                      className="aspect-square rounded-md"
                      style={{ background: count === 0 ? 'var(--cell)' : count === 1 ? COLORS.sun : COLORS.accent }}
                    />
                  ))}
                </div>
              ))}
              <div className="grid gap-1.5 pt-1" style={{ gridTemplateColumns: `repeat(${activityRangeDays}, minmax(0, 1fr))` }}>
                {heatDays.map((d) => (
                  <span key={d.toISOString()} className="text-center text-xs text-[var(--ink-soft)]">
                    {format(d, 'd')}
                  </span>
                ))}
              </div>
            </div>
            </div>
          </div>
        </section>

        {/* Priority queue */}
        <section className="rounded-[1.75rem] bg-white p-6 lg:col-span-2 xl:col-span-1">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-2xl font-normal text-[var(--ink)]">{awaitingStatus ? 'Awaiting you' : 'Open requests'}</h2>
              <p className="mt-1 text-xs text-slate-500">{ROLE_LABELS[profile.role]} queue</p>
            </div>
            <span className="text-4xl font-medium text-[var(--ink)]">{priorityCount}</span>
          </div>
          <div className="mt-5 space-y-5">
            {loading && <p className="text-sm text-slate-500">Loading…</p>}
            {!loading && priority.length === 0 && <p className="text-sm text-slate-500">You're all caught up.</p>}
            {priority.map((r) => (
              <Link key={r.id} to={`/requests/${r.id}`} className="focus-ring block rounded-lg">
                <p className="truncate text-[15px] text-[var(--ink)]">{r.title}</p>
                <div className="mt-0.5 flex items-center justify-between text-xs text-slate-500">
                  <span className={clsx(isOverdue(r) && 'text-[var(--accent)]')}>{dueLabel(r.required_date ?? null, calendar)}</span>
                  <span className="text-[var(--ink)]">{PROGRESS[r.status]}%</span>
                </div>
                <div className="mt-2 h-1 rounded-full bg-[var(--cell)]">
                  <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${PROGRESS[r.status]}%` }} />
                </div>
              </Link>
            ))}
          </div>
        </section>
      </div>

      {/* Pipeline board */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {PIPELINE.map((col) => {
          const column = dashboard?.pipeline[col.title]
          const items = column?.items ?? []
          const count = column?.count ?? 0
          return (
            <div key={col.title} className="min-w-0">
              <div className="mb-3 flex items-center gap-3 px-1">
                <h3 className="text-2xl font-normal text-[var(--ink)]">{col.title}</h3>
                <span className="flex h-8 min-w-8 items-center justify-center rounded-full bg-white px-2 text-sm text-[var(--ink)]">
                  {count}
                </span>
              </div>
              <div className="space-y-3">
                {items.map((r) => (
                  <RequestCard key={r.id} request={r} calendar={calendar} />
                ))}
                {!loading && count === 0 && (
                  <p className="rounded-[1.5rem] border border-dashed border-black/10 px-5 py-8 text-center text-sm text-slate-400">Nothing here</p>
                )}
                {count > 3 && (
                  <Link to="/requests" className="block px-1 text-sm text-[var(--ink-soft)] hover:text-[var(--accent)]">
                    +{count - 3} more
                  </Link>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <SpendCharts data={dashboard} loading={loading} />

      {activeLabor.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between px-1">
            <div className="flex items-center gap-3">
              <h3 className="text-2xl font-normal text-[var(--ink)]">Labor on site</h3>
              <span className="flex h-8 min-w-8 items-center justify-center rounded-full bg-white px-2 text-sm text-[var(--ink)]">
                {activeLabor.length}
              </span>
            </div>
            <Link to="/labor" className="text-sm text-[var(--ink-soft)] hover:text-[var(--accent)]">View all</Link>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {activeLabor.slice(0, 4).map((l) => (
              <Link key={l.id} to={`/labor/${l.id}`} className="focus-ring block rounded-[1.5rem] bg-white p-5 transition-transform hover:-translate-y-0.5">
                <div className="flex items-center justify-between">
                  <Tag tone="sun">{LABOR_STATUS_LABELS[l.status]}</Tag>
                  <span className="text-xs text-slate-400">{l.request_number}</span>
                </div>
                <p className="mt-3 text-lg text-[var(--ink)]">{l.labor_type}</p>
                <div className="mt-2 space-y-1 text-sm text-[var(--ink-soft)]">
                  <p className="flex items-center gap-2"><HardHat size={15} /> {l.workers_required} workers</p>
                  <p className="flex items-center gap-2 truncate"><MapPin size={15} /> {l.location}</p>
                  {formatDuration(l.expected_duration_hours) && (
                    <p className="flex items-center gap-2"><Clock size={15} /> {formatDuration(l.expected_duration_hours)}</p>
                  )}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

function RequestCard({ request: r, calendar }: { request: PurchaseRequest; calendar: 'ethiopian' | 'gregorian' }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const overdue = isOverdue(r)
  const dueSoon =
    !overdue && !!r.required_date && differenceInCalendarDays(new Date(r.required_date), new Date()) <= 3 && !DONE.includes(r.status)
  const dark = overdue

  return (
    <div
      className={clsx(
        'relative overflow-hidden rounded-[1.5rem] transition-transform hover:-translate-y-0.5',
        dark ? 'bg-[linear-gradient(160deg,#24201d,#2f2a26)] text-white' : 'bg-white',
      )}
    >
      <Link to={`/requests/${r.id}`} className="focus-ring block p-5">
        <div className="flex items-center justify-between">
          {overdue ? (
            <Tag tone="sun">Overdue</Tag>
          ) : dueSoon ? (
            <Tag tone="accent">Due soon</Tag>
          ) : (
            <Tag tone={r.status === 'rejected' ? 'accent' : 'ink'}>{STATUS_LABELS[r.status]}</Tag>
          )}
          <span className="h-8 w-8" aria-hidden="true" />
        </div>
        <p className={clsx('mt-3 truncate text-lg', dark ? 'text-white' : 'text-[var(--ink)]')}>{r.title}</p>
        <p className={clsx('mt-1 line-clamp-2 text-[15px] leading-snug', dark ? 'text-white/80' : 'text-[var(--ink-soft)]')}>
          {r.description || projectLabel(r)}
        </p>
        {r.requester && (
          <div className="mt-3 flex items-center gap-3">
            <Avatar initials={r.requester.avatar_initials} size={34} index={r.requester.full_name.length} src={r.requester.avatar_url} />
            <div className="min-w-0">
              <p className="truncate text-sm">{r.requester.full_name}</p>
              <p className={clsx('truncate text-xs', dark ? 'text-white/50' : 'text-slate-500')}>{ROLE_LABELS[r.requester.role]}</p>
            </div>
          </div>
        )}
      </Link>
      <button
        type="button"
        aria-label={`Actions for ${r.title}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}
        className={clsx('absolute right-4 top-4 z-10 flex h-8 w-8 items-center justify-center rounded-full hover:bg-black/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]', dark ? 'text-white/70 hover:bg-white/10' : 'text-[var(--ink)]')}
      ><MoreVertical size={18} /></button>
      {menuOpen && (
        <div role="menu" className="absolute right-4 top-12 z-20 min-w-40 rounded-xl border border-black/10 bg-white p-1.5 text-sm text-[var(--ink)] shadow-lg">
          <Link role="menuitem" to={`/requests/${r.id}`} onClick={() => setMenuOpen(false)} className="block rounded-lg px-3 py-2 hover:bg-black/5">Open request</Link>
          <button role="menuitem" type="button" onClick={async () => {
            try {
              await navigator.clipboard.writeText(r.request_number)
              notify.success('Request number copied')
            } catch {
              notify.error('Could not copy request number')
            }
            setMenuOpen(false)
          }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left hover:bg-black/5"><Copy size={14} /> Copy request number</button>
        </div>
      )}
      <Link to={`/requests/${r.id}`} className={clsx('flex items-center justify-between border-t px-5 py-3.5 text-sm', dark ? 'border-white/10' : 'border-black/[0.06]')}>
        <span className="flex items-center gap-2">
          <CalendarDays size={16} strokeWidth={1.75} />
          {dueLabel(r.required_date ?? null, calendar)}
        </span>
        <span className="font-medium">{money(Number(r.approved_amount ?? r.estimated_amount ?? 0))}</span>
      </Link>
    </div>
  )
}

function Tag({ tone, children }: { tone: 'ink' | 'sun' | 'accent'; children: React.ReactNode }) {
  return (
    <span
      className={clsx(
        'rounded-full px-2.5 py-1 text-xs',
        tone === 'ink' && 'bg-[var(--ink)] text-white',
        tone === 'sun' && 'bg-[var(--sun)] text-[var(--ink)]',
        tone === 'accent' && 'bg-[var(--accent)] text-white',
      )}
    >
      {children}
    </span>
  )
}

function VolumeTooltip({ active, payload }: { active?: boolean; payload?: { name: string; value: number }[] }) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-xl bg-white px-3 py-2 text-xs text-[var(--ink)] shadow-[0_8px_24px_rgba(24,20,18,0.12)]">
      {[...payload].reverse().map((p) => (
        <p key={p.name} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: SERIES_COLORS[p.name] }} />
          {p.name} - {p.value}
        </p>
      ))}
    </div>
  )
}
