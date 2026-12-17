import { useEffect, useState } from 'react'
import { backend } from '@/api'

const POLL_MS = 15_000

/** Fired after the user reads a conversation, so the badge updates right away */
export const CHAT_CHANGED_EVENT = 'archops:chat-changed'

export function notifyChatChanged() {
  window.dispatchEvent(new Event(CHAT_CHANGED_EVENT))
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

    void load()
    const timer = window.setInterval(load, POLL_MS)
    window.addEventListener(CHAT_CHANGED_EVENT, load)
    document.addEventListener('visibilitychange', load)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener(CHAT_CHANGED_EVENT, load)
      document.removeEventListener('visibilitychange', load)
    }
  }, [userId])

  return userId ? count : 0
}
