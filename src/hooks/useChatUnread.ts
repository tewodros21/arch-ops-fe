import { useEffect, useState } from 'react'
import { backend } from '@/api'
import { isLiveConnected, onLiveEvent, onLiveState } from '@/lib/live'

const POLL_MS = 15_000

/** Fired after the user reads a conversation, so the badge updates right away */
export const CHAT_CHANGED_EVENT = 'archops:chat-changed'

export function notifyChatChanged(change?: { unread?: number; subtract?: number }) {
  window.dispatchEvent(new CustomEvent(CHAT_CHANGED_EVENT, { detail: change ?? {} }))
}

/** Unread personal messages for the signed-in user, polled while the tab is visible */
export function useChatUnread(userId: string | undefined) {
  const [count, setCount] = useState(0)

  useEffect(() => {
    if (!userId) return
    let active = true

    async function load() {
      if (document.hidden) return
      const { data } = await backend.chat.unreadCount()
      if (active && data) setCount(data.count)
    }

    function onChanged(event: Event) {
      const detail = (event as CustomEvent<{ unread?: number; subtract?: number }>).detail
      if (typeof detail?.unread === 'number') setCount(detail.unread)
      else if (typeof detail?.subtract === 'number') setCount((count) => Math.max(0, count - detail.subtract!))
      else void load()
    }

    void load()
    const timer = window.setInterval(() => {
      if (!isLiveConnected()) void load()
    }, POLL_MS)
    const stopLive = onLiveEvent((event) => {
      if (event.type === 'chat.message' || event.type === 'chat.read') void load()
    })
    const stopState = onLiveState((connected) => {
      if (connected) void load()
    })
    window.addEventListener(CHAT_CHANGED_EVENT, onChanged)
    document.addEventListener('visibilitychange', load)
    return () => {
      active = false
      window.clearInterval(timer)
      stopLive()
      stopState()
      window.removeEventListener(CHAT_CHANGED_EVENT, onChanged)
      document.removeEventListener('visibilitychange', load)
    }
  }, [userId])

  return userId ? count : 0
}
