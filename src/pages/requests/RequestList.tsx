import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { differenceInCalendarDays } from 'date-fns'
import { ChevronRight, Inbox, Plus, Search, X } from 'lucide-react'
import { backend } from '@/api'
import type { PurchaseListQuery, PurchaseListSummary } from '@/api'
import { useAuth } from '@/context/AuthContext'
import { purchaseRequestTotalTime } from '@/lib/approvalTimeline'
import { canCreatePurchaseRequest } from '@/lib/workflow'
import { useT } from '@/lib/i18n'
import { isLiveConnected, onLiveEvent, onLiveState } from '@/lib/live'
import { notify } from '@/lib/notify'
import { invalidateQueries } from '@/lib/queryCache'
import {
  fetchPurchaseListSummary,
  fetchPurchaseRequestPage,
  peekPurchaseListSummary,
  peekPurchaseRequestPage,
  PURCHASE_SAVED_EVENT,
} from '@/services/requests'
import { RemindReviewersControl, canShowRemindControl } from '@/components/requests/RemindReviewersControl'
import { ViewReceiptChecks } from '@/components/requests/ViewReceiptChecks'
import { Avatar, PageHeader, StatusBadge } from '@/components/ui'
import type { PurchaseRequest } from '@/types'
import { useCalendarPreference } from '@/hooks/useCalendarPreference'
import { formatCurrency, formatDueLabel, projectLabel } from '@/utils'

const PAGE_SIZE = 30

const FILTERS: { key: string; label: string; status?: string; waiting?: 'me'; mine?: boolean }[] = [
  { key: 'all', label: 'All' },
  { key: 'waiting_on_me', label: 'Waiting on me', waiting: 'me' },
  { key: 'mine', label: 'My requests', mine: true },
  { key: 'drafts', label: 'Drafts', status: 'draft,proforma_received' },
  { key: 'review', label: 'In review', status: 'awaiting_pm,awaiting_finance' },
  { key: 'awaiting_pm', label: 'Project Manager', status: 'awaiting_pm' },
  { key: 'awaiting_finance', label: 'Finance', status: 'awaiting_finance' },
  { key: 'approved', label: 'Approved', status: 'approved' },
  { key: 'done', label: 'Delivery & completed', status: 'purchased,partially_received,completed' },
  { key: 'rejected', label: 'Rejected', status: 'rejected' },
]

function dueText(r: PurchaseRequest, calendar: 'ethiopian' | 'gregorian') {
  if (!r.required_date) return null
  const diff = differenceInCalendarDays(new Date(`${r.required_date}T00:00`), new Date())
  const open = !['approved', 'purchased', 'completed', 'rejected'].includes(r.status)
  if (open && diff < 0) return { text: `Overdue ${-diff}d`, late: true }
  return { text: formatDueLabel(r.required_date, calendar), late: false }
}

function listQuery(
  role: string | undefined,
  filter: (typeof FILTERS)[number],
  search: string,
  page: number,
): PurchaseListQuery {
  return {
    page,
    page_size: PAGE_SIZE,
    search: search || undefined,
    status: filter.status,
    waiting: filter.waiting,
    requester: filter.mine || role === 'site_engineer' ? 'me' : undefined,
  }
}

