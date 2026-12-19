import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import clsx from 'clsx'
import { format, isToday, isYesterday } from 'date-fns'
import { ArrowLeft, Check, CheckCheck, MessageCircle, Plus, Search, SendHorizontal, X } from 'lucide-react'
import { backend } from '@/api'
import { Avatar, PageHeader } from '@/components/ui'
import { useAuth } from '@/context/AuthContext'
import { notifyChatChanged } from '@/hooks/useChatUnread'
import { isLiveConnected, onLiveEvent, onLiveState } from '@/lib/live'
import { useCalendarPreference } from '@/hooks/useCalendarPreference'
import { notify } from '@/lib/notify'
import { fetchTeam } from '@/services'
import { ROLE_LABELS, type ChatConversation, type ChatMessage, type ChatUser } from '@/types'
import { formatDateWithEthiopian } from '@/utils'

const LIST_POLL_MS = 10_000
const THREAD_POLL_MS = 4_000
const MAX_LENGTH = 2000

export function Messages() {
  const { profile } = useAuth()
  const [params, setParams] = useSearchParams()
  const withId = params.get('with')
  const [conversations, setConversations] = useState<ChatConversation[]>([])
  const [loading, setLoading] = useState(true)
  const [people, setPeople] = useState<ChatUser[]>([])
  const [picking, setPicking] = useState(false)

  const loadConversations = useCallback(async () => {
    const { data, error } = await backend.chat.conversations()
    if (error) notify.error(`Could not load messages: ${error.message}`)
    else setConversations(data ?? [])
    setLoading(false)
  }, [])

  useEffect(() => {
    void loadConversations()
    const timer = window.setInterval(() => {
      if (!document.hidden && !isLiveConnected()) void loadConversations()
    }, LIST_POLL_MS)
    const stopLive = onLiveEvent((event) => {
      if (event.type === 'chat.message' || event.type === 'chat.read') void loadConversations()
    })
    const stopState = onLiveState((connected) => {
      if (connected) void loadConversations()
    })
    return () => {
      window.clearInterval(timer)
      stopLive()
      stopState()
    }
  }, [loadConversations])

  // Everyone the user can start a chat with
  useEffect(() => {
    let active = true
    fetchTeam().then(({ data }) => {
      if (!active || !data) return
      setPeople(
        data
          .filter((p) => p.id !== profile?.id && p.is_active)
          .map((p) => ({
            id: p.id,
            full_name: p.full_name,
            role: p.role,
            avatar_initials: p.avatar_initials,
            avatar_url: p.avatar_url,
            is_active: p.is_active,
          })),
      )
    })
    return () => {
      active = false
    }
  }, [profile?.id])

  const other = useMemo(
    () => conversations.find((c) => c.user.id === withId)?.user ?? people.find((p) => p.id === withId) ?? null,
    [conversations, people, withId],
  )

  function open(userId: string | null) {
    setPicking(false)
    setParams(userId ? { with: userId } : {}, { replace: !!withId && !!userId })
  }

  if (!profile) return null

  return (
    <div className="space-y-5">
      <PageHeader title="Messages" />

      <div className="glass flex h-[calc(100dvh-16rem)] min-h-[26rem] overflow-hidden rounded-3xl md:h-[calc(100dvh-12rem)]">
        {/* Conversation list: always on desktop, only without an open chat on phones */}
        <aside
          className={clsx(
            'flex w-full flex-col border-black/5 md:w-80 md:shrink-0 md:border-r',
            withId ? 'hidden md:flex' : 'flex',
          )}
        >
          <div className="flex items-center justify-between gap-2 p-4 pb-2">
            <p className="text-sm font-semibold text-[var(--ink)]">{picking ? 'New message' : 'Chats'}</p>
            <button
              type="button"
              onClick={() => setPicking((p) => !p)}
              className="focus-ring flex items-center gap-1.5 rounded-full bg-[var(--ink)] px-3 py-1.5 text-xs font-medium text-white"
            >
              {picking ? <X size={14} /> : <Plus size={14} />}
              {picking ? 'Cancel' : 'New'}
            </button>
          </div>
          {picking ? (
            <PeoplePicker people={people} onPick={(id) => open(id)} />
          ) : (
            <ConversationList
              conversations={conversations}
              loading={loading}
              meId={profile.id}
              activeId={withId}
              onOpen={open}
              onStart={() => setPicking(true)}
            />
          )}
        </aside>

        {/* Open chat */}
        <section className={clsx('min-w-0 flex-1 flex-col', withId ? 'flex' : 'hidden md:flex')}>
          {withId && other ? (
            <Thread key={other.id} other={other} meId={profile.id} onBack={() => open(null)} onChanged={loadConversations} />
          ) : withId && !loading && people.length > 0 ? (
            <EmptyState text="This person isn't available for chat." />
          ) : (
            <EmptyState text="Choose a chat, or start a new one." />
          )}
        </section>
      </div>
    </div>
  )
}

