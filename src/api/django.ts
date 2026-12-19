import type {
  AppNotification,
  AuditEvent,
  ChatConversation,
  ChatMessage,
  Department,
  LaborRequest,
  Profile,
  Project,
  PurchaseDuplicate,
  PurchaseRequest,
  SiteEmployee,
  SupplierSuggestion,
} from '@/types'
import { isLiveConnected } from '@/lib/liveState'
import { cachedQuery, clearQueries, invalidateQueries, peekQuery, writeQuery } from '@/lib/queryCache'
import { getRefreshToken, hasSession, http, list, onSessionChange, page, request, setSession, setTokens, type Page } from './http'
import type {
  Backend,
  ChatMessagePage,
  ItemReceiptInput,
  PurchaseDashboard,
  PurchaseListPage,
  PurchaseListSummary,
  ReceiptInput,
  Result,
  SiteEmployeeInput,
  SiteEmployeePatch,
} from './types'

// Data source for the Django REST API. JWT auth; the server enforces roles,
// the approval workflow, audit and notifications.

const NOTIFICATION_POLL_MS = 15_000
const PROFILE_FRESH_MS = 5 * 60_000
export const NOTIFICATION_CACHE_KEY = 'notifications:list'

/** Drops the response body for calls the UI only needs success / failure from */
async function done(call: Promise<Result<unknown>>): Promise<Result> {
  const { error } = await call
  return { data: null, error }
}

function forgetProfile() {
  invalidateQueries('auth:me')
}

function forgetPurchaseData() {
  invalidateQueries('purchase')
  invalidateQueries('audit')
  invalidateQueries('notifications')
}

async function afterPurchaseWrite<T>(call: Promise<Result<T>>): Promise<Result<T>> {
  const result = await call
  if (!result.error) forgetPurchaseData()
  return result
}

function loadNotifications(limit?: number) {
  return list<AppNotification>('/notifications/', { ordering: '-created_at' }, limit)
}

function cachedNotificationList() {
  return cachedQuery(NOTIFICATION_CACHE_KEY, () => loadNotifications(50), {
    freshMs: NOTIFICATION_POLL_MS,
    cacheIf: (result) => !result.error && !!result.data,
  })
}

function rememberNotifications(rows: AppNotification[]) {
  writeQuery(NOTIFICATION_CACHE_KEY, { data: rows, error: null })
}

function patchNotificationCache(update: (rows: AppNotification[]) => AppNotification[]) {
  const current = peekQuery<Result<AppNotification[]>>(NOTIFICATION_CACHE_KEY)
  if (current?.data) rememberNotifications(update(current.data))
}

const save = <T>(path: string, input: unknown, id?: string) => (id ? http.patch<T>(`${path}${id}/`, input) : http.post<T>(path, input))

