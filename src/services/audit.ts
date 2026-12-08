import { API_BASE_URL, backend, type AuditQuery } from '@/api'
import type { AuditEvent } from '@/types'

export async function fetchAuditLogs(limit = 200): Promise<AuditEvent[]> {
  return fetchAuditEvents({ limit })
}

export async function fetchAuditEvents(query: AuditQuery): Promise<AuditEvent[]> {
  const { data, error } = await backend.audit.list(query)
  if (error) console.error('Error fetching audit logs:', error)
  return data ?? []
}

export function fetchPurchaseHistory(id: string): Promise<AuditEvent[]> {
  return fetchAuditEvents({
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
  if (!access) return { error: 'Sign in again to export the audit log.' }

  const url = `${API_BASE_URL}/audit-events/export/?${auditQueryParams(query).toString()}`
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${access}` } })
    if (!res.ok) {
      return { error: `Could not export the audit log (${res.status}).` }
    }
    const blob = await res.blob()
    const href = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = href
    a.download = 'archops-audit.csv'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(href)
    return { error: null }
  } catch {
    return { error: 'Could not reach the server to export the audit log.' }
  }
}