function ConversationList({
  conversations,
  loading,
  meId,
  activeId,
  onOpen,
  onStart,
}: {
  conversations: ChatConversation[]
  loading: boolean
  meId: string
  activeId: string | null
  onOpen: (id: string) => void
  onStart: () => void
}) {
  if (loading) return <p className="px-4 py-10 text-center text-sm text-slate-500">Loading…</p>
  if (conversations.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <MessageCircle size={28} className="text-slate-300" />
        <p className="text-sm text-slate-500">No messages yet.</p>
        <button type="button" onClick={onStart} className="focus-ring rounded-full border border-black/10 px-3 py-1.5 text-sm">
          Start a chat
        </button>
      </div>
    )
  }
  return (
    <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
      {conversations.map((c, i) => {
        const mine = c.last_message.sender_id === meId
        return (
          <li key={c.user.id}>
            <button
              type="button"
              onClick={() => onOpen(c.user.id)}
              className={clsx(
                'focus-ring flex w-full items-center gap-3 rounded-2xl px-2.5 py-2.5 text-left transition-colors',
                activeId === c.user.id ? 'bg-white' : 'hover:bg-white/60',
              )}
            >
              <Avatar initials={c.user.avatar_initials} index={i} src={c.user.avatar_url} size={42} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className={clsx('truncate text-sm text-[var(--ink)]', c.unread_count > 0 && 'font-semibold')}>{c.user.full_name}</p>
                  <span className="shrink-0 text-[11px] text-slate-400">{shortTime(c.last_message.created_at)}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className={clsx('truncate text-xs', c.unread_count > 0 ? 'text-[var(--ink)]' : 'text-slate-500')}>
                    {mine && 'You: '}
                    {c.last_message.body}
                  </p>
                  {c.unread_count > 0 && (
                    <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] px-1.5 text-[11px] font-semibold text-white">
                      {c.unread_count}
                    </span>
                  )}
                </div>
              </div>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function PeoplePicker({ people, onPick }: { people: ChatUser[]; onPick: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const shown = people.filter((p) => p.full_name.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <>
      <label className="mx-4 mb-2 flex h-10 items-center gap-2 rounded-2xl border border-black/10 bg-white px-3">
        <Search size={15} className="shrink-0 text-slate-400" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search people"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none"
        />
      </label>
      <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {shown.map((p, i) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => onPick(p.id)}
              className="focus-ring flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left hover:bg-white/60"
            >
              <Avatar initials={p.avatar_initials} index={i} src={p.avatar_url} />
              <div className="min-w-0">
                <p className="truncate text-sm text-[var(--ink)]">{p.full_name}</p>
                <p className="truncate text-xs text-slate-500">{ROLE_LABELS[p.role]}</p>
              </div>
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="px-3 py-6 text-center text-sm text-slate-500">No one found.</li>}
      </ul>
    </>
  )
}

function Thread({
  other,
  meId,
  onBack,
  onChanged,
}: {
  other: ChatUser
  meId: string
  onBack: () => void
  onChanged: () => void
}) {
  const { calendar } = useCalendarPreference()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)
  const keepOffset = useRef<number | null>(null)
  const latest = useRef<string | null>(null)
  const messagesRef = useRef(messages)
  latest.current = messages[messages.length - 1]?.created_at ?? null
  messagesRef.current = messages

  const markRead = useCallback(async () => {
    const previous = messagesRef.current
    const readAt = new Date().toISOString()
    const unreadHere = previous.filter((message) => message.sender_id === other.id && !message.read_at).length
    setMessages((list) => list.map((message) => (
      message.sender_id === other.id && !message.read_at ? { ...message, read_at: readAt } : message
    )))
    if (unreadHere) notifyChatChanged({ subtract: unreadHere })
    const { error } = await backend.chat.markRead(other.id)
    if (error) {
      setMessages(previous)
      notifyChatChanged()
      return
    }
    onChanged()
  }, [other.id, onChanged])

  function append(incoming: ChatMessage[]) {
    if (incoming.length === 0) return
    setMessages((list) => {
      const known = new Set(list.map((m) => m.id))
      return [...list, ...incoming.filter((m) => !known.has(m.id))]
    })
  }

  // First page, then poll for anything newer
  useEffect(() => {
    let active = true
    backend.chat.messages(other.id).then(({ data, error }) => {
      if (!active) return
      if (error) notify.error(`Could not load the chat: ${error.message}`)
      setMessages(data?.results ?? [])
      setHasMore(!!data?.has_more)
      setLoading(false)
      if (data?.results.some((m) => m.sender_id === other.id && !m.read_at)) void markRead()
    })

    const timer = window.setInterval(async () => {
      if (document.hidden || isLiveConnected()) return
      const after = latest.current
      const { data } = after
        ? await backend.chat.messages(other.id, { after })
        : await backend.chat.messages(other.id)
      if (!active || !data) return
      append(data.results)
      if (data.results.some((m) => m.sender_id === other.id)) void markRead()
      // Read receipts change existing rows, which `after` does not return.
      const latestPage = await backend.chat.messages(other.id)
      if (!active || !latestPage.data) return
      const reads = new Map(latestPage.data.results.map((message) => [message.id, message.read_at]))
      setMessages((list) => list.map((message) => {
        const readAt = reads.get(message.id)
        return readAt && readAt !== message.read_at ? { ...message, read_at: readAt } : message
      }))
    }, THREAD_POLL_MS)

    const stopLive = onLiveEvent((event) => {
      if (event.type === 'chat.message') {
        const message = event.message
        const mine = message.sender_id === meId && message.recipient_id === other.id
        const theirs = message.sender_id === other.id && message.recipient_id === meId
        if (!mine && !theirs) return
        if (mine) {
          setMessages((list) => {
            const withoutPending = list.filter((row) => !(row.id.startsWith('pending-') && row.body === message.body))
            return withoutPending.some((row) => row.id === message.id) ? withoutPending : [...withoutPending, message]
          })
          return
        }
        append([message])
        void markRead()
      }
      if (event.type === 'chat.read' && event.reader_id === other.id && event.sender_id === meId) {
        setMessages((list) => list.map((message) => (
          message.sender_id === meId && !message.read_at ? { ...message, read_at: event.read_at } : message
        )))
      }
    })
    const stopState = onLiveState((connected) => {
      if (!connected || !active) return
      backend.chat.messages(other.id).then(({ data }) => {
        if (!active || !data) return
        setMessages(data.results)
        setHasMore(data.has_more)
        if (data.results.some((message) => message.sender_id === other.id && !message.read_at)) void markRead()
      })
    })

    return () => {
      active = false
      window.clearInterval(timer)
      stopLive()
      stopState()
    }
  }, [other.id, markRead, meId])

  // Follow new messages when already at the bottom; keep the place when loading older ones
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    if (keepOffset.current !== null) {
      el.scrollTop = el.scrollHeight - keepOffset.current
      keepOffset.current = null
    } else if (stickToBottom.current) {
      el.scrollTop = el.scrollHeight
    }
  }, [messages])

  async function loadOlder() {
    const first = messages[0]
    if (!first || loadingOlder) return
    setLoadingOlder(true)
    const { data, error } = await backend.chat.messages(other.id, { before: first.created_at })
    setLoadingOlder(false)
    if (error || !data) {
      notify.error('Could not load earlier messages')
      return
    }
    keepOffset.current = (scroller.current?.scrollHeight ?? 0) - (scroller.current?.scrollTop ?? 0)
    setMessages((list) => [...data.results, ...list])
    setHasMore(data.has_more)
  }

  async function send(e?: FormEvent) {
    e?.preventDefault()
    const body = draft.trim()
    if (!body || sending) return
    const pending: ChatMessage = {
      id: `pending-${Date.now()}`,
      sender_id: meId,
      recipient_id: other.id,
      body,
      created_at: new Date().toISOString(),
      read_at: null,
    }
    setDraft('')
    setSending(true)
    stickToBottom.current = true
    append([pending])
    const { data, error } = await backend.chat.send(other.id, body)
    setSending(false)
    if (error || !data) {
      setMessages((list) => list.filter((message) => message.id !== pending.id))
      setDraft(body)
      notify.error(error?.message ?? 'Could not send the message')
      return
    }
    setMessages((list) => {
      const withoutPending = list.filter((message) => message.id !== pending.id)
      return withoutPending.some((message) => message.id === data.id) ? withoutPending : [...withoutPending, data]
    })
    onChanged()
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends; Shift+Enter makes a new line
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void send()
    }
  }

  const lastMine = [...messages].reverse().find((m) => m.sender_id === meId)

  return (
    <>
      <header className="flex items-center gap-3 border-b border-black/5 px-4 py-3">
        <button type="button" onClick={onBack} aria-label="Back to chats" className="focus-ring -ml-1 rounded-full p-1.5 hover:bg-white md:hidden">
          <ArrowLeft size={18} />
        </button>
        <Avatar initials={other.avatar_initials} src={other.avatar_url} size={38} />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-[var(--ink)]">{other.full_name}</p>
          <p className="truncate text-xs text-slate-500">{ROLE_LABELS[other.role]}</p>
        </div>
      </header>

      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
        className="min-h-0 flex-1 space-y-1 overflow-y-auto px-4 py-4"
      >
        {hasMore && (
          <div className="pb-2 text-center">
            <button
              type="button"
              onClick={() => void loadOlder()}
              disabled={loadingOlder}
              className="focus-ring rounded-full border border-black/10 bg-white px-3 py-1 text-xs text-slate-600 disabled:opacity-60"
            >
              {loadingOlder ? 'Loading…' : 'Load earlier messages'}
            </button>
          </div>
        )}
        {loading && <p className="py-10 text-center text-sm text-slate-500">Loading…</p>}
        {!loading && messages.length === 0 && (
          <p className="py-10 text-center text-sm text-slate-500">Say hello to {other.full_name.split(' ')[0]}.</p>
        )}
        {messages.map((m, i) => {
          const mine = m.sender_id === meId
          const day = dayKey(m.created_at)
          const newDay = i === 0 || dayKey(messages[i - 1].created_at) !== day
          return (
            <div key={m.id}>
              {newDay && (
                <p className="py-3 text-center text-[11px] font-medium text-slate-400">{dayLabel(m.created_at, calendar)}</p>
              )}
              <div className={clsx('flex', mine ? 'justify-end' : 'justify-start')}>
                <div
                  className={clsx(
                    'max-w-[80%] rounded-2xl px-3.5 py-2 text-sm whitespace-pre-wrap break-words shadow-[0_1px_2px_rgba(0,0,0,0.04)]',
                    mine ? 'rounded-br-md bg-[var(--ink)] text-white' : 'rounded-bl-md bg-white text-[var(--ink)]',
                  )}
                >
                  {m.body}
                  <span className={clsx('mt-0.5 flex items-center justify-end gap-1 text-[10px]', mine ? 'text-white/55' : 'text-slate-400')}>
                    {format(new Date(m.created_at), 'HH:mm')}
                    {mine && m.id === lastMine?.id && (m.read_at ? <CheckCheck size={12} aria-label="Seen" /> : <Check size={12} aria-label="Sent" />)}
                  </span>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {other.is_active ? (
        <form onSubmit={(e) => void send(e)} className="flex items-end gap-2 border-t border-black/5 p-3">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value.slice(0, MAX_LENGTH))}
            onKeyDown={onKeyDown}
            rows={1}
            placeholder="Write a message"
            aria-label={`Message ${other.full_name}`}
            className="field max-h-32 min-h-11 flex-1 resize-none py-2.5"
          />
          <button
            type="submit"
            disabled={!draft.trim() || sending}
            aria-label="Send"
            className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white transition-opacity disabled:opacity-40"
          >
            <SendHorizontal size={18} />
          </button>
        </form>
      ) : (
        <p className="border-t border-black/5 p-4 text-center text-sm text-slate-500">This account is inactive, so you can't reply.</p>
      )}
    </>
  )
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <MessageCircle size={32} className="text-slate-300" />
      <p className="text-sm text-slate-500">{text}</p>
    </div>
  )
}

function dayKey(iso: string) {
  return format(new Date(iso), 'yyyy-MM-dd')
}

function dayLabel(iso: string, calendar: 'ethiopian' | 'gregorian') {
  const d = new Date(iso)
  if (isToday(d)) return 'Today'
  if (isYesterday(d)) return 'Yesterday'
  return formatDateWithEthiopian(d, { weekday: 'short', month: 'short', day: 'numeric' }, calendar)
}

function shortTime(iso: string) {
  const d = new Date(iso)
  if (isToday(d)) return format(d, 'HH:mm')
  if (isYesterday(d)) return 'Yesterday'
  return format(d, 'MMM d')
}
