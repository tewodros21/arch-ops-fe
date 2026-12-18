export type Role =
  | 'finance'
  | 'admin'
  | 'ceo'
  | 'project_manager'
  | 'site_engineer'
  | 'shopkeeper'

export type RequestStatus =
  | 'draft'
  | 'proforma_received'
  | 'awaiting_pm'
  | 'awaiting_finance'
  | 'approved'
  | 'rejected'
  | 'purchased'
  | 'partially_received'
  | 'completed'

export type ApprovalStage = 'project_manager' | 'finance' | 'gm' | 'owner'
export type ApprovalDecision = 'pending' | 'approved' | 'rejected'

export interface Profile {
  id: string
  email: string
  full_name: string
  role: Role
  department: string | null
  assigned_project_ids?: string[]
  is_active: boolean
  avatar_initials: string
  /** Signed photo URL when the user uploaded one; null keeps initials */
  avatar_url: string | null
  /** Admin-created accounts must set their own password before using the app */
  must_change_password: boolean
  has_all_projects: boolean
  project_ids: string[]
}

export interface Project {
  id: string
  name: string
  code: string
  client_name?: string | null
  location?: string | null
  budget?: number | null
  is_active?: boolean
  /** Approved or paid spend across the project's requests (filled on admin lists) */
  spent_amount: number
  /** The project's assigned Project Manager (at most one) */
  project_manager_ids?: string[]
}

export interface Department {
  id: string
  name: string
  is_active: boolean
  created_at?: string
  /** Site employees currently in this department (filled on admin lists) */
  member_count: number
}

export interface SiteEmployee {
  id: string
  full_name: string
  department: string
  is_active: boolean
  notes: string
  created_at: string
  updated_at: string
}

export interface PurchaseItem {
  id: string
  purchase_request_id: string
  /** Which of the request's projects this line is for */
  project_id?: string
  name: string
  description?: string | null
  quantity: number
  unit: string
  estimated_unit_price?: number | null
  received_quantity?: number
  quantity_remaining?: number
}

export interface Approval {
  id: string
  purchase_request_id: string
  stage: ApprovalStage
  decision: ApprovalDecision
  reviewer_id: string | null
  reviewer?: Profile
  /** PM stage: the project this approval is for; any of its PMs can give it */
  project_id?: string | null
  comments: string | null
  decided_at: string | null
}

/** Approver who opened the request while their approval row was still pending */
export interface ApprovalViewReceipt {
  viewer_id: string
  viewer_name: string
  viewer_role: Role
  project_id?: string | null
  project_name?: string | null
  viewed_at: string
}

export type ApprovalViewStatus = 'seen' | 'unseen'

export type SupplierPaymentMethod = 'bank' | 'telebirr'

export interface SupplierPaymentAccount {
  bank_name: string
  account_number: string
  account_holder_name: string
  phone_number: string
}

export type AttachmentType = 'proforma' | 'invoice' | 'receipt' | 'delivery' | 'photo' | 'other'

export interface PurchaseAttachment {
  id: string
  purchase_request_id: string
  project_id?: string | null
  attachment_type: AttachmentType
  file_path: string
  file_url: string
  file_name: string
  file_size?: number | null
  description: string | null
  uploaded_by: string | null
  uploaded_by_profile?: Profile
  uploaded_at: string
}

export interface PurchaseProjectSupplier {
  id?: string
  project_id: string
  project?: Pick<Project, 'id' | 'name' | 'code'>
  supplier_name: string
  supplier_address: string
  supplier_phone: string
  payment_method?: SupplierPaymentMethod | ''
  bank_name?: string
  account_number?: string
  account_holder_name?: string
  phone_number?: string
  payment_accounts?: SupplierPaymentAccount[]
}

export interface PurchaseDuplicate {
  id: string
  purchase_request_id: string
  request_number: string
  title: string
  status: RequestStatus
  project_id: string
  project_name: string
  item_name: string
}

/** A supplier reused from past purchase requests (GET /purchase-requests/supplier-suggestions/) */
export interface SupplierSuggestion {
  supplier_name: string
  supplier_address: string
  supplier_phone: string
  payment_method: SupplierPaymentMethod | ''
  payment_accounts: SupplierPaymentAccount[]
}

export type TransportStatus = 'pending' | 'approved' | 'rejected'

/** After a purchase, a Site Engineer asks for transport of the goods; Finance approves and funds it */
export interface TransportRequest {
  id: string
  purchase_request_id: string
  requester_id: string
  requester_name: string
  pickup_location: string
  destination: string
  transport_date: string | null
  vehicle: string
  estimated_cost: number | string
  notes: string
  status: TransportStatus
  /** What Finance funded; set on approval */
  approved_amount: number | string | null
  reviewed_by_id: string | null
  reviewed_by_name: string | null
  reviewed_at: string | null
  review_comment: string
  created_at: string
}

