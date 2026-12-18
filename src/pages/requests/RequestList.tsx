import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { differenceInCalendarDays } from 'date-fns'
import { ChevronRight, Inbox, Plus, Search, X } from 'lucide-react'
import { backend } from '@/api'
import { useAuth } from '@/context/AuthContext'
import { purchaseRequestTotalTime } from '@/lib/approvalTimeline'
import { canCreatePurchaseRequest, EDITABLE_STATUSES } from '@/lib/workflow'
import { useT } from '@/lib/i18n'
import { notify } from '@/lib/notify'
import { fetchPurchaseRequests, PURCHASE_SAVED_EVENT } from '@/services/requests'
import { RemindReviewersControl, canShowRemindControl } from '@/components/requests/RemindReviewersControl'
import { ViewReceiptChecks } from '@/components/requests/ViewReceiptChecks'
import { Avatar, PageHeader, StatusBadge } from '@/components/ui'
import type { Profile, PurchaseRequest, RequestStatus } from '@/types'
import { useCalendarPreference } from '@/hooks/useCalendarPreference'
import { formatCurrency, formatDueLabel, projectLabel } from '@/utils'

type ListFilter = {
  key: string
  label: string
  /** Status chips; null = All. Omitted when match() is used instead. */
  statuses?: RequestStatus[] | null
  match?: (r: PurchaseRequest, profile: Profile) => boolean
}

/** Requests that need this person’s action (approve, finish draft, purchase, receive). */
function isWaitingOnMe(r: PurchaseRequest, profile: Profile): boolean {
  if (EDITABLE_STATUSES.includes(r.status) && r.requester_id === profile.id) return true

  if (profile.role === 'project_manager') {
    if (r.status !== 'awaiting_pm') return false
    if (profile.has_all_projects) return true
    const mine = new Set([...(profile.assigned_project_ids ?? []), ...(profile.project_ids ?? [])])
    const projects = r.project_ids ?? (r.project_id ? [r.project_id] : [])
    return projects.some((id) => mine.has(id))
  }
  if (profile.role === 'finance') {
    return r.status === 'awaiting_finance' || r.status === 'approved'
  }
  if (profile.role === 'shopkeeper') {
    return r.status === 'purchased' || r.status === 'partially_received'
  }
  if (profile.role === 'admin') {
    return r.status === 'approved'
  }
  return false
}

const FILTERS: ListFilter[] = [
  { key: 'all', label: 'All', statuses: null },
  { key: 'waiting_on_me', label: 'Waiting on me', match: isWaitingOnMe },
  { key: 'mine', label: 'My requests', match: (r, profile) => r.requester_id === profile.id },
  { key: 'drafts', label: 'Drafts', statuses: ['draft', 'proforma_received'] },
  { key: 'review', label: 'In review', statuses: ['awaiting_pm', 'awaiting_finance'] },
  { key: 'awaiting_pm', label: 'Project Manager', statuses: ['awaiting_pm'] },
  { key: 'awaiting_finance', label: 'Finance', statuses: ['awaiting_finance'] },
  { key: 'approved', label: 'Approved', statuses: ['approved'] },
  { key: 'done', label: 'Delivery & completed', statuses: ['purchased', 'partially_received', 'completed'] },
  { key: 'rejected', label: 'Rejected', statuses: ['rejected'] },
]

function dueText(r: PurchaseRequest, calendar: 'ethiopian' | 'gregorian') {
  if (!r.required_date) return null
  const diff = differenceInCalendarDays(new Date(`${r.required_date}T00:00`), new Date())
  const open = !['approved', 'purchased', 'completed', 'rejected'].includes(r.status)
  if (open && diff < 0) return { text: `Overdue ${-diff}d`, late: true }
  return { text: formatDueLabel(r.required_date, calendar), late: false }
}

