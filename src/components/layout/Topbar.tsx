import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Bell, SlidersHorizontal } from 'lucide-react'
import { MarqueeSearchInput } from '@/components/ui'
import { STATUS_LABELS } from '@/constants/status'
import { useAuth } from '@/context/AuthContext'
import { useNotifications } from '@/hooks/useNotifications'
import { EDITABLE_STATUSES } from '@/lib/workflow'
import { notify } from '@/lib/notify'
import { fetchPurchaseRequests, PURCHASE_SAVED_EVENT } from '@/services/requests'
import type { PurchaseRequest } from '@/types'
import { createActionFor } from './nav'
import { NotificationsPanel } from './NotificationsPanel'

function projectsOf(request: PurchaseRequest) {
  return request.projects ?? (request.project ? [request.project] : [])
}

function matchesQuery(request: PurchaseRequest, q: string) {
  if (!q) return false
  if (request.title.toLowerCase().includes(q)) return true
  if (request.request_number.toLowerCase().includes(q)) return true
  return projectsOf(request).some(
    (project) => project.name.toLowerCase().includes(q) || project.code.toLowerCase().includes(q),
  )
}

// On phones the menu and create action live in the bottom bar instead
export function Topbar() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [requests, setRequests] = useState<PurchaseRequest[]>([])
  const [notifOpen, setNotifOpen] = useState(false)
  const rootRef = useRef<HTMLFormElement>(null)
  // A quiet heads-up when something new lands while the panel is closed
  const { items, unread, markRead, markAllRead, dismiss } = useNotifications(profile?.id, (n) => {
    if (!notifOpen) notify.info(n.title)
  })

  useEffect(() => {
    let alive = true
    async function load() {
      const rows = await fetchPurchaseRequests()
      if (alive) setRequests(rows)
    }
    void load()
    window.addEventListener(PURCHASE_SAVED_EVENT, load)
    return () => {
      alive = false
      window.removeEventListener(PURCHASE_SAVED_EVENT, load)
    }
  }, [])

  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [])

  const suggestions = useMemo(() => {
    if (!profile) return []
    const q = query.trim().toLowerCase()
    if (q.length < 1) return []

    const scoped = requests.filter((request) => {
      if (profile.role === 'shopkeeper') {
        return ['purchased', 'partially_received', 'completed'].includes(request.status)
      }
      const mine = request.requester_id === profile.id
      if (profile.role === 'site_engineer') return mine
      if (EDITABLE_STATUSES.includes(request.status)) return mine || profile.role === 'admin'
      return true
    })

    return scoped.filter((request) => matchesQuery(request, q)).slice(0, 8)
  }, [profile, query, requests])

  useEffect(() => {
    setActive(0)
  }, [query])

  if (!profile) return null
  const create = createActionFor(pathname, profile.role)
  const showSuggestions = open && query.trim().length > 0

  function goToRequest(request: PurchaseRequest) {
    setQuery('')
    setOpen(false)
    navigate(`/requests/${request.id}`)
  }

  function handleSearch(e: FormEvent) {
    e.preventDefault()
    if (suggestions[active]) {
      goToRequest(suggestions[active])
      return
    }
    const q = query.trim()
    setOpen(false)
    navigate(q ? `/requests?q=${encodeURIComponent(q)}` : '/requests')
  }

  function onQueryChange(value: string) {
    setQuery(value)
    setOpen(true)
  }

  return (
    <header className="sticky top-4 z-20 mb-5 flex items-center gap-2 sm:gap-3">
      <form
        ref={rootRef}
        onSubmit={handleSearch}
        className="relative flex h-12 min-w-0 flex-1 items-center gap-2 rounded-full border border-[var(--card-border)] bg-white py-0 pr-3 pl-0 sm:h-14 shadow-[0_1px_2px_rgba(24,20,18,0.03)]"
      >
        <MarqueeSearchInput
          value={query}
          onValueChange={onQueryChange}
          hint="Search requests, projects or request numbers…"
          variant="bare"
          marquee={false}
          className="min-w-0 flex-1 self-stretch"
          autoComplete="off"
          role="combobox"
          aria-expanded={showSuggestions}
          aria-controls="topbar-request-suggestions"
          aria-autocomplete="list"
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (!showSuggestions || suggestions.length === 0) return
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              setActive((index) => (index + 1) % suggestions.length)
            } else if (event.key === 'ArrowUp') {
              event.preventDefault()
              setActive((index) => (index - 1 + suggestions.length) % suggestions.length)
            } else if (event.key === 'Escape') {
              setOpen(false)
            }
          }}
        />
        <Link to="/requests" title="Filters" className="focus-ring shrink-0 rounded-full p-1.5 text-[var(--ink-soft)] hover:bg-black/[0.04]">
          <SlidersHorizontal size={18} strokeWidth={1.75} />
        </Link>

        {showSuggestions ? (
          <div
            id="topbar-request-suggestions"
            role="listbox"
            className="absolute top-[calc(100%+0.5rem)] left-0 right-0 z-30 overflow-hidden rounded-2xl border border-black/10 bg-white p-1.5 shadow-[0_16px_36px_rgba(24,20,18,0.14)]"
          >
            {suggestions.length === 0 ? (
              <p className="px-3 py-3 text-sm text-slate-500">No matching purchase requests.</p>
            ) : (
              suggestions.map((request, index) => {
                const projects = projectsOf(request)
                  .map((project) => project.name)
                  .join(' · ')
                return (
                  <button
                    key={request.id}
                    type="button"
                    role="option"
                    aria-selected={index === active}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => goToRequest(request)}
                    className={
                      index === active
                        ? 'flex w-full flex-col gap-0.5 rounded-xl bg-[var(--canvas)] px-3 py-2.5 text-left'
                        : 'flex w-full flex-col gap-0.5 rounded-xl px-3 py-2.5 text-left hover:bg-[var(--canvas)]'
                    }
                  >
                    <span className="flex items-center justify-between gap-3">
                      <span className="truncate text-sm font-semibold text-[var(--ink)]">{request.request_number}</span>
                      <span className="shrink-0 text-[11px] font-semibold text-slate-500">{STATUS_LABELS[request.status]}</span>
                    </span>
                    <span className="truncate text-sm text-slate-600">{request.title}</span>
                    {projects ? <span className="truncate text-xs text-slate-400">{projects}</span> : null}
                  </button>
                )
              })
            )}
            <button
              type="submit"
              className="mt-1 w-full rounded-xl px-3 py-2 text-left text-xs font-semibold text-[var(--ink)] hover:bg-[var(--canvas)]"
            >
              See all results for “{query.trim()}”
            </button>
          </div>
        ) : null}
      </form>

      <button
        onClick={() => setNotifOpen(true)}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        className="focus-ring relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--card-border)] bg-white text-[var(--ink)] transition-colors hover:bg-[var(--canvas)] sm:h-14 sm:w-14"
      >
        <Bell size={20} strokeWidth={1.75} />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold text-white ring-2 ring-[var(--canvas)]">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {create && (
        <Link
          to={{ search: create.search }}
          aria-label={create.aria}
          className="focus-ring hidden h-14 shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--panel-dark)] px-6 text-sm font-semibold text-white transition-transform active:scale-[0.98] md:flex"
        >
          <create.icon size={18} />
          {create.label}
        </Link>
      )}
      {notifOpen && (
        <NotificationsPanel
          items={items}
          onMarkRead={markRead}
          onMarkAllRead={markAllRead}
          onDismiss={dismiss}
          onClose={() => setNotifOpen(false)}
        />
      )}
    </header>
  )
}