export function RequestList() {
  const { profile } = useAuth()
  const { calendar } = useCalendarPreference()
  const t = useT()
  const [searchParams, setSearchParams] = useSearchParams()
  const search = searchParams.get('q') ?? ''
  const filterKey = searchParams.get('status') ?? 'all'
  const isShopkeeper = profile?.role === 'shopkeeper'
  const visibleFilters = isShopkeeper
    ? FILTERS.filter((f) => ['all', 'waiting_on_me', 'mine', 'done'].includes(f.key))
    : FILTERS
  const filter = visibleFilters.find((f) => f.key === filterKey) ?? visibleFilters[0]
  const initialQuery = profile ? listQuery(profile.role, filter, search, 1) : null
  const initialPage = initialQuery ? peekPurchaseRequestPage(initialQuery) : undefined
  const initialSummary = profile
    ? peekPurchaseListSummary({
        filter: filter.key,
        search: search || undefined,
        requester: profile.role === 'site_engineer' ? 'me' : undefined,
      })
    : undefined
  const [requests, setRequests] = useState<PurchaseRequest[]>(initialPage?.results ?? [])
  const [summary, setSummary] = useState<PurchaseListSummary | null>(initialSummary ?? null)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(Boolean(initialPage?.next))
  const [loading, setLoading] = useState(!initialPage)
  const [loadingMore, setLoadingMore] = useState(false)
  const [remindBusyId, setRemindBusyId] = useState<string | null>(null)
  // Search and status live in the URL so the topbar search and sidebar card can drive them

  async function sendReminder(requestId: string) {
    if (remindBusyId) return
    setRemindBusyId(requestId)
    setRequests((rows) =>
      rows.map((row) =>
        row.id === requestId && row.remind_status
          ? { ...row, remind_status: { ...row.remind_status, can_remind: false } }
          : row,
      ),
    )
    const { data, error } = await backend.purchases.remind(requestId)
    setRemindBusyId(null)
    if (error || !data) {
      setRequests((rows) =>
        rows.map((row) =>
          row.id === requestId && row.remind_status
            ? { ...row, remind_status: { ...row.remind_status, can_remind: true } }
            : row,
        ),
      )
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

  const canCreateRequest = canCreatePurchaseRequest(profile?.role)

  useEffect(() => {
    if (!profile) return
    const role = profile.role
    let alive = true
    async function load(nextPage: number, append: boolean) {
      const query = listQuery(role, filter, search, nextPage)
      const summaryQuery = {
        filter: filter.key,
        search: search || undefined,
        requester: role === 'site_engineer' ? 'me' : undefined,
      }
      if (!append) {
        const cachedPage = peekPurchaseRequestPage(query)
        const cachedSummary = peekPurchaseListSummary(summaryQuery)
        if (cachedPage) {
          setRequests(cachedPage.results)
          setHasMore(Boolean(cachedPage.next))
          setPage(1)
          setLoading(false)
        } else setLoading(true)
        if (cachedSummary) setSummary(cachedSummary)
      } else setLoadingMore(true)
      const [pageData, nextSummary] = await Promise.all([
        fetchPurchaseRequestPage(query),
        append ? Promise.resolve(null) : fetchPurchaseListSummary(summaryQuery),
      ])
      if (!alive) return
      setRequests((rows) => (append ? [...rows, ...pageData.results] : pageData.results))
      setHasMore(Boolean(pageData.next))
      setPage(nextPage)
      if (nextSummary) setSummary(nextSummary)
      setLoading(false)
      setLoadingMore(false)
    }
    void load(1, false)
    function reload() {
      void load(1, false)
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
      alive = false
      window.removeEventListener(PURCHASE_SAVED_EVENT, reload)
      window.clearInterval(timer)
      stopLive()
      stopState()
    }
  }, [profile, filter.key, search])

  async function loadMore() {
    if (!profile || loadingMore || !hasMore) return
    setLoadingMore(true)
    const pageData = await fetchPurchaseRequestPage(listQuery(profile.role, filter, search, page + 1))
    setRequests((rows) => [...rows, ...pageData.results])
    setHasMore(Boolean(pageData.next))
    setPage((current) => current + 1)
    setLoadingMore(false)
  }

  const filtered = requests
  const countFor = (key: string) => summary?.counts[key] ?? 0
  const total = summary?.estimated_total ?? 0
  const filteredCount = summary?.filtered_count ?? filtered.length

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('Purchase requests')}
        count={filteredCount}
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
            ? `${summary?.purchased_count ?? 0} in progress · ${summary?.completed_count ?? 0} delivered`
            : `${formatCurrency(Math.round(total))} estimated across ${filteredCount} request${filteredCount === 1 ? '' : 's'}`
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
              <span className="text-xs opacity-60">{countFor(f.key)}</span>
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
          {!loading && filtered.map((r) => {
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
        {hasMore && !loading && (
          <div className="border-t border-black/[0.06] px-6 py-4 text-center">
            <button
              type="button"
              onClick={() => void loadMore()}
              disabled={loadingMore}
              className="focus-ring rounded-full bg-[var(--canvas)] px-5 py-2 text-sm font-semibold text-[var(--ink)] disabled:opacity-60"
            >
              {loadingMore ? t('Loading requests…') : 'Show more'}
            </button>
          </div>
        )}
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
