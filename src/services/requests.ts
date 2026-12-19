import { backend, type ItemInput, type ItemReceiptInput, type PurchaseCountFilter, type PurchaseDashboard, type PurchaseListPage, type PurchaseListQuery, type PurchaseListSummary, type RequestInput } from '@/api'
import { cachedQuery, invalidateQueries, peekQuery, queryKey, writeQuery } from '@/lib/queryCache'
import type { Department, PurchaseDuplicate, PurchaseRequest, SupplierSuggestion } from '@/types'

export type { ItemInput, RequestInput } from '@/api'

// Fired after a purchase request is created or edited so open pages can reload
export const PURCHASE_SAVED_EVENT = 'purchase-request-saved'

const EMPTY_PAGE: PurchaseListPage = { count: 0, next: null, previous: null, results: [] }

export function announcePurchaseSaved(id: string) {
  invalidateQueries('purchase')
  invalidateQueries('audit')
  window.dispatchEvent(new CustomEvent(PURCHASE_SAVED_EVENT, { detail: { id } }))
}

function listKey(query: PurchaseListQuery) {
  return queryKey('purchase:list', { ordering: '-created_at', ...query })
}

function summaryKey(query: { filter?: string; search?: string; requester?: string }) {
  return queryKey('purchase:summary', query)
}

function dashboardQuery() {
  const today = new Date()
  const local = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  return { today: local, tz_offset: -today.getTimezoneOffset() }
}

function dashboardKey() {
  return queryKey('purchase:dashboard', dashboardQuery())
}

export function peekPurchaseRequestPage(query: PurchaseListQuery = {}) {
  return peekQuery<PurchaseListPage>(listKey(query))
}

export function peekPurchaseListSummary(query: { filter?: string; search?: string; requester?: string } = {}) {
  return peekQuery<PurchaseListSummary>(summaryKey(query))
}

export function peekPurchaseDashboard() {
  return peekQuery<PurchaseDashboard>(dashboardKey())
}

export function peekPurchaseRequest(id: string) {
  return peekQuery<PurchaseRequest>(`purchase:detail:${id}`)
}

export async function fetchPurchaseRequests(): Promise<PurchaseRequest[]> {
  const { data, error } = await backend.purchases.list()
  if (error) console.error('Error fetching purchase requests:', error)
  return data ?? []
}

export async function fetchPurchaseRequestPage(query: PurchaseListQuery = {}): Promise<PurchaseListPage> {
  const key = listKey(query)
  const page = await cachedQuery(key, async () => {
    const { data, error } = await backend.purchases.listPage(query)
    if (error) console.error('Error fetching purchase requests:', error)
    return data
  }, { cacheIf: (data) => data != null })
  return page ?? peekQuery<PurchaseListPage>(key) ?? EMPTY_PAGE
}

export async function fetchPurchaseListSummary(query: { filter?: string; search?: string; requester?: string } = {}): Promise<PurchaseListSummary | null> {
  const key = summaryKey(query)
  const summary = await cachedQuery(key, async () => {
    const { data, error } = await backend.purchases.summary(query)
    if (error) console.error('Error fetching purchase request summary:', error)
    return data
  }, { cacheIf: (data) => data != null })
  return summary ?? peekQuery<PurchaseListSummary>(key) ?? null
}

export async function fetchPurchaseDashboard(): Promise<PurchaseDashboard | null> {
  const key = dashboardKey()
  const dashboard = await cachedQuery(key, async () => {
    const { data, error } = await backend.purchases.dashboard(dashboardQuery())
    if (error) console.error('Error fetching purchase dashboard:', error)
    return data
  }, { cacheIf: (data) => data != null })
  return dashboard ?? peekQuery<PurchaseDashboard>(key) ?? null
}

/** Expected when Finance or a Project Manager opens a draft or a request they just sent back */
const EXPECTED_UNAVAILABLE = new Set(['not_found', 'sent_back', 'with_requester'])

export type PurchaseUnavailable = 'sent_back' | 'with_requester' | 'missing'

