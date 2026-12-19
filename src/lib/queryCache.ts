/** In-memory reads shared across page remounts. Cleared on sign-out. */
const FRESH_MS = 30_000

type Slot = {
  value?: unknown
  at: number
  pending?: Promise<unknown>
}

const slots = new Map<string, Slot>()

export function queryKey(prefix: string, query: Record<string, unknown> = {}) {
  const entries = Object.entries(query)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .sort(([left], [right]) => left.localeCompare(right))
  return `${prefix}:${JSON.stringify(entries)}`
}

export function peekQuery<T>(key: string): T | undefined {
  return slots.get(key)?.value as T | undefined
}

export function writeQuery<T>(key: string, value: T) {
  slots.set(key, { value, at: Date.now() })
}

export function invalidateQueries(prefix: string) {
  for (const key of [...slots.keys()]) {
    if (key === prefix || key.startsWith(`${prefix}:`)) slots.delete(key)
  }
}

export function clearQueries() {
  slots.clear()
}

export async function cachedQuery<T>(
  key: string,
  loader: () => Promise<T>,
  opts: { freshMs?: number; force?: boolean; keepStale?: boolean; cacheIf?: (value: T) => boolean } = {},
): Promise<T> {
  const freshMs = opts.freshMs ?? FRESH_MS
  const slot = slots.get(key)
  if (!opts.force && slot?.value !== undefined && Date.now() - slot.at < freshMs) {
    return slot.value as T
  }
  if (slot?.pending) return slot.pending as Promise<T>

  const pending = loader().then((value) => {
    const current = slots.get(key)
    if (current?.pending !== pending) return value
    if (!opts.cacheIf || opts.cacheIf(value)) slots.set(key, { value, at: Date.now() })
    else if (opts.keepStale !== false && slot?.value !== undefined) slots.set(key, { value: slot.value, at: slot.at })
    else slots.delete(key)
    return value
  }).catch((error: unknown) => {
    const current = slots.get(key)
    if (current?.pending === pending) {
      if (slot?.value !== undefined) slots.set(key, { value: slot.value, at: slot.at })
      else slots.delete(key)
    }
    throw error
  })

  slots.set(key, { value: slot?.value, at: slot?.at ?? 0, pending })
  return pending
}
