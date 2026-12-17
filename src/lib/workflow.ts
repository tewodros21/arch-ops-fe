import { backend, type Decision, type Result as ApiResult } from '@/api'
import type { ApprovalStage, RequestStatus, Role, TransportRequestInput } from '@/types'

// Every status change runs server side (a workflow endpoint on the Django API) that checks the role,
// blocks self-approval, updates approvals, writes the audit event and sends notifications in one
// transaction. The UI only decides which buttons to show.

const STAGE_AWAITING: Record<ApprovalStage, RequestStatus> = {
  project_manager: 'awaiting_pm',
  finance: 'awaiting_finance',
  gm: 'awaiting_finance',
  owner: 'awaiting_finance',
}

export const ROLE_STAGE: Record<Role, ApprovalStage | null> = {
  project_manager: 'project_manager',
  finance: 'finance',
  ceo: null,
  site_engineer: null,
  shopkeeper: null,
  admin: null,
}

const PURCHASE_REQUESTER_ROLES: Role[] = ['admin', 'ceo', 'project_manager', 'site_engineer']

export function canCreatePurchaseRequest(role: Role | null | undefined): boolean {
  return role != null && PURCHASE_REQUESTER_ROLES.includes(role)
}

export const STAGE_LABELS: Record<ApprovalStage, string> = {
  project_manager: 'Project Manager',
  finance: 'Finance',
  gm: 'General Manager (legacy)',
  owner: 'Owner (legacy)',
}

/** Statuses a requester can still edit and submit */
export const EDITABLE_STATUSES: RequestStatus[] = ['draft', 'proforma_received']

type Result = { error: string | null }

async function call(run: Promise<ApiResult>): Promise<Result> {
  const { error } = await run
  return { error: error?.message ?? null }
}

/** Draft / Proforma Received -> assigned Project Manager, then Finance. */
export function submitRequest(requestId: string) {
  return call(backend.purchases.submit(requestId))
}

export function approveStage(requestId: string, comments?: string, approvedAmount?: number | null) {
  return call(backend.purchases.decide(requestId, 'approve', comments, approvedAmount))
}

export function rejectRequest(requestId: string, reason: string) {
  return call(backend.purchases.decide(requestId, 'reject', reason))
}

export function waitlistRequest(requestId: string, remindOn: string, note?: string) {
  return call(backend.purchases.waitlist(requestId, remindOn, note))
}

export function unwaitlistRequest(requestId: string) {
  return call(backend.purchases.unwaitlist(requestId))
}

export function recordPurchase(requestId: string, actualAmount: number, credit?: { dueDate: string | null } | null) {
  return call(backend.purchases.recordPurchase(requestId, actualAmount, credit))
}

export function markCreditPaid(requestId: string) {
  return call(backend.purchases.markPaid(requestId))
}

export function requestTransport(requestId: string, input: TransportRequestInput) {
  return call(backend.purchases.requestTransport(requestId, input))
}

export function decideTransport(transportId: string, decision: Decision, comment?: string | null, approvedAmount?: number | null) {
  return call(backend.purchases.decideTransport(transportId, decision, comment, approvedAmount))
}

export function cancelTransport(transportId: string) {
  return call(backend.purchases.cancelTransport(transportId))
}

export function recordReceipt(requestId: string, items: { purchase_item_id: string; quantity_received: number }[], note?: string) {
  return call(backend.purchases.receive(requestId, { items, note }))
}

export function completeRequest(requestId: string) {
  return call(backend.purchases.complete(requestId))
}

export function stageForStatus(status: RequestStatus): ApprovalStage | null {
  if (status === 'awaiting_pm') return 'project_manager'
  if (status === 'awaiting_finance') return 'finance'
  return null
}

export { STAGE_AWAITING }
