import { API_BASE_URL, backend } from '@/api'
import { getAccessToken } from '@/api/http'
import { setLiveConnected } from '@/lib/liveState'
import type { AppNotification, ChatMessage } from '@/types'

export type LiveEvent =
  | { type: 'notification'; notification: AppNotification }
  | { type: 'chat.message'; message: ChatMessage }
  | { type: 'chat.read'; reader_id: string; sender_id: string; read_at: string; message_id?: string }
  | { type: 'purchase'; id: string }

export const LIVE_EVENT = 'archops:live'
export const LIVE_STATE_EVENT = 'archops:live-state'

let stopCurrent: (() => void) | null = null

export { isLiveConnected } from '@/lib/liveState'

function setConnected(next: boolean) {
  setLiveConnected(next)
  window.dispatchEvent(new CustomEvent(LIVE_STATE_EVENT, { detail: { connected: next } }))
}

function emit(event: LiveEvent) {
  window.dispatchEvent(new CustomEvent(LIVE_EVENT, { detail: event }))
}

function parseBlock(block: string): LiveEvent | null {
  const data = block
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .join('')
  if (!data) return null
  try {
    return JSON.parse(data) as LiveEvent
  } catch {
    return null
  }
}

/** Opens the signed-in live stream. Falls back to the existing polls if it drops. */
export function startLiveConnection() {
  stopLiveConnection()
  let stopped = false
  let retry = 1000
  let timer = 0
  const abort = new AbortController()

  async function connect() {
    if (stopped) return
    try {
      await backend.auth.me()
      const token = getAccessToken()
      if (!token || stopped) throw new Error('live unavailable')
      const response = await fetch(`${API_BASE_URL}/live/`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
        signal: abort.signal,
      })
      if (!response.ok || !response.body) throw new Error('live unavailable')
      setConnected(true)
      retry = 1000
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      while (!stopped) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const parts = buffer.split('\n\n')
        buffer = parts.pop() ?? ''
        for (const part of parts) {
          const event = parseBlock(part)
          if (event?.type) emit(event)
        }
      }
    } catch {
      // Reconnect below unless the session ended.
    }
    setConnected(false)
    if (!stopped) {
      timer = window.setTimeout(() => {
        void connect()
      }, retry)
      retry = Math.min(retry * 2, 15000)
    }
  }

  void connect()
  stopCurrent = () => {
    stopped = true
    window.clearTimeout(timer)
    abort.abort()
    setConnected(false)
  }
}

export function stopLiveConnection() {
  stopCurrent?.()
  stopCurrent = null
}

export function onLiveEvent(handler: (event: LiveEvent) => void) {
  function listener(event: Event) {
    handler((event as CustomEvent<LiveEvent>).detail)
  }
  window.addEventListener(LIVE_EVENT, listener)
  return () => window.removeEventListener(LIVE_EVENT, listener)
}

export function onLiveState(handler: (connected: boolean) => void) {
  function listener(event: Event) {
    handler(Boolean((event as CustomEvent<{ connected: boolean }>).detail?.connected))
  }
  window.addEventListener(LIVE_STATE_EVENT, listener)
  return () => window.removeEventListener(LIVE_STATE_EVENT, listener)
}