export const djangoBackend: Backend = {
  auth: {
    async me() {
      // Reuse the last profile across StrictMode remounts and in-app navigation.
      // refreshProfile drops this cache first so an edit is not hidden.
      const profile = await cachedQuery('auth:me', async () => {
        const { data, error } = await http.get<Profile>('/auth/me/')
        if (data) {
          setSession(true, { quiet: true })
          return data
        }
        if (error && hasSession()) setSession(false)
        return null
      }, { freshMs: PROFILE_FRESH_MS, keepStale: false, cacheIf: (value) => value != null })
      return profile
    },

    onChange: onSessionChange,

    async signIn(email, password) {
      const { data, error } = await request<{ access: string; refresh: string; user: Profile }>('POST', '/auth/login/', {
        body: { email, password },
        auth: false,
      })
      if (error) return { data: null, error }
      if (!data?.access || !data.refresh || !data.user) {
        return {
          data: null,
          error: { message: 'The server returned an incomplete sign-in response', code: 'unknown' },
        }
      }
      setTokens({ access: data.access, refresh: data.refresh })
      return { data: null, error: null }
    },

    async signOut() {
      try {
        const refresh = getRefreshToken()
        if (refresh) await http.post('/auth/logout/', { refresh })
      } finally {
        clearQueries()
        setSession(false)
      }
    },

    async updateMe(patch) {
      const result = await http.patch<Profile>('/auth/me/', patch)
      if (!result.error) forgetProfile()
      return result
    },

    async uploadMyAvatar(file) {
      const form = new FormData()
      form.append('file', file)
      const result = await http.upload<Profile>('/auth/me/avatar/', form)
      if (!result.error) forgetProfile()
      return result
    },

    async removeMyAvatar() {
      const result = await done(http.delete('/auth/me/avatar/'))
      if (!result.error) forgetProfile()
      return result
    },

    changePassword: (newPassword, currentPassword) =>
      done(http.post('/auth/change-password/', { current_password: currentPassword, new_password: newPassword })),

    requestPasswordReset: (email) =>
      done(request('POST', '/auth/password-reset/', { body: { email }, auth: false })),

    confirmPasswordReset: (uid, token, newPassword) =>
      done(request('POST', '/auth/password-reset/confirm/', { body: { uid, token, new_password: newPassword }, auth: false })),
  },

  profiles: {
    list: (opts = {}) => list<Profile>('/users/', { ordering: 'full_name' }, opts.limit),
    create: (input) => http.post<Profile>('/users/', input),
    update: (id, patch) => http.patch<Profile>(`/users/${id}/`, patch),
    remove: (id) => http.delete(`/users/${id}/`),
  },

  departments: {
    // member_count is always part of the payload
    list: (opts = {}) => list<Department>('/departments/', { ordering: 'name', is_active: opts.activeOnly ? true : undefined }),
    save: (input, id) => save<Department>('/departments/', input, id),
    remove: (id) => http.delete(`/departments/${id}/`),
  },

  siteEmployees: {
    list: (opts = {}) =>
      list<SiteEmployee>('/site-employees/', {
        department: opts.department,
        is_active: opts.activeOnly === undefined ? undefined : opts.activeOnly,
        search: opts.search,
      }),
    create: (input: SiteEmployeeInput) => http.post<SiteEmployee>('/site-employees/', input),
    update: (id: string, patch: SiteEmployeePatch) => http.patch<SiteEmployee>(`/site-employees/${id}/`, patch),
    remove: (id: string) => http.delete(`/site-employees/${id}/`),
  },

  projects: {
    // spent_amount is always part of the payload
    list: (opts = {}) => list<Project>('/projects/', { ordering: 'name', is_active: opts.activeOnly ? true : undefined }),
    save: (input, id) => save<Project>('/projects/', input, id),
    remove: (id) => http.delete(`/projects/${id}/`),
  },

  purchases: {
    list: () => list<PurchaseRequest>('/purchase-requests/', { ordering: '-created_at' }),
    listPage: (query = {}) => page<PurchaseRequest>('/purchase-requests/', { ordering: '-created_at', ...query }) as Promise<Result<PurchaseListPage>>,
    summary: (query = {}) => http.get<PurchaseListSummary>('/purchase-requests/summary/', query),
    dashboard: (query = {}) => http.get<PurchaseDashboard>('/purchase-requests/dashboard/', query),
    get: (id) => http.get<PurchaseRequest>(`/purchase-requests/${id}/`),

    async count({ statuses, requesterId }) {
      const { data, error } = await http.get<Page<unknown>>('/purchase-requests/', { status: statuses, requester: requesterId, page_size: 1 })
      return error || !data ? { data: null, error } : { data: data.count, error: null }
    },

    async checkDuplicates(items, excludeRequestId) {
      const { data, error } = await http.post<PurchaseDuplicate[]>('/purchase-requests/duplicate-check/', {
        items,
        ...(excludeRequestId ? { exclude_request_id: excludeRequestId } : {}),
      })
      return error || !data ? { data: null, error } : { data, error: null }
    },

    async supplierSuggestions(query) {
      const { data, error } = await http.get<SupplierSuggestion[]>('/purchase-requests/supplier-suggestions/', { q: query })
      return error || !data ? { data: null, error } : { data, error: null }
    },

    async create(input) {
      const { data, error } = await http.post<PurchaseRequest>('/purchase-requests/', input)
      if (error || !data) return { data: null, error }
      forgetPurchaseData()
      return { data: { id: data.id }, error: null }
    },

    update: (id, input) => afterPurchaseWrite(done(http.patch(`/purchase-requests/${id}/`, input))),
    remove: (id) => afterPurchaseWrite(http.delete(`/purchase-requests/${id}/`)),
    replaceItems: (id, items) => afterPurchaseWrite(done(http.put(`/purchase-requests/${id}/items/`, items))),
    submit: (id) => afterPurchaseWrite(done(http.post(`/purchase-requests/${id}/submit/`))),
    decide: (id, decision, comment, approvedAmount) =>
      afterPurchaseWrite(done(http.post(`/purchase-requests/${id}/decide/`, {
        decision,
        comment: comment || null,
        ...(approvedAmount != null ? { approved_amount: approvedAmount } : {}),
      }))),
    markViewed: (id) => afterPurchaseWrite(http.post<PurchaseRequest>(`/purchase-requests/${id}/mark-viewed/`)),
    remind: (id) =>
      afterPurchaseWrite(http.post(`/purchase-requests/${id}/remind/`)),
    waitlist: (id, remindOn, note) => afterPurchaseWrite(done(http.post(`/purchase-requests/${id}/waitlist/`, { remind_on: remindOn, note: note ?? '' }))),
    unwaitlist: (id) => afterPurchaseWrite(done(http.delete(`/purchase-requests/${id}/waitlist/`))),
    recordPurchase: (id, actualAmount, credit) =>
      afterPurchaseWrite(
        done(
          http.post(`/purchase-requests/${id}/record-purchase/`, {
            actual_amount: actualAmount,
            ...(credit ? { on_credit: true, credit_due_date: credit.dueDate } : {}),
          }),
        ),
      ),
    markPaid: (id) => afterPurchaseWrite(done(http.post(`/purchase-requests/${id}/mark-paid/`, {}))),
    requestTransport: (id, input) => afterPurchaseWrite(done(http.post(`/purchase-requests/${id}/transport/`, input))),
    decideTransport: (transportId, decision, comment, approvedAmount) =>
      afterPurchaseWrite(
        done(
          http.post(`/transport-requests/${transportId}/decide/`, {
            decision,
            comment: comment || null,
            ...(approvedAmount != null ? { approved_amount: approvedAmount } : {}),
          }),
        ),
      ),
    cancelTransport: (transportId) => afterPurchaseWrite(done(http.delete(`/transport-requests/${transportId}/`))),
    updateReceivedItems: (id, items: ItemReceiptInput[]) => afterPurchaseWrite(done(http.post(`/purchase-requests/${id}/receive/`, { items }))),
    receive: (id, input: ReceiptInput) => afterPurchaseWrite(done(http.post(`/purchase-requests/${id}/receive/`, input))),
    complete: (id) => afterPurchaseWrite(done(http.post(`/purchase-requests/${id}/complete/`))),
  },

  attachments: {
    upload(requestId, file, type, description, projectId) {
      const form = new FormData()
      form.append('file', file)
      form.append('attachment_type', type)
      if (description) form.append('description', description)
      if (projectId) form.append('project_id', projectId)
      return afterPurchaseWrite(done(http.upload(`/purchase-requests/${requestId}/attachments/`, form)))
    },

    async url(attachment) {
      const { data, error } = await http.get<{ url: string }>(`/attachments/${attachment.id}/download/`)
      return error || !data ? { data: null, error } : { data: data.url, error: null }
    },
  },

  labor: {
    list: () => list<LaborRequest>('/labor-requests/', { ordering: '-created_at' }),
    get: (id) => http.get<LaborRequest>(`/labor-requests/${id}/`),
    create: (input) => done(http.post('/labor-requests/', input)),
    update: (id, patch) => done(http.patch(`/labor-requests/${id}/`, patch)),
  },

  audit: {
    list: (q = {}) =>
      list<AuditEvent>(
        '/audit-events/',
        {
          ordering: q.ascending ? 'created_at' : '-created_at',
          since: q.since,
          until: q.until,
          entity_type: q.entity_type,
          entity_id: q.entity_id,
          actor: q.actor,
          role: q.role,
          action: q.action,
          search: q.search,
        },
        q.limit,
      ),
  },

  notifications: {
    list: (limit) => (limit === 50 ? cachedNotificationList() : loadNotifications(limit)),
    async markRead(id) {
      const result = await done(http.post(`/notifications/${id}/read/`))
      if (!result.error) patchNotificationCache((rows) => rows.map((row) => (row.id === id ? { ...row, is_read: true } : row)))
      return result
    },
    async markAllRead() {
      const result = await done(http.post('/notifications/read-all/'))
      if (!result.error) patchNotificationCache((rows) => rows.map((row) => ({ ...row, is_read: true })))
      return result
    },
    async remove(ids) {
      const result = await done(http.post('/notifications/bulk-delete/', { ids }))
      if (!result.error) patchNotificationCache((rows) => rows.filter((row) => !ids.includes(row.id)))
      return result
    },

    // Polls while the live stream is down. The stream itself delivers new rows.
    subscribe(_userId, handlers) {
      const seen = new Map<string, boolean>()
      let primed = false
      let stopped = false

      async function poll() {
        if (stopped || (primed && document.hidden)) return
        if (primed && isLiveConnected()) return
        const listed = primed
          ? await cachedQuery(NOTIFICATION_CACHE_KEY, () => loadNotifications(50), {
              force: true,
              cacheIf: (result) => !result.error && !!result.data,
            })
          : await cachedNotificationList()
        const data = listed.data ? { results: listed.data } : null
        if (stopped || !data) return
        for (const n of [...data.results].reverse()) {
          const read = seen.get(n.id)
          if (read === undefined) {
            // The first poll only records what the hook already loaded
            if (primed) handlers.onInsert(n)
          } else if (read !== n.is_read) handlers.onUpdate(n)
          seen.set(n.id, n.is_read)
        }
        primed = true
      }

      poll()
      const timer = window.setInterval(poll, NOTIFICATION_POLL_MS)
      return () => {
        stopped = true
        window.clearInterval(timer)
      }
    },
  },

  chat: {
    conversations: () => http.get<ChatConversation[]>('/chat/conversations/'),
    messages: (withUserId, opts = {}) => http.get<ChatMessagePage>('/chat/messages/', { with: withUserId, ...opts }),
    send: (recipientId, body) => http.post<ChatMessage>('/chat/messages/', { recipient_id: recipientId, body }),
    markRead: (userId) => done(http.post(`/chat/conversations/${userId}/read/`)),
    unreadCount: () => http.get<{ count: number }>('/chat/unread-count/'),
  },
}
