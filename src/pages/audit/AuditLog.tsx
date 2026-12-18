import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { endOfDay, format, isToday, isYesterday, startOfDay } from 'date-fns'
import { Download, History, X } from 'lucide-react'
import { Avatar, Button, CalendarDateField, CalendarSystemSwitch, CustomSelect, MarqueeSearchInput, PageHeader } from '@/components/ui'
import { useCalendarPreference } from '@/hooks/useCalendarPreference'
import { ROLE_LABELS } from '@/constants/status'
import { notify } from '@/lib/notify'
import { downloadAuditCsv, fetchAuditEvents } from '@/services'
import type { AuditQuery } from '@/api'
import type { AuditEvent, Role } from '@/types'
import { formatCurrency, formatDateWithEthiopian } from '@/utils'

const ROLE_OPTIONS = [
  { value: '', label: 'All roles' },
  ...(Object.keys(ROLE_LABELS) as Role[]).map((role) => ({
    value: role,
    label: ROLE_LABELS[role],
  })),
]

type Kind = { bg: string; fg: string; label: string }

/** Distinct colors for audit action tags + the All actions dropdown. */
const ACTION_TONES: Record<string, { bg: string; fg: string }> = {
  approved: { bg: '#d3efdf', fg: '#147a52' },
  rejected: { bg: '#fde2d8', fg: '#c2410c' },
  purchase_submitted: { bg: '#fff1c9', fg: '#a16207' },
  purchase_created: { bg: '#e8eef8', fg: '#334155' },
  purchase_updated: { bg: '#dbeafe', fg: '#1d4ed8' },
  purchased: { bg: '#ede4d8', fg: '#7c4a1c' },
  completed: { bg: '#1f2937', fg: '#ffffff' },
  returned: { bg: '#ffedd5', fg: '#c2410c' },
  labor: { bg: '#d8f3ef', fg: '#0f766e' },
}

function actionTone(key: string): { bg: string; fg: string } {
  return ACTION_TONES[key] ?? { bg: '#eef2f6', fg: '#64748b' }
}

const ACTION_OPTIONS = [
  { value: '', label: 'All actions' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'purchase_submitted', label: 'Submitted' },
  { value: 'purchase_created', label: 'Draft created' },
  { value: 'purchase_updated', label: 'Edited' },
  { value: 'purchased', label: 'Purchased' },
  { value: 'completed', label: 'Completed' },
  { value: 'returned', label: 'Returned' },
  { value: 'labor', label: 'Labor' },
]

const TYPE_OPTIONS = [
  { value: '', label: 'All types' },
  { value: 'purchase_request', label: 'Purchase' },
  { value: 'labor_request', label: 'Labor' },
] as const

function kindFor(action: string): Kind {
  if (action.endsWith('_approved')) return { ...actionTone('approved'), label: 'Approved' }
  if (action === 'rejected') return { ...actionTone('rejected'), label: 'Rejected' }
  if (action === 'purchase_submitted') return { ...actionTone('purchase_submitted'), label: 'Submitted' }
  if (action === 'purchase_created') return { ...actionTone('purchase_created'), label: 'Draft' }
  if (action === 'purchase_updated') return { ...actionTone('purchase_updated'), label: 'Edited' }
  if (action === 'purchased') return { ...actionTone('purchased'), label: 'Purchased' }
  if (action === 'completed') return { ...actionTone('completed'), label: 'Completed' }
  if (action === 'returned') return { ...actionTone('returned'), label: 'Returned' }
  if (action.startsWith('labor_')) return { ...actionTone('labor'), label: 'Labor' }
  return { ...actionTone(''), label: 'Update' }
}

function amountOf(e: AuditEvent): number | null {
  const m = e.metadata ?? {}
  const v = m.actual_amount ?? m.approved_amount
  return typeof v === 'number' || (typeof v === 'string' && v !== '') ? Number(v) : null
}

function subjectOf(e: AuditEvent): { label: string; to?: string } {
  const number = typeof e.metadata?.request_number === 'string' ? e.metadata.request_number : null
  if (e.entity_type === 'purchase_request') {
    return { label: number ?? 'Purchase request', to: `/requests/${e.entity_id}` }
  }
  if (e.entity_type === 'labor_request') {
    return { label: number ?? 'Labor request', to: `/labor/${e.entity_id}` }
  }
  return { label: e.entity_type.replace(/_/g, ' ') }
}

function dayLabel(d: Date, calendar: 'ethiopian' | 'gregorian') {
  const dual = formatDateWithEthiopian(d, { weekday: 'long', month: 'short', day: 'numeric' }, calendar)
  if (isToday(d)) return `Today · ${dual}`
  if (isYesterday(d)) return `Yesterday · ${dual}`
  return dual
}

function toDateInput(value: string | null) {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return format(d, 'yyyy-MM-dd')
}