export function RequestList() {
  const { profile } = useAuth()
  const { calendar } = useCalendarPreference()
  const t = useT()
  const [requests, setRequests] = useState<PurchaseRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [remindBusyId, setRemindBusyId] = useState<string | null>(null)
  // Search and status live in the URL so the topbar search and sidebar card can drive them
  const [searchParams, setSearchParams] = useSearchParams()
  const search = searchParams.get('q') ?? ''
  const filterKey = searchParams.get('status') ?? 'all'

  async function sendReminder(requestId: string) {
    if (remindBusyId) return
    setRemindBusyId(requestId)
    const { data, error } = await backend.purchases.remind(requestId)
    setRemindBusyId(null)
    if (error || !data) {
      notify.warning(error?.message || 'Could not send reminder')
      return
    }
    const nextStatus = data.request?.remind_status ?? {
      can_remind: data.can_remind,
      last_reminded_at: data.last_reminded_at,
      next_available_at: data.next_available_at,
      unavailable_reason: data.unavailable_reason ?? null,
    }
    setRequests((rows) =>
      rows.map((row) =>
        row.id === requestId
          ? { ...row, ...(data.request ?? {}), remind_status: nextStatus }
          : row,
      ),
    )
    const n = data.reminded
    notify.success(n === 1 ? 'Reminder sent' : `Reminder sent to ${n} reviewers`)
  }

  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    setSearchParams(next, { replace: true })
  }

  useEffect(() => {
    async function load() {
      setRequests(await fetchPurchaseRequests())
      setLoading(false)
    }
    load()
    // Reload when a request is created or edited from the modal over this page
    window.addEventListener(PURCHASE_SAVED_EVENT, load)
    return () => window.removeEventListener(PURCHASE_SAVED_EVENT, load)
  }, [])

  const isShopkeeper = profile?.role === 'shopkeeper'
  const canCreateRequest = canCreatePurchaseRequest(profile?.role)

  // Drafts stay private to their requester (and admins)
  const scoped = requests.filter((r) => {
    if (isShopkeeper) return ['purchased', 'partially_received', 'completed'].includes(r.status)
    const mine = r.requester_id === profile?.id
    if (profile?.role === 'site_engineer') return mine
    if (EDITABLE_STATUSES.includes(r.status)) return mine || profile?.role === 'admin'
    return true
  })
  const visibleFilters = isShopkeeper
    ? FILTERS.filter((f) => ['all', 'waiting_on_me', 'mine', 'done'].includes(f.key))
    : FILTERS
  const filter = visibleFilters.find((f) => f.key === filterKey) ?? visibleFilters[0]
  const q = search.toLowerCase()

  function matchesFilter(f: ListFilter, r: PurchaseRequest) {
    if (!profile) return false
    if (f.match) return f.match(r, profile)
    if (f.statuses == null) return true
    return f.statuses.includes(r.status)
  }

  const filtered = scoped.filter(
    (r) =>
      matchesFilter(filter, r) &&
      (!q || r.title.toLowerCase().includes(q) || r.request_number.toLowerCase().includes(q) || (r.projects ?? (r.project ? [r.project] : [])).some((p) => p.name.toLowerCase().includes(q))),
  )
  const countFor = (f: ListFilter) => scoped.filter((r) => matchesFilter(f, r)).length
  const total = filtered.reduce((sum, r) => sum + Number(r.estimated_amount ?? 0), 0)

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('Purchase requests')}
        count={filtered.length}
        actions={canCreateRequest && (
          <button
            type="button"
            onClick={() => setParam('new', 'request')}
            className="focus-ring inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[var(--panel-dark)] px-5 text-sm font-semibold text-white transition-transform active:scale-[0.98]"
          >
            <Plus size={17} />
            Add purchase request
          </button>
        )}
        subtitle={
          isShopkeeper
            ? `${filtered.filter((request) => request.status === 'purchased').length} in progress · ${filtered.filter((request) => request.status === 'completed').length} delivered`
            : `${formatCurrency(Math.round(total))} estimated across ${filtered.length} request${filtered.length === 1 ? '' : 's'}`
        }
      />

      <div className="flex flex-col gap-3">
        {/* Search comes from the topbar; show it here so it can be cleared */}
        {search && (
          <button
            onClick={() => setParam('q', null)}
            className="focus-ring inline-flex w-fit items-center gap-2 rounded-full bg-[var(--ink)] py-2 pr-3 pl-4 text-sm text-white"
          >
            <Search size={15} />
            {t('Results for “{q}”', { q: search })}
            <X size={15} className="opacity-70" />
          </button>
        )}
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {visibleFilters.map((f) => (
            <button key={f.key} className="chip focus-ring" aria-pressed={f.key === filter.key} onClick={() => setParam('status', f.key === 'all' ? null : f.key)}>
              {t(f.label)}
              <span className="text-xs opacity-60">{countFor(f)}</span>
            </button>
          ))}
        </div>
      </div>

      <section className="overflow-hidden rounded-[1.75rem] bg-white">
        <div className={`hidden gap-4 border-b border-black/[0.06] px-6 py-3.5 text-xs font-medium tracking-wide text-slate-500 uppercase lg:grid ${
          isShopkeeper
            ? 'grid-cols-[minmax(0,2.2fr)_minmax(0,1.3fr)_7rem_8.5rem_1.5rem]'
            : 'grid-cols-[minmax(0,2.2fr)_minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(5.5rem,7.5rem)_minmax(6.5rem,8rem)_minmax(7.5rem,9.5rem)_1.5rem]'
        }`}>
          <span>{t('Request')}</span>
          <span>{t('Project')}</span>
          {!isShopkeeper && <span>Requester</span>}
          <span className={isShopkeeper ? 'text-right' : 'pr-5 text-right'}>{isShopkeeper ? t('Delivery') : 'Amount'}</span>
          {!isShopkeeper && <span className="pl-4">Total time</span>}
          <span>{t('Status')}</span>
          <span />
        </div>

        {loading && <p className="px-6 py-16 text-center text-sm text-slate-500">{t('Loading requests…')}</p>}
        {!loading && filtered.length === 0 && (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--canvas)] text-slate-400">
              <Inbox size={24} />
            </span>
            <p className="text-lg font-bold text-[var(--ink)]">{t('Nothing here')}</p>
            <p className="text-sm text-slate-500">{t('No requests match this filter.')}</p>
          </div>
        )}

        <ul className="divide-y divide-black/[0.05]">
          {filtered.map((r) => {
            const due = dueText(r, calendar)
            const totalTime = isShopkeeper ? null : purchaseRequestTotalTime(r)
            const showRemind =
              !!profile &&
              canShowRemindControl(
                r.status,
                String(profile.id) === String(r.requester_id) || profile.role === 'admin',
                r.remind_status,
              )
            const statusBlock = (
              <div className="flex flex-col items-start justify-center gap-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={r.status} />
                  <RowTags r={r} />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pl-1">
                  <ViewReceiptChecks status={r.view_status} receipts={r.view_receipts} />
                  {showRemind ? (
                    <RemindReviewersControl
                      compact
                      remindStatus={r.remind_status}
                      busy={remindBusyId === r.id}
                      onRemind={() => void sendReminder(r.id)}
                    />
                  ) : null}
                </div>
              </div>
            )
            return (
              <li key={r.id}>
                <Link
                  to={`/requests/${r.id}`}
                  className={`focus-ring group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-5 py-4 transition-colors hover:bg-[var(--canvas)]/60 sm:px-6 lg:grid ${
                    isShopkeeper
                      ? 'lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1.3fr)_7rem_8.5rem_1.5rem]'
                      : 'lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(5.5rem,7.5rem)_minmax(6.5rem,8rem)_minmax(8.5rem,11rem)_1.5rem]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[var(--ink)]">{r.title}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      <span>{r.request_number}</span>
                      {due && <span className={due.late ? 'font-semibold text-[var(--accent)]' : ''}>· {due.text}</span>}
                      {totalTime && (
                        <span className="font-medium text-[var(--ink-soft)] lg:hidden">· {totalTime}</span>
                      )}
                    </p>
                  </div>
                  <p className="order-last col-span-2 truncate text-sm text-[var(--ink-soft)] lg:order-none lg:col-span-1">{projectLabel(r)}</p>
                  {!isShopkeeper && <div className="hidden min-w-0 items-center gap-2.5 lg:flex">
                    {r.requester && <Avatar initials={r.requester.avatar_initials} index={r.requester.full_name.length} size={28} src={r.requester.avatar_url} />}
                    <span className="truncate text-sm text-[var(--ink-soft)]">{r.requester?.full_name}</span>
                  </div>}
                  <p className={isShopkeeper ? 'text-right text-base font-bold text-[var(--ink)]' : 'pr-5 text-right text-base font-bold text-[var(--ink)]'}>
                    {isShopkeeper ? t('{n} items remaining', { n: (r.items ?? []).filter((item) => Number(item.quantity_remaining ?? item.quantity) > 0).length }) : formatCurrency(Number(r.estimated_amount ?? 0))}
                  </p>
                  {!isShopkeeper && (
                    <p className="hidden pl-4 tabular-nums text-sm font-semibold text-[var(--ink)] lg:block" title={totalTime ? `Total time for this request · ${totalTime}` : undefined}>
                      {totalTime ?? '—'}
                    </p>
                  )}
                  <div className="hidden lg:block">{statusBlock}</div>
                  <ChevronRight size={18} className="hidden text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--ink)] lg:block" />
                  <div className="lg:hidden">{statusBlock}</div>
                </Link>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}

function RowTags({ r }: { r: PurchaseRequest }) {
  return (
    <>
      {r.waitlist && <Tag title="On the waitlist">Waitlist</Tag>}
      {r.has_pending_transport && <Tag title="Transport request waiting for Finance">Transport</Tag>}
      {r.on_credit && !r.credit_paid_at && <Tag title="Bought on credit, supplier not paid yet">Unpaid credit</Tag>}
    </>
  )
}

function Tag({ title, children }: { title: string; children: string }) {
  return (
    <span className="rounded-full bg-[var(--sun-soft)] px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-[var(--ink)]" title={title}>
      {children}
    </span>
  )
}