export interface TransportRequestInput {
  pickup_location: string
  destination: string
  transport_date?: string | null
  vehicle?: string
  estimated_cost: number
  notes?: string
}

export interface PurchaseWaitlist {
  /** Only this person can decide the request or take it off; null when their account is gone */
  by_id: string | null
  by_name: string | null
  at: string
  note: string
  /** The waitlister is reminded daily from this date */
  remind_on: string | null
}

export interface PurchaseRequest {
  id: string
  request_number: string
  title: string
  description?: string
  project_id: string
  project?: Project
  /** Every project the request buys for, primary first */
  project_ids?: string[]
  projects?: Pick<Project, 'id' | 'name' | 'code'>[]
  /** Share of the request's value per project id (0–1), from the item totals */
  project_shares?: Record<string, number>
  department?: string
  vendor_name?: string
  vendor_location?: string
  proforma_amount?: number | null
  /** Only sent to Finance, Admin and the requester */
  supplier_payment_method?: SupplierPaymentMethod | ''
  supplier_bank_name?: string
  supplier_account_number?: string
  supplier_account_holder_name?: string
  supplier_phone_number?: string
  supplier_payment_accounts?: SupplierPaymentAccount[]
  project_suppliers?: PurchaseProjectSupplier[]
  requester_id?: string
  requester?: Profile
  required_date?: string | null
  estimated_amount?: number
  approved_amount?: number | null
  actual_amount?: number | null
  justification?: string
  status: RequestStatus
  rejection_reason?: string | null
  /** Set when an approver sends the request back for changes */
  return_note?: string | null
  submitted_at?: string | null
  /** Set while a PM or Finance reviewer has parked the request to decide later */
  waitlist?: PurchaseWaitlist | null
  /** Bought on credit: Finance pays the supplier later and marks it paid */
  on_credit?: boolean
  credit_due_date?: string | null
  credit_paid_at?: string | null
  credit_paid_by_name?: string | null
  /** A transport request is waiting for Finance */
  has_pending_transport?: boolean
  /** Detail only */
  transport_requests?: TransportRequest[]
  /** Requester/admin only while in review: all waiting approval rows have been opened */
  view_status?: ApprovalViewStatus | null
  /** People who opened while still pending (excludes decided approvers) */
  view_receipts?: ApprovalViewReceipt[]
  /** Requester/admin only: manual nudge cooldown while waiting on approval */
  remind_status?: RemindStatus | null
  created_at?: string
  updated_at?: string
  items?: PurchaseItem[]
  approvals?: Approval[]
  attachments?: PurchaseAttachment[]
}

export interface RemindStatus {
  can_remind: boolean
  last_reminded_at: string | null
  next_available_at: string | null
  /** Human-readable why Remind is disabled (hover / title) */
  unavailable_reason?: string | null
}

export type LaborStatus = 'requested' | 'reviewed' | 'assigned' | 'in_progress' | 'completed' | 'cancelled'

export interface LaborRequest {
  id: string
  request_number: string
  project_id: string
  project?: Project
  requested_by: string
  requester?: Profile
  labor_type: string
  workers_required: number
  location: string
  required_at: string
  description: string
  status: LaborStatus
  assigned_to: string | null
  expected_duration_hours?: number | null
  management_notes?: string | null
  created_at: string
  updated_at?: string
}

export interface AuditEvent {
  id: string
  actor_id: string | null
  actor?: Profile
  action: string
  entity_type: string
  entity_id: string
  description: string
  metadata?: Record<string, unknown>
  created_at: string
  /** Time since the previous audit event on the same record */
  waiting_time?: string | null
  /** Time from the first audit event on this record through this event */
  total_time?: string | null
}

export type NotificationKind = 'review' | 'approved' | 'rejected' | 'returned' | 'purchased' | 'labor' | 'reminder' | 'comment' | 'system'

export interface AppNotification {
  id: string
  user_id: string
  kind: NotificationKind
  title: string
  body: string
  link: string
  is_read: boolean
  created_at: string
}

// ── Personal chat ────────────────────────────────────────────────────────────

export interface ChatUser {
  id: string
  full_name: string
  role: Role
  avatar_initials: string
  avatar_url: string | null
  is_active: boolean
}

export interface ChatMessage {
  id: string
  sender_id: string
  recipient_id: string
  body: string
  created_at: string
  read_at: string | null
}

export interface ChatConversation {
  user: ChatUser
  last_message: { body: string; sender_id: string; created_at: string }
  unread_count: number
}

// Re-export constants for backward compatibility
export * from '@/constants'