export function AuditLog() {
  const { calendar, setCalendar } = useCalendarPreference()
  const [searchParams, setSearchParams] = useSearchParams()
  const [events, setEvents] = useState<AuditEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)

  const role = searchParams.get('role') ?? ''
  const action = searchParams.get('action') ?? ''
  const entityType = searchParams.get('entity_type') ?? ''
  const entityId = searchParams.get('entity_id') ?? ''
  const search = searchParams.get('search') ?? ''
  const sinceDate = toDateInput(searchParams.get('since'))
  const untilDate = toDateInput(searchParams.get('until'))

  const query: AuditQuery = useMemo(() => {
    const q: AuditQuery = { limit: 500 }
    if (role) q.role = role
    if (action) q.action = action
    if (entityType) q.entity_type = entityType
    if (entityId) q.entity_id = entityId
    if (search.trim()) q.search = search.trim()
    if (sinceDate) q.since = startOfDay(new Date(`${sinceDate}T00:00:00`)).toISOString()
    if (untilDate) q.until = endOfDay(new Date(`${untilDate}T00:00:00`)).toISOString()
    return q
  }, [role, action, entityType, entityId, search, sinceDate, untilDate])

  const hasFilters = Boolean(role || action || entityType || entityId || search.trim() || sinceDate || untilDate)

  function patchParams(patch: Record<string, string>) {
    const next = new URLSearchParams(searchParams)
    for (const [key, value] of Object.entries(patch)) {
      if (!value) next.delete(key)
      else next.set(key, value)
    }
    setSearchParams(next, { replace: true })
  }

  function clearFilters() {
    setSearchParams({}, { replace: true })
  }

  useEffect(() => {
    let active = true
    setLoading(true)
    fetchAuditEvents(query).then((rows) => {
      if (!active) return
      setEvents(rows)
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [query])

  const groups: { day: string; items: AuditEvent[] }[] = []
  for (const e of events) {
    const day = dayLabel(new Date(e.created_at), calendar)
    const last = groups[groups.length - 1]
    if (last?.day === day) last.items.push(e)
    else groups.push({ day, items: [e] })
  }

  async function handleExport() {
    setExporting(true)
    // Export omits the list limit; with no filters this downloads the full audit log.
    const { limit: _limit, ...exportQuery } = query
    const { error } = await downloadAuditCsv(exportQuery)
    setExporting(false)
    if (error) notify.error(error)
    else notify.success(hasFilters ? 'Filtered audit CSV downloaded' : 'Audit CSV downloaded')
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageHeader title="Audit log" count={loading ? undefined : events.length} />
        <Button
          onClick={() => void handleExport()}
          loading={exporting}
          className="h-11 shrink-0"
          title={hasFilters ? 'Download CSV for the current filters' : 'Download the full audit CSV'}
        >
          <Download size={16} />
          Export CSV
        </Button>
      </div>

      <section className="overflow-hidden rounded-[1.75rem] bg-white">
        <div className="border-b border-black/[0.06] px-4 py-4 sm:px-6">
          <div className="flex flex-nowrap items-center gap-2 overflow-x-auto pb-0.5">
            <MarqueeSearchInput
              value={search}
              onValueChange={(value) => patchParams({ search: value })}
              hint="Search people, purchase names, requests, or descriptions…"
              className="w-[11rem]"
            />
            <CustomSelect
              ariaLabel="Role"
              value={role}
              onChange={(value) => patchParams({ role: value })}
              options={[...ROLE_OPTIONS]}
              className="w-auto max-w-[9.5rem] shrink-0"
              buttonClassName="h-11 !w-auto max-w-[9.5rem] !rounded-full !px-3 !py-0"
              menuClassName="!w-max min-w-[11rem]"
            />
            <CustomSelect
              ariaLabel="Action"
              value={action}
              onChange={(value) => patchParams({ action: value })}
              options={ACTION_OPTIONS}
              className="w-auto max-w-[9.5rem] shrink-0"
              buttonClassName="h-11 !w-auto max-w-[9.5rem] !rounded-full !px-3 !py-0"
              menuClassName="!w-max min-w-[12rem]"
            />
            <CustomSelect
              ariaLabel="Type"
              value={entityType}
              onChange={(value) => patchParams({ entity_type: value, entity_id: value ? entityId : '' })}
              options={[...TYPE_OPTIONS]}
              className="w-auto max-w-[7.5rem] shrink-0"
              buttonClassName="h-11 !w-auto max-w-[7.5rem] !rounded-full !px-3 !py-0"
              menuClassName="!w-max min-w-[8.5rem]"
            />
            <CalendarDateField
              value={sinceDate}
              optional
              placeholder="Start"
              showSwitch={false}
              showHint={false}
              className="w-[8.75rem] shrink-0"
              inputClassName="field h-11 !w-full !bg-[var(--canvas)] !py-0 !text-sm"
              onChange={(next) =>
                patchParams({
                  since: next ? startOfDay(new Date(`${next}T00:00:00`)).toISOString() : '',
                })
              }
            />
            <CalendarDateField
              value={untilDate}
              optional
              placeholder="End"
              showSwitch={false}
              showHint={false}
              className="w-[8.75rem] shrink-0"
              inputClassName="field h-11 !w-full !bg-[var(--canvas)] !py-0 !text-sm"
              onChange={(next) =>
                patchParams({
                  until: next ? endOfDay(new Date(`${next}T00:00:00`)).toISOString() : '',
                })
              }
            />
            <div className="shrink-0">
              <CalendarSystemSwitch calendar={calendar} onChange={setCalendar} />
            </div>
          </div>
          {hasFilters ? (
            <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-500">
              {entityId ? <span>Showing one record’s full history.</span> : <span>Filters applied.</span>}
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1 font-semibold text-[var(--ink)] underline-offset-2 hover:underline"
              >
                <X size={12} />
                Clear filters
              </button>
            </div>
          ) : null}
        </div>

        {loading && <p className="px-6 py-16 text-center text-sm text-slate-500">Loading activity…</p>}

        {!loading && events.length === 0 && (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--canvas)] text-slate-400">
              <History size={24} />
            </span>
            <p className="text-lg font-bold text-[var(--ink)]">No matching activity</p>
            <p className="max-w-sm text-sm text-slate-500">Try clearing filters or widening the date range.</p>
          </div>
        )}

        {!loading &&
          groups.map((g) => (
            <div key={g.day}>
              <div className="sticky top-0 z-[1] border-y border-black/[0.04] bg-[var(--canvas)]/90 px-4 py-2.5 backdrop-blur-sm sm:px-6">
                <h2 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{g.day}</h2>
              </div>
              <ul>
                {g.items.map((e) => {
                  const k = kindFor(e.action)
                  const amount = amountOf(e)
                  const subject = subjectOf(e)
                  return (
                    <li
                      key={e.id}
                      className="grid grid-cols-1 gap-3 border-b border-black/[0.05] px-4 py-4 last:border-b-0 sm:grid-cols-[7.5rem_minmax(0,1fr)_auto] sm:items-start sm:gap-5 sm:px-6"
                    >
                      <time className="pt-0.5 text-sm text-slate-500 tabular-nums">{format(new Date(e.created_at), 'h:mm a')}</time>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="rounded-md px-2 py-0.5 text-[11px] font-bold tracking-wide uppercase" style={{ background: k.bg, color: k.fg }}>
                            {k.label}
                          </span>
                          {subject.to ? (
                            <Link to={subject.to} className="text-sm font-semibold text-[var(--ink)] underline-offset-2 hover:underline">
                              {subject.label}
                            </Link>
                          ) : (
                            <span className="text-sm font-medium text-slate-500">{subject.label}</span>
                          )}
                          {amount != null ? <span className="text-sm font-semibold text-[var(--ink)]">{formatCurrency(amount)}</span> : null}
                        </div>
                        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{e.description}</p>
                        {(e.waiting_time || e.total_time) && (
                          <p className="mt-1.5 text-xs text-slate-500">
                            {e.waiting_time ? <span>Waiting time · {e.waiting_time}</span> : null}
                            {e.waiting_time && e.total_time ? <span className="mx-1.5 text-slate-300">·</span> : null}
                            {e.total_time ? <span>Total time · {e.total_time}</span> : null}
                          </p>
                        )}
                        {(e.entity_type === 'purchase_request' || e.entity_type === 'labor_request') && (
                          <button
                            type="button"
                            className="mt-2 text-xs font-semibold text-[var(--ink-soft)] underline-offset-2 hover:text-[var(--ink)] hover:underline"
                            onClick={() =>
                              patchParams({
                                entity_type: e.entity_type,
                                entity_id: e.entity_id,
                              })
                            }
                          >
                            View full history
                          </button>
                        )}
                      </div>

                      <div className="flex min-w-0 items-center gap-2.5 sm:justify-end">
                        <Avatar
                          initials={e.actor?.avatar_initials ?? 'SY'}
                          size={28}
                          index={e.actor?.full_name.length}
                          src={e.actor?.avatar_url}
                        />
                        <div className="min-w-0 max-w-[11rem]">
                          <p className="truncate text-sm font-medium text-[var(--ink)]">{e.actor?.full_name ?? 'System'}</p>
                          {e.actor?.role ? (
                            <p className="truncate text-xs text-slate-500">{ROLE_LABELS[e.actor.role] ?? e.actor.role}</p>
                          ) : null}
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
      </section>
    </div>
  )
}