export async function fetchPurchaseRequestById(id: string): Promise<PurchaseRequest | null> {
  const { data } = await loadPurchaseRequest(id)
  return data
}

/** Same as get-by-id, but keeps the reason so the detail page can explain send-back */
export async function loadPurchaseRequest(
  id: string,
): Promise<{ data: PurchaseRequest | null; unavailable: PurchaseUnavailable | null; message: string | null }> {
  const key = `purchase:detail:${id}`
  try {
    const data = await cachedQuery(key, async () => {
      const response = await backend.purchases.get(id)
      if (response.data) return response.data
      throw response.error ?? { message: 'Request not found', code: 'not_found' }
    }, { cacheIf: (request) => request != null })
    return { data, unavailable: null, message: null }
  } catch (caught) {
    const error = caught as { message?: string; code?: string }
    const stale = peekQuery<PurchaseRequest>(key)
    if (stale && error.code === 'network') return { data: stale, unavailable: null, message: null }
    if (error?.code === 'sent_back') return { data: null, unavailable: 'sent_back', message: error.message ?? null }
    if (error?.code === 'with_requester') return { data: null, unavailable: 'with_requester', message: error.message ?? null }
    if (error && !EXPECTED_UNAVAILABLE.has(error.code ?? '')) {
      console.error(`Error fetching request ${id}:`, error)
    }
    return { data: null, unavailable: 'missing', message: error?.message ?? null }
  }
}

export function rememberPurchaseRequest(request: PurchaseRequest) {
  writeQuery(`purchase:detail:${request.id}`, request)
}

export async function countPurchaseRequests(filter: PurchaseCountFilter): Promise<number> {
  const { data } = await backend.purchases.count(filter)
  return data ?? 0
}

export async function fetchPurchaseDuplicates(
  items: { project_id: string; name: string }[],
  excludeRequestId?: string,
): Promise<{ data: PurchaseDuplicate[]; error: string | null }> {
  const { data, error } = await backend.purchases.checkDuplicates(items, excludeRequestId)
  return { data: data ?? [], error: error?.message ?? null }
}

export function fetchProjects(activeOnly = true) {
  return backend.projects.list({ activeOnly })
}

/** Autocomplete aid only: failures are silent (logged) and yield no suggestions */
export async function fetchSupplierSuggestions(query: string): Promise<SupplierSuggestion[]> {
  const { data, error } = await backend.purchases.supplierSuggestions(query)
  if (error) console.error('Error fetching supplier suggestions:', error)
  return data ?? []
}

/** Empty when the table is missing or unseeded; callers fall back to free text */
export async function fetchDepartments(): Promise<Department[]> {
  const { data } = await backend.departments.list({ activeOnly: true })
  return data ?? []
}

// ── Create / edit ────────────────────────────────────────────────────────────

type Result = { error: string | null }

/** Always a draft for the signed-in user; request_number comes from the server */
export async function createPurchaseRequest(input: RequestInput): Promise<{ id: string | null; error: string | null }> {
  const { data, error } = await backend.purchases.create(input)
  return { id: data?.id ?? null, error: error?.message ?? null }
}

/** Only the requester's own draft / proforma_received requests can be edited; status is never touched here */
export async function updatePurchaseRequest(id: string, input: RequestInput): Promise<Result> {
  const { error } = await backend.purchases.update(id, input)
  return { error: error?.message ?? null }
}

export async function replaceItems(requestId: string, items: ItemInput[]): Promise<Result> {
  const { error } = await backend.purchases.replaceItems(requestId, items)
  return { error: error?.message ?? null }
}

export async function updateReceivedItems(requestId: string, items: ItemReceiptInput[]): Promise<Result> {
  const { error } = await backend.purchases.updateReceivedItems(requestId, items)
  return { error: error?.message ?? null }
}

/** Requesters can delete their own drafts; items and attachments go with them */
export async function deletePurchaseRequest(id: string): Promise<Result> {
  const { error } = await backend.purchases.remove(id)
  return { error: error?.message ?? null }
}
