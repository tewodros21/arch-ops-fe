import { API_BASE_URL, backend, type AuditQuery } from '@/api'
import { cachedQuery, peekQuery, queryKey } from '@/lib/queryCache'
import type { AuditEvent } from '@/types'

function auditKey(query: AuditQuery) {
  return queryKey('audit', { ...query } as Record<string, unknown>)
}

export function peekAuditEvents(query: AuditQuery) {
  return peekQuery<AuditEvent[]>(auditKey(query))
}

export async function fetchAuditLogs(limit = 200): Promise<AuditEvent[]> {
  return fetchAuditEvents({ limit })
}

export async function fetchAuditEvents(query: AuditQuery): Promise<AuditEvent[]> {
  const key = auditKey(query)
  const rows = await cachedQuery(key, async () => {
    const { data, error } = await backend.audit.list(query)
    if (error) console.error('Error fetching audit logs:', error)
    return data
  }, { cacheIf: (data) => data != null })
  return rows ?? peekQuery<AuditEvent[]>(key) ?? []
}

export function fetchPurchaseHistory(id: string): Promise<AuditEvent[]> {
  return fetchAuditEvents({
    entity_type: 'purchase_request',
    entity_id: id,
    ascending: true,
    limit: 500,
  })
}

export function peekPurchaseHistory(id: string) {
  return peekAuditEvents({
    entity_type: 'purchase_request',
    entity_id: id,
    ascending: true,
    limit: 500,
  })
}

function auditQueryParams(query: AuditQuery): URLSearchParams {
  const params = new URLSearchParams()
  if (query.since) params.set('since', query.since)
  if (query.until) params.set('until', query.until)
  if (query.entity_type) params.set('entity_type', query.entity_type)
  if (query.entity_id) params.set('entity_id', query.entity_id)
  if (query.actor) params.set('actor', query.actor)
  if (query.role) params.set('role', query.role)
  if (query.action) params.set('action', query.action)
  if (query.search) params.set('search', query.search)
  params.set('ordering', query.ascending ? 'created_at' : '-created_at')
  return params
}

/** Downloads the CSV for the current filters using the signed-in JWT. */
export async function downloadAuditCsv(query: AuditQuery): Promise<{ error: string | null }> {
  let access: string | null = null
  try {
    access = sessionStorage.getItem('archops.access')
  } catch {
    access = null
  }
  if (!access) return { error: 'Sign in again to download the audit log' }
  const params = auditQueryParams(query)
  params.set('export', 'csv')
  try {
    const res = await fetch(`${API_BASE_URL}/audit-events/?${params}`, {
      headers: { Authorization: `Bearer ${access}` },
    })
    if (!res.ok) return { error: `Could not download the audit log (${res.status})` }
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'audit-log.csv'
    link.click()
    URL.revokeObjectURL(url)
    return { error: null }
  } catch {
    return { error: 'Could not reach the server, check your connection' }
  }
}
