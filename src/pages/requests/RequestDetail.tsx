import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import clsx from 'clsx'
import { format } from 'date-fns'
import { Check, Clock, Copy, CreditCard, FileText, PackageCheck, Paperclip, Pencil, ReceiptText, RotateCcw, Send, ShieldCheck, Trash2, Upload, X as XIcon } from 'lucide-react'
import { buildApprovalTimeline } from '@/lib/approvalTimeline'
import { RemindReviewersControl, canShowRemindControl } from '@/components/requests/RemindReviewersControl'
import { ViewReceiptChecks } from '@/components/requests/ViewReceiptChecks'
import { notify } from '@/lib/notify'
import { backend } from '@/api'
import { useT } from '@/lib/i18n'
import { useAuth } from '@/context/AuthContext'
import { Avatar, Breadcrumbs, Button, CalendarDateField, StatusBadge, useConfirm } from '@/components/ui'
import {
  approveStage,
  completeRequest,
  EDITABLE_STATUSES,
  markCreditPaid,
  recordReceipt,
  recordPurchase,
  rejectRequest,
  ROLE_STAGE,
  STAGE_LABELS,
  stageForStatus,
  submitRequest,
} from '@/lib/workflow'
import { ACCEPT_ATTR, attachFile, formatBytes, openAttachment, validateFile } from '@/lib/storage'
import {
  deletePurchaseRequest,
  announcePurchaseSaved,
  loadPurchaseRequest,
  peekPurchaseRequest,
  rememberPurchaseRequest,
  PURCHASE_SAVED_EVENT,
  type PurchaseUnavailable,
} from '@/services/requests'
import { fetchPurchaseHistory, peekPurchaseHistory } from '@/services/audit'
import { isLiveConnected, onLiveEvent, onLiveState } from '@/lib/live'
import { invalidateQueries } from '@/lib/queryCache'
import { WaitlistPanel } from '@/components/requests/WaitlistPanel'
import { TransportPanel } from '@/components/requests/TransportPanel'
import { ATTACHMENT_TYPE_LABELS, PAYMENT_METHOD_LABELS, ROLE_LABELS, type Approval, type ApprovalStage, type AttachmentType, type AuditEvent, type PurchaseAttachment, type PurchaseRequest } from '@/types'
import { useCalendarPreference } from '@/hooks/useCalendarPreference'
import { formatCurrency, formatDateWithEthiopian, toIsoDateString } from '@/utils'

export function RequestDetail() {
  const { id } = useParams()
  const { profile } = useAuth()
  const { calendar } = useCalendarPreference()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const t = useT()
  const cachedRequest = id ? peekPurchaseRequest(id) : undefined
  const [request, setRequest] = useState<PurchaseRequest | null>(cachedRequest ?? null)
  const [unavailable, setUnavailable] = useState<PurchaseUnavailable | null>(null)
  const [unavailableMessage, setUnavailableMessage] = useState<string | null>(null)
  const [loading, setLoading] = useState(!cachedRequest)
  // Which action is running, so only that button spins
  const [busy, setBusy] = useState<string | null>(null)
  const [approvedAmount, setApprovedAmount] = useState<string | null>(null)
  const [purchaseAmount, setPurchaseAmount] = useState('')
  // Bought on credit: Finance pays the supplier later
  const [onCredit, setOnCredit] = useState(false)
  const [creditDueDate, setCreditDueDate] = useState('')
  const [receiptQuantities, setReceiptQuantities] = useState<Record<string, string>>({})
  const [receiptFile, setReceiptFile] = useState<File | null>(null)
  const [uploadType, setUploadType] = useState<AttachmentType>('other')
  const [uploadProjectId, setUploadProjectId] = useState('')
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [uploadBusy, setUploadBusy] = useState(false)
  const [paymentReceipt, setPaymentReceipt] = useState<File | null>(null)
  const [paymentReceiptBusy, setPaymentReceiptBusy] = useState(false)
  const [history, setHistory] = useState<AuditEvent[]>(() => (id ? peekPurchaseHistory(id) ?? [] : []))
  const [remindBusy, setRemindBusy] = useState(false)
  const markedViewRef = useRef<string | null>(null)

  async function load() {
    if (!id) {
      setRequest(null)
      setUnavailable('missing')
      setUnavailableMessage(null)
      setHistory([])
      setLoading(false)
      return
    }
    const [result, events] = await Promise.all([loadPurchaseRequest(id), fetchPurchaseHistory(id)])
    setRequest(result.data)
    setUnavailable(result.unavailable)
    setUnavailableMessage(result.message)
    setHistory(events)
    setLoading(false)
  }

  useEffect(() => {
    markedViewRef.current = null
    setApprovedAmount(null)
    setUploadProjectId('')
    const cached = id ? peekPurchaseRequest(id) : undefined
    if (cached) {
      setRequest(cached)
      setUnavailable(null)
      setUnavailableMessage(null)
      setLoading(false)
    } else {
      setRequest(null)
      setLoading(true)
    }
    setHistory(id ? peekPurchaseHistory(id) ?? [] : [])
    load()
    // The edit modal lives in the layout; reload when it saves this request
    function onSaved(e: Event) {
      if ((e as CustomEvent<{ id: string }>).detail?.id === id) load()
    }
    window.addEventListener(PURCHASE_SAVED_EVENT, onSaved)
    const stopLive = onLiveEvent((event) => {
      if (event.type !== 'purchase' || event.id !== id) return
      invalidateQueries('purchase')
      invalidateQueries('audit')
      load()
    })
    const stopState = onLiveState((connected) => {
      if (!connected) return
      invalidateQueries('purchase')
      invalidateQueries('audit')
      load()
    })
    const timer = window.setInterval(() => {
      if (!document.hidden && !isLiveConnected()) load()
    }, 10000)
    return () => {
      window.removeEventListener(PURCHASE_SAVED_EVENT, onSaved)
      window.clearInterval(timer)
      stopLive()
      stopState()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  // Pending PM/Finance opening the request records a view receipt (WhatsApp-style ticks for requester).
  useEffect(() => {
    if (!request || !profile || !id || loading) return
    const canMark =
      (request.status === 'awaiting_pm' && profile.role === 'project_manager') ||
      (request.status === 'awaiting_finance' && profile.role === 'finance')
    if (!canMark || markedViewRef.current === id) return
    markedViewRef.current = id
    const previous = request
    setRequest((current) => {
      if (!current) return current
      const receipts = current.view_receipts ?? []
      if (receipts.some((receipt) => receipt.viewer_id === profile.id)) return current
      return {
        ...current,
        view_receipts: [
          ...receipts,
          {
            viewer_id: profile.id,
            viewer_name: profile.full_name,
            viewer_role: profile.role,
            viewed_at: new Date().toISOString(),
          },
        ],
      }
    })
    backend.purchases.markViewed(id).then(({ data }) => {
      if (data) {
        rememberPurchaseRequest(data)
        setRequest(data)
        return
      }
      rememberPurchaseRequest(previous)
      setRequest(previous)
    })
  }, [id, loading, profile, request?.id, request?.status])

  if (loading) return <p className="py-16 text-center text-sm text-slate-500">{t('Loading request…')}</p>
  if (!request) {
    const title =
      unavailable === 'sent_back'
        ? 'This purchase was sent back'
        : unavailable === 'with_requester'
          ? 'This purchase is with the requester'
          : t('Request not found')
    const body =
      unavailable === 'sent_back'
        ? unavailableMessage || 'The requester can edit and resubmit. It will come back to Finance when they are ready.'
        : unavailable === 'with_requester'
          ? unavailableMessage || 'Only the requester can open it while it is a draft or waiting on Proforma changes.'
          : t('This purchase request could not be opened.')
    return (
      <div className="rounded-[1.75rem] bg-white px-6 py-16 text-center">
        <p className="text-2xl font-black text-[var(--ink)]">{title}</p>
        <p className="mx-auto mt-3 max-w-md text-sm text-slate-500">{body}</p>
        <Link to="/requests" className="mt-5 inline-block text-sm font-medium text-[var(--accent)] underline underline-offset-4">
          {t('Back to requests')}
        </Link>
      </div>
    )
  }

  const req = request
  const role = profile?.role
  const isShopkeeper = role === 'shopkeeper'

  if (isShopkeeper && !['purchased', 'partially_received', 'completed'].includes(req.status)) {
    return (
      <div className="rounded-[1.75rem] bg-white px-6 py-16 text-center">
        <p className="text-2xl font-black text-[var(--ink)]">{t('Request not available')}</p>
        <p className="mx-auto mt-3 max-w-md text-sm text-slate-500">
          {t('Shopkeepers can view requests once Finance has purchased the items.')}
        </p>
        <Link to="/requests" className="mt-5 inline-block text-sm font-medium text-[var(--accent)] underline underline-offset-4">
          {t('Back to requests')}
        </Link>
      </div>
    )
  }
  const isRequester = !!profile && String(profile.id) === String(req.requester_id)
  const remindStatus = req.remind_status
  const canShowRemind = canShowRemindControl(req.status, isRequester || role === 'admin', remindStatus)

  async function sendReminder() {
    if (!id || remindBusy || !remindStatus?.can_remind) return
    setRemindBusy(true)
    setRequest((current) =>
      current?.remind_status
        ? { ...current, remind_status: { ...current.remind_status, can_remind: false } }
        : current,
    )
    const { data, error } = await backend.purchases.remind(id)
    setRemindBusy(false)
    if (error || !data) {
      setRequest((current) =>
        current?.remind_status
          ? { ...current, remind_status: { ...current.remind_status, can_remind: true } }
          : current,
      )
      notify.warning(error?.message || 'Could not send reminder')
      return
    }
    if (data.request) {
      rememberPurchaseRequest(data.request)
      setRequest(data.request)
    }
    else {
      setRequest((current) =>
        current
          ? {
              ...current,
              remind_status: {
                can_remind: data.can_remind,
                last_reminded_at: data.last_reminded_at,
                unavailable_reason: data.unavailable_reason ?? null,
                next_available_at: data.next_available_at,
              },
            }
          : current,
      )
    }
    const n = data.reminded
    notify.success(n === 1 ? 'Reminder sent' : `Reminder sent to ${n} reviewers`)
  }

  const myStage = role ? ROLE_STAGE[role] : null
  const currentStage = stageForStatus(req.status)
  const pmApprovals = (req.approvals ?? []).filter((a) => a.stage === 'project_manager')
  const pendingPm = pmApprovals.filter((a) => a.decision === 'pending')
  // Each project needs one approval from any of its PMs; older requests had a row per PM
  const myProjectIds = new Set([...(profile?.assigned_project_ids ?? []), ...(profile?.project_ids ?? [])])
  const myPmTurn =
    currentStage !== 'project_manager' ||
    pendingPm.some((a) =>
      a.project_id ? myProjectIds.has(a.project_id) : !a.reviewer_id || a.reviewer_id === profile?.id,
    )
  const myTurn = !!myStage && currentStage === myStage && myPmTurn
  // Only the reviewer who waitlisted a request can decide it while it waits
  const waitlistedByOther = !!req.waitlist?.by_id && req.waitlist.by_id !== profile?.id
  // The server blocks self-approval too; hide the panel instead of letting it fail
  const canAct = myTurn && !isRequester && !waitlistedByOther
  const editable = isRequester && EDITABLE_STATUSES.includes(req.status)
  const canPurchase = role === 'finance'
  const canSetAmount = role === 'finance' && currentStage === 'finance'
  const showPaymentReceipts = role === 'finance' && ['purchased', 'partially_received', 'completed'].includes(req.status)
  const paymentReceipts = (req.attachments ?? []).filter((attachment) => attachment.attachment_type === 'receipt')
  // Present only when the API lets this user see where the supplier gets paid (Finance, Admin, requester)
  const seesPayment = req.supplier_account_number !== undefined
  const paymentMethod = req.supplier_payment_method || null
  const requestDate = req.submitted_at ?? req.created_at

  const items = req.items ?? []
  const requestProjects = req.projects?.length ? req.projects : req.project ? [req.project] : []
  const multiProject = requestProjects.length > 1
  const projectSuppliers = req.project_suppliers ?? []
  const hasPricedItems = items.length > 0 && items.every((item) => Number(item.estimated_unit_price) > 0)
  const hasSupplierDetails = projectSuppliers.length
    ? requestProjects.every((project) => {
        const supplier = projectSuppliers.find((row) => row.project_id === project.id)
        return !!(
          supplier?.supplier_name.trim()
          && supplier.supplier_address.trim()
          && supplier.supplier_phone.trim()
          && supplier.payment_method
          && supplier.account_number?.trim()
        )
      })
    : !!(req.vendor_name?.trim() && req.vendor_location?.trim())
  const hasProforma = hasPricedItems && hasSupplierDetails && requestProjects.every((project) =>
    (req.attachments ?? []).some((attachment) =>
      attachment.attachment_type === 'proforma'
      && (attachment.project_id === project.id || (!projectSuppliers.length && requestProjects.length === 1 && !attachment.project_id)),
    ),
  )
  const itemGroups = multiProject
    ? requestProjects.map((project) => ({
        project,
        items: items.filter((item) => (item.project_id ?? req.project_id) === project.id),
      }))
    : [{ project: null, items }]
  const itemsTotal = items.reduce((sum, i) => sum + Number(i.quantity) * Number(i.estimated_unit_price ?? 0), 0)
  const allItemsReceived = items.length > 0 && items.every((item) => Number(item.received_quantity ?? 0) >= Number(item.quantity))
  const canComplete = isShopkeeper && allItemsReceived && ['purchased', 'partially_received'].includes(req.status)
  const approvalStages: ApprovalStage[] = [
    ...(req.requester?.role === 'project_manager' && !req.approvals?.some((approval) => approval.stage === 'project_manager')
      ? []
      : ['project_manager' as const]),
    'finance',
    ...(req.approvals?.some((approval) => approval.stage === 'gm') ? ['gm' as const] : []),
    ...(req.approvals?.some((approval) => approval.stage === 'owner') ? ['owner' as const] : []),
  ]
  // One row per PM when several projects' managers approve
  const trail = approvalStages.flatMap((stage): { key: string; stage: ApprovalStage; label: string; approval?: Approval }[] =>
    stage === 'project_manager' && pmApprovals.length > 1
      ? pmApprovals.map((approval) => ({
          key: approval.id,
          stage,
          label: approval.project_id
            ? `${STAGE_LABELS[stage]} · ${requestProjects.find((p) => p.id === approval.project_id)?.name ?? 'Project'}`
            : `${STAGE_LABELS[stage]}${approval.reviewer ? ` · ${approval.reviewer.full_name}` : ''}`,
          approval,
        }))
      : [{ key: stage, stage, label: STAGE_LABELS[stage], approval: req.approvals?.find((a) => a.stage === stage) }],
  )
  const timeline = buildApprovalTimeline({
    submittedAt: req.submitted_at,
    status: req.status,
    trail,
    currentStage,
  })
  const defaultApproved = Number(req.proforma_amount ?? req.approved_amount ?? req.estimated_amount)
  const approvedInput = approvedAmount ?? String(defaultApproved)
  const nextStep =
    currentStage === 'project_manager'
      ? pendingPm.length > 1
        ? 'the other project managers, then Finance'
        : 'Finance'
      : 'purchasing'

  // Hero shows the latest known figure large, the others underneath
  const amounts = (isShopkeeper ? [] : [
    { label: 'Estimated', value: req.estimated_amount },
    { label: 'Approved', value: req.approved_amount },
    { label: 'Paid', value: req.actual_amount },
  ]).filter((a) => a.value != null)
  const headline = amounts[amounts.length - 1]

  function pickFile(setter: (f: File | null) => void) {
    return (file: File | null) => {
      const problem = file ? validateFile(file) : null
      if (problem) {
        notify.warning(problem)
        return
      }
      setter(file)
    }
  }

  async function run(
    key: string,
    action: () => Promise<{ error: string | null }>,
    success: string,
    failure: string,
    preview?: (current: PurchaseRequest) => PurchaseRequest,
  ) {
    const previous = request
    if (preview && request) {
      const next = preview(request)
      rememberPurchaseRequest(next)
      setRequest(next)
    }
    setBusy(key)
    const { error } = await action()
    setBusy(null)
    if (error) {
      if (previous) {
        rememberPurchaseRequest(previous)
        setRequest(previous)
      }
      notify.error(`${failure}: ${error}`)
      return false
    }
    notify.success(success)
    if (id) announcePurchaseSaved(id)
    else load()
    return true
  }

  async function handleSubmit() {
    const ok = await confirm({
      title: 'Submit this request?',
      body: 'You will not be able to edit it while it is being reviewed.',
      confirmLabel: 'Submit request',
      tone: 'accent',
      icon: Send,
    })
    if (ok) {
      const next = role === 'project_manager' ? 'Finance' : 'the assigned Project Manager'
      await run(
        'submit',
        () => submitRequest(req.id),
        `Request submitted for ${next} review`,
        'Could not submit this request',
        (current) => ({ ...current, status: role === 'project_manager' ? 'awaiting_finance' : 'awaiting_pm' }),
      )
    }
  }

  async function handleDelete() {
    const ok = await confirm({
      title: 'Delete this draft?',
      body: `${req.request_number} and its items and documents will be removed for good.`,
      confirmLabel: 'Delete draft',
      tone: 'danger',
      icon: Trash2,
    })
    if (!ok) return
    setBusy('delete')
    const { error } = await deletePurchaseRequest(req.id)
    setBusy(null)
    if (error) notify.error(`Could not delete this draft: ${error}`)
    else {
      notify.success('Draft deleted')
      navigate('/requests')
    }
  }

  async function handleApprove() {
    const amount = canSetAmount ? Number(approvedInput) : null
    if (canSetAmount && !(amount! > 0)) {
      notify.warning('Enter an approved amount above zero')
      return
    }
    const comment = await confirm({
      title: 'Approve this request?',
      body: (
        <>
          {canSetAmount && (
            <>
              Approving <strong className="font-semibold text-[var(--ink)]">{formatCurrency(amount)}</strong>.{' '}
            </>
          )}
          It moves on to {nextStep}.
        </>
      ),
      confirmLabel: 'Approve',
      tone: 'accent',
      input: { label: 'Comment', placeholder: 'Anything the next reviewer should know', required: false },
    })
    if (comment === null) return
    const otherPmPending = pendingPm.some((approval) => {
      const mine = approval.project_id ? myProjectIds.has(approval.project_id) : !approval.reviewer_id || approval.reviewer_id === profile?.id
      return !mine
    })
    await run(
      'approve',
      () => approveStage(req.id, comment, amount),
      'Approved and moved to the next stage',
      'Could not approve this request',
      (current) => ({
        ...current,
        status: role === 'finance' ? 'approved' : otherPmPending ? current.status : 'awaiting_finance',
        approved_amount: amount ?? current.approved_amount,
      }),
    )
  }

  async function handleReject() {
    const reason = await confirm({
      title: 'Reject this request?',
      body: 'This ends the request. The requester will see your reason.',
      confirmLabel: 'Reject request',
      tone: 'danger',
      input: { label: 'Reason', placeholder: 'Why is this rejected?', required: true },
    })
    if (reason === null) return
    await run(
      'reject',
      () => rejectRequest(req.id, reason),
      'Request rejected and the reason was saved',
      'Could not reject this request',
      (current) => ({ ...current, status: 'rejected' }),
    )
  }

  async function handleRecordPurchase() {
    if (!profile) return
    const amount = Number(purchaseAmount)
    if (!amount || amount <= 0) {
      notify.warning('Enter the actual amount paid to continue')
      return
    }
    const ok = await confirm({
      title: 'Record this purchase?',
      body: (
        <>
          <strong className="font-semibold text-[var(--ink)]">{formatCurrency(amount)}</strong> paid
          {req.approved_amount != null && <> against {formatCurrency(req.approved_amount)} approved</>}
          {onCredit ? (
            <>
              , bought <strong className="font-semibold text-[var(--ink)]">on credit</strong>
              {creditDueDate && <> (pay by {formatDateWithEthiopian(creditDueDate)})</>}. Mark it as paid once the supplier is paid.
            </>
          ) : (
            <>. The request is marked as purchased.</>
          )}
        </>
      ),
      confirmLabel: 'Record purchase',
      tone: 'ink',
    })
    if (!ok) return
    setBusy('purchase')
    const previous = req
    const preview = {
      ...req,
      status: 'purchased' as const,
      actual_amount: amount,
      on_credit: onCredit,
      credit_due_date: onCredit ? creditDueDate || null : req.credit_due_date,
    }
    rememberPurchaseRequest(preview)
    setRequest(preview)
    const { error } = await recordPurchase(req.id, amount, onCredit ? { dueDate: creditDueDate || null } : null)
    if (error) {
      rememberPurchaseRequest(previous)
      setRequest(previous)
      setBusy(null)
      notify.error(`Could not record the purchase: ${error}`)
      return
    }
    if (receiptFile) {
      const { error: fileError } = await attachFile(req.id, receiptFile, 'receipt', 'Proof of purchase')
      if (fileError) notify.warning(`Purchase saved, but the receipt upload failed: ${fileError}`)
    }
    setBusy(null)
    notify.success('Purchase recorded and request marked as purchased')
    setReceiptFile(null)
    setPurchaseAmount('')
    setOnCredit(false)
    setCreditDueDate('')
    announcePurchaseSaved(req.id)
  }

  async function handleMarkPaid() {
    const ok = await confirm({
      title: 'Mark this credit purchase as paid?',
      body: (
        <>
          Confirms the supplier was paid <strong className="font-semibold text-[var(--ink)]">{formatCurrency(Number(req.actual_amount ?? 0))}</strong>. Attach the
          payment receipt below if you have it.
        </>
      ),
      confirmLabel: 'Mark as paid',
      tone: 'ink',
    })
    if (!ok) return
    await run(
      'paid',
      () => markCreditPaid(req.id),
      'Credit purchase marked as paid',
      'Could not mark this purchase as paid',
      (current) => ({ ...current, credit_paid_at: new Date().toISOString() }),
    )
  }

  async function handleComplete() {
    const ok = await confirm({
      title: t('Mark as completed?'),
      body: t('All ordered item quantities have been received. This closes the request.'),
      confirmLabel: t('Mark completed'),
      tone: 'accent',
    })
    if (ok) {
      await run(
        'complete',
        () => completeRequest(req.id),
        t('Request marked as completed, all done here'),
        t('Could not complete this request'),
        (current) => ({ ...current, status: 'completed' }),
      )
    }
  }

  async function handleReceive() {
    const receiptItems = items
      .flatMap((item) => {
        const quantity = receiptQuantities[item.id]?.trim()
        if (!quantity) return []
        return [{
          purchase_item_id: item.id,
          quantity_received: Number(quantity),
          quantity_remaining: Number(item.quantity_remaining ?? item.quantity),
        }]
      })
    if (!receiptItems.length || receiptItems.some((item) => !Number.isFinite(item.quantity_received) || item.quantity_received <= 0)) {
      notify.warning(t('Enter a received quantity for at least one item'))
      return
    }
    if (receiptItems.some((item) => item.quantity_received > item.quantity_remaining)) {
      notify.warning(t('A received quantity cannot exceed the remaining quantity'))
      return
    }
    const saved = await run(
      'receive',
      () => recordReceipt(req.id, receiptItems.map((item) => ({
        purchase_item_id: item.purchase_item_id,
        quantity_received: item.quantity_received,
      }))),
      t('Delivery quantities recorded'),
      t('Could not record this delivery'),
      (current) => {
        const added = new Map(receiptItems.map((item) => [item.purchase_item_id, item.quantity_received]))
        const nextItems = (current.items ?? []).map((item) => {
          const extra = added.get(item.id) ?? 0
          if (!extra) return item
          const received = Number(item.received_quantity ?? 0) + extra
          return {
            ...item,
            received_quantity: received,
            quantity_remaining: Math.max(0, Number(item.quantity) - received),
          }
        })
        const complete = nextItems.length > 0 && nextItems.every((item) => Number(item.received_quantity ?? 0) >= Number(item.quantity))
        return {
          ...current,
          items: nextItems,
          status: complete ? current.status : 'partially_received',
        }
      },
    )
    if (saved) setReceiptQuantities({})
  }

  async function handleUploadDocument() {
    if (!profile || !uploadFile) {
      notify.warning('Choose a file before uploading a document')
      return
    }
    setUploadBusy(true)
    const projectId = uploadType === 'proforma' ? uploadProjectId || req.project_id : undefined
    const { error } = await attachFile(req.id, uploadFile, uploadType, undefined, projectId)
    setUploadBusy(false)
    if (error) notify.error(`Could not upload the document: ${error}`)
    else {
      notify.success('Document uploaded and attached to this request')
      setUploadFile(null)
      load()
    }
  }

  async function handleUploadPaymentReceipt() {
    if (!paymentReceipt) {
      notify.warning('Choose a receipt, screenshot or PDF first')
      return
    }
    setPaymentReceiptBusy(true)
    const { error } = await attachFile(req.id, paymentReceipt, 'receipt', 'Payment receipt')
    setPaymentReceiptBusy(false)
    if (error) notify.error(`Could not upload the receipt: ${error}`)
    else {
      notify.success('Receipt attached to this request')
      setPaymentReceipt(null)
      load()
    }
  }

  async function handleOpenDocument(a: PurchaseAttachment) {
    const { error } = await openAttachment(a)
    if (error) notify.error(`Could not open this file: ${error}`)
  }

  return (
    <div className="space-y-4">
      <Breadcrumbs
        items={[
          { label: t('Overview'), to: '/dashboard' },
          { label: t('Purchase requests'), to: '/requests' },
          { label: req.request_number },
        ]}
      />

      {/* ── Hero ── */}
      <section className="rounded-[1.75rem] bg-white p-6 sm:p-8">
        <div className="flex flex-wrap items-start gap-2">
          <span className="rounded-full bg-[var(--ink)] px-3 py-1 text-xs font-semibold text-white">{req.request_number}</span>
          <div className="flex flex-col items-start gap-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={req.status} />
              {canShowRemind ? (
                <RemindReviewersControl
                  remindStatus={remindStatus}
                  busy={remindBusy}
                  onRemind={() => void sendReminder()}
                />
              ) : null}
            </div>
            <ViewReceiptChecks className="pl-1" status={req.view_status} receipts={req.view_receipts} />
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0 flex-1">
            <h1 className="text-[clamp(1.9rem,4vw,3rem)] leading-[1.02] font-black tracking-[-0.035em] break-words text-[var(--ink)]">{req.title}</h1>
            <p className="mt-2 text-sm text-[var(--ink-soft)]">
              {[requestProjects.map((project) => project.name).join(' + '), req.department].filter(Boolean).join(' · ')}
            </p>
          </div>
          {!isShopkeeper && headline && (
            <div className="sm:text-right">
              <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">{headline.label}</p>
              <p className="text-[clamp(2.2rem,5vw,3.5rem)] leading-none font-black tracking-tight text-[var(--ink)]">{formatCurrency(headline.value)}</p>
              {amounts.length > 1 && (
                <p className="mt-1 text-xs text-slate-500">
                  {amounts
                    .slice(0, -1)
                    .map((a) => `${a.label} ${formatCurrency(a.value)}`)
                    .join(' · ')}
                </p>
              )}
            </div>
          )}
        </div>

        {!isShopkeeper && (
          <div
            className={clsx(
              'mt-6 grid grid-cols-2 gap-x-5 gap-y-4 border-t border-black/[0.06] pt-6',
              timeline.totalMeta
                ? 'md:grid-cols-[minmax(0,1.25fr)_max-content_minmax(0,1fr)_minmax(0,1fr)_max-content]'
                : 'md:grid-cols-[minmax(0,1.25fr)_max-content_minmax(0,1fr)_minmax(0,1fr)]',
            )}
          >
            <Meta
              label="Requester"
              hint={req.requester?.full_name}
            >
              <span className="flex items-center gap-2">
                {req.requester && <Avatar initials={req.requester.avatar_initials} size={26} src={req.requester.avatar_url} />}
                <span>{req.requester?.full_name}</span>
              </span>
            </Meta>
            <Meta label="Role" hint={req.requester ? ROLE_LABELS[req.requester.role] : undefined}>
              {req.requester ? ROLE_LABELS[req.requester.role] : '—'}
            </Meta>
            <Meta
              label="Needed by"
              hint={req.required_date ? formatDateWithEthiopian(req.required_date, undefined, calendar) : 'Not set'}
            >
              {req.required_date ? formatDateWithEthiopian(req.required_date, undefined, calendar) : 'Not set'}
            </Meta>
            {requestDate && (
              <Meta
                label={req.submitted_at ? 'Submitted' : 'Created'}
                hint={formatDateWithEthiopian(requestDate, undefined, calendar)}
              >
                {formatDateWithEthiopian(requestDate, undefined, calendar)}
              </Meta>
            )}
            {timeline.totalMeta && (
              <Meta
                label={timeline.totalMeta.label}
                hint={`Total time for this request · ${timeline.totalMeta.value}`}
                emphasize
              >
                {timeline.totalMeta.value}
              </Meta>
            )}
          </div>
        )}

        {!isShopkeeper && req.return_note && EDITABLE_STATUSES.includes(req.status) && (
          <div className="mt-5 flex items-start gap-3 rounded-2xl bg-[var(--sun-soft)] p-4 text-sm text-[var(--ink)]">
            <RotateCcw size={18} className="mt-0.5 shrink-0" />
            <p>
              <strong className="font-semibold">Sent back for changes:</strong> {req.return_note}
            </p>
          </div>
        )}

        {!isShopkeeper && req.rejection_reason && req.status === 'rejected' && (
          <div className="mt-5 flex items-start gap-3 rounded-2xl bg-[var(--accent-soft)] p-4 text-sm text-[var(--ink)]">
            <XIcon size={18} className="mt-0.5 shrink-0 text-[var(--accent)]" />
            <p>
              <strong className="font-semibold">Rejected:</strong> {req.rejection_reason}
            </p>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* ── Main column ── */}
        <div className="order-2 min-w-0 space-y-4 lg:order-1">
          {!isShopkeeper && (req.description || req.justification) && (
            <section className="grid grid-cols-1 gap-6 rounded-[1.75rem] bg-white p-6 sm:grid-cols-2 sm:p-8">
              <div>
                <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Description</p>
                <p className="mt-2 text-sm leading-relaxed text-[var(--ink)]">{req.description || '—'}</p>
              </div>
              <div>
                <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Justification</p>
                <p className="mt-2 text-sm leading-relaxed text-[var(--ink)]">{req.justification || '—'}</p>
              </div>
            </section>
          )}

          <section className="rounded-[1.75rem] bg-white p-6 sm:p-8">
            <SectionTitle title={t('Items')} count={items.length} />
            {items.length === 0 ? (
              <p className="text-sm text-slate-500">{t('No line items listed.')}</p>
            ) : (
              <>
                <div className={clsx(
                  'hidden gap-3 px-4 pb-2 text-xs font-medium tracking-wide text-slate-500 uppercase sm:grid',
                  isShopkeeper ? 'grid-cols-[minmax(0,1fr)_7rem_7rem_9rem]' : 'grid-cols-[minmax(0,1fr)_6rem_7rem_7rem]',
                )}>
                  <span>{t('Item')}</span>
                  {isShopkeeper ? (
                    <>
                      <span className="text-right">{t('Received')}</span>
                      <span className="text-right">{t('Remaining')}</span>
                      <span className="text-right">{t('Receive now')}</span>
                    </>
                  ) : (
                    <>
                      <span className="text-right">Qty</span>
                      <span className="text-right">Unit price (ETB)</span>
                      <span className="text-right">Total</span>
                    </>
                  )}
                </div>
                {itemGroups.map((group) => (
                <div key={group.project?.id ?? 'all'} className={clsx(multiProject && 'mt-4 first:mt-0')}>
                {group.project && (
                  <div className="mb-2 flex items-center justify-between gap-2 px-1">
                    <span className="truncate text-sm font-bold text-[var(--ink)]">{group.project.name}</span>
                    {!isShopkeeper && (
                      <span className="shrink-0 text-sm font-semibold text-[var(--ink-soft)]">
                        {formatCurrency(group.items.reduce((sum, i) => sum + Number(i.quantity) * Number(i.estimated_unit_price ?? 0), 0))}
                      </span>
                    )}
                  </div>
                )}
                <ul className="space-y-2">
                  {group.items.map((item) => {
                    const total = Number(item.quantity) * Number(item.estimated_unit_price ?? 0)
                    const received = Number(item.received_quantity ?? 0)
                    const remaining = Number(item.quantity_remaining ?? item.quantity)
                    return (
                      <li
                        key={item.id}
                        className={clsx(
                          'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 rounded-2xl bg-[var(--canvas)] px-4 py-3 sm:grid-cols-[minmax(0,1fr)_6rem_7rem_7rem]',
                          isShopkeeper && 'sm:grid-cols-[minmax(0,1fr)_7rem_7rem_9rem]',
                        )}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[var(--ink)]">{item.name}</p>
                          {item.description && <p className="truncate text-xs text-slate-500">{item.description}</p>}
                          {!isShopkeeper && <p className="text-xs text-slate-500 sm:hidden">
                            {Number(item.quantity).toLocaleString()} {item.unit}
                            {item.estimated_unit_price != null && ` × ${formatCurrency(item.estimated_unit_price)}`}
                          </p>}
                        </div>
                        {isShopkeeper ? (
                          <>
                            <span className="text-right text-sm text-[var(--ink-soft)]">
                              <span className="block text-[10px] uppercase text-slate-400 sm:hidden">{t('Received')}</span>
                              {received.toLocaleString()} {item.unit}
                            </span>
                            <span className="text-right text-sm font-semibold text-[var(--ink)]">
                              <span className="block text-[10px] uppercase text-slate-400 sm:hidden">{t('Remaining')}</span>
                              {remaining.toLocaleString()} {item.unit}
                            </span>
                            <div>
                              <span className="block text-[10px] uppercase text-slate-400 sm:hidden">{t('Receive now')}</span>
                              <input
                                aria-label={t('Quantity received now for {name}', { name: item.name })}
                                type="number"
                                min="0"
                                max={remaining}
                                step="0.01"
                                value={receiptQuantities[item.id] ?? ''}
                                onChange={(event) => setReceiptQuantities((current) => ({ ...current, [item.id]: event.target.value }))}
                                disabled={remaining <= 0 || req.status === 'completed'}
                                className="field h-10 min-w-0 !px-2 !py-0 text-right"
                              />
                            </div>
                          </>
                        ) : (
                          <>
                            <span className="hidden text-right text-sm text-[var(--ink-soft)] sm:block">
                              {Number(item.quantity).toLocaleString()} {item.unit}
                            </span>
                            <span className="hidden text-right text-sm text-[var(--ink-soft)] sm:block">
                              {item.estimated_unit_price != null ? formatCurrency(item.estimated_unit_price) : '—'}
                            </span>
                            <span className="text-right text-sm font-bold text-[var(--ink)]">{total > 0 ? formatCurrency(total) : '—'}</span>
                          </>
                        )}
                      </li>
                    )
                  })}
                </ul>
                </div>
                ))}
                {!isShopkeeper && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] px-4 pt-3">
                  <span className="text-sm text-[var(--ink-soft)]">
                    Items total
                    {itemsTotal > 0 && Math.abs(itemsTotal - Number(req.estimated_amount)) > 0.005 && ` · estimate ${formatCurrency(req.estimated_amount)}`}
                  </span>
                  <span className="text-xl font-black tracking-tight text-[var(--ink)]">{formatCurrency(itemsTotal)}</span>
                </div>}
              </>
            )}
            {isShopkeeper && ['purchased', 'partially_received'].includes(req.status) && items.length > 0 && (
              <div className="mt-5 border-t border-black/[0.06] pt-4">
                <Button onClick={handleReceive} loading={busy === 'receive'} className="w-full sm:w-auto">
                  <PackageCheck size={17} />
                  {t('Record received quantities')}
                </Button>
              </div>
            )}
          </section>

          <section className="rounded-[1.75rem] bg-white p-6 sm:p-8">
            <SectionTitle title={isShopkeeper ? t('Supplier') : 'Supplier & Proforma'} />
            {projectSuppliers.length ? (
              <div className="space-y-3">
                {projectSuppliers.map((supplier) => {
                  const project = requestProjects.find((row) => row.id === supplier.project_id)
                  const supplierItems = items.filter((item) => (item.project_id ?? req.project_id) === supplier.project_id)
                  const supplierTotal = supplierItems.reduce(
                    (sum, item) => sum + Number(item.quantity) * Number(item.estimated_unit_price ?? 0),
                    0,
                  )
                  const supplierProformas = (req.attachments ?? []).filter(
                    (attachment) =>
                      attachment.attachment_type === 'proforma' && attachment.project_id === supplier.project_id,
                  )
                  return (
                    <div key={supplier.project_id} className="rounded-2xl bg-[var(--canvas)] p-4">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold text-[var(--ink)]">{project?.name ?? supplier.project?.name ?? 'Project'}</p>
                        {!isShopkeeper && <p className="text-sm font-bold text-[var(--ink)]">{formatCurrency(supplierTotal)}</p>}
                      </div>
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <Meta label={t('Supplier')}>{supplier.supplier_name || t('Not provided')}</Meta>
                        <Meta label="Supplier address">{supplier.supplier_address || t('Not provided')}</Meta>
                        <Meta label="Supplier contact phone">
                          <CopyableValue value={supplier.supplier_phone} empty={t('Not provided')} label="phone number" />
                        </Meta>
                      </div>
                      {!isShopkeeper && supplierProformas.length > 0 && (
                        <div className="mt-4 flex flex-wrap gap-2 border-t border-black/[0.06] pt-4">
                          {supplierProformas.map((attachment) => (
                            <button
                              key={attachment.id}
                              type="button"
                              onClick={() => handleOpenDocument(attachment)}
                              className="focus-ring flex items-center gap-3 rounded-xl bg-white px-4 py-3 text-left"
                            >
                              <FileText size={17} className="text-[var(--accent)]" />
                              <span className="truncate text-sm font-medium text-[var(--ink)]">{attachment.file_name}</span>
                              <span className="shrink-0 text-xs text-slate-500">Open Proforma</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {seesPayment && !isShopkeeper && (supplier.payment_method || supplier.account_number || supplier.bank_name || supplier.payment_accounts?.length) && (
                        <div className="mt-4 space-y-2 border-t border-black/[0.06] pt-4">
                          <Meta label="Pay by">
                            {supplier.payment_method ? PAYMENT_METHOD_LABELS[supplier.payment_method] : paymentMethod ? PAYMENT_METHOD_LABELS[paymentMethod] : 'Not provided'}
                          </Meta>
                          {(supplier.payment_accounts?.length
                            ? supplier.payment_accounts
                            : [
                                {
                                  bank_name: supplier.bank_name ?? '',
                                  account_number: supplier.account_number ?? '',
                                  account_holder_name: supplier.account_holder_name ?? '',
                                  phone_number: supplier.phone_number ?? '',
                                },
                              ]
                          )
                            .filter((account) => account.bank_name || account.account_number || account.account_holder_name || account.phone_number)
                            .map((account, accIdx) => (
                              <div key={accIdx} className="grid grid-cols-1 gap-3 rounded-xl bg-white/60 p-3 sm:grid-cols-2 lg:grid-cols-4">
                                {supplier.payment_method !== 'telebirr' && <Meta label="Bank name">{account.bank_name || 'Not provided'}</Meta>}
                                <Meta label={supplier.payment_method === 'telebirr' ? 'Telebirr number' : 'Account number'}>
                                  <CopyableValue
                                    value={account.account_number}
                                    mono
                                    empty="Not provided"
                                    label={supplier.payment_method === 'telebirr' ? 'Telebirr number' : 'account number'}
                                  />
                                </Meta>
                                <Meta label="Account holder">{account.account_holder_name || 'Not provided'}</Meta>
                                <Meta label="Phone number">
                                  <CopyableValue value={account.phone_number} empty="Not provided" label="phone number" />
                                </Meta>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                  )
                })}
                {seesPayment && !isShopkeeper && !projectSuppliers.some((s) => s.payment_accounts?.length || s.account_number || s.bank_name) && (
                  <div className="space-y-3 rounded-2xl bg-[var(--canvas)] p-4">
                    <Meta label="Pay by">{paymentMethod ? PAYMENT_METHOD_LABELS[paymentMethod] : 'Not provided'}</Meta>
                    {(req.supplier_payment_accounts?.length
                      ? req.supplier_payment_accounts
                      : [
                          {
                            bank_name: req.supplier_bank_name ?? projectSuppliers[0]?.bank_name ?? '',
                            account_number: req.supplier_account_number ?? projectSuppliers[0]?.account_number ?? '',
                            account_holder_name: req.supplier_account_holder_name ?? '',
                            phone_number: req.supplier_phone_number ?? '',
                          },
                        ]
                    )
                      .filter(
                        (account) =>
                          account.bank_name ||
                          account.account_number ||
                          account.account_holder_name ||
                          account.phone_number,
                      )
                      .map((account, index) => (
                        <div key={index} className="grid grid-cols-1 gap-3 border-t border-black/[0.06] pt-3 sm:grid-cols-2 lg:grid-cols-4">
                          {paymentMethod !== 'telebirr' && <Meta label="Bank name">{account.bank_name || 'Not provided'}</Meta>}
                          <Meta label={paymentMethod === 'telebirr' ? 'Telebirr number' : 'Account number'}>
                            <CopyableValue
                              value={account.account_number}
                              mono
                              empty="Not provided"
                              label={paymentMethod === 'telebirr' ? 'Telebirr number' : 'account number'}
                            />
                          </Meta>
                          <Meta label="Account holder">{account.account_holder_name || 'Not provided'}</Meta>
                          <Meta label="Phone number">
                            <CopyableValue value={account.phone_number} empty="Not provided" label="phone number" />
                          </Meta>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Meta label={t('Supplier')}>{req.vendor_name || t('Not provided')}</Meta>
                  <Meta label={t('Supplier location')}>{req.vendor_location || t('Not provided')}</Meta>
                  {!isShopkeeper && req.proforma_amount != null && (
                    <Meta label="Proforma amount">{formatCurrency(req.proforma_amount)}</Meta>
                  )}
                </div>
                {seesPayment && !isShopkeeper && (
                  <div className="mt-4 space-y-3 rounded-2xl bg-[var(--canvas)] p-4">
                    <Meta label="Pay by">{paymentMethod ? PAYMENT_METHOD_LABELS[paymentMethod] : 'Not provided'}</Meta>
                    {(req.supplier_payment_accounts?.length
                      ? req.supplier_payment_accounts
                      : [
                          {
                            bank_name: req.supplier_bank_name ?? '',
                            account_number: req.supplier_account_number ?? '',
                            account_holder_name: req.supplier_account_holder_name ?? '',
                            phone_number: req.supplier_phone_number ?? '',
                          },
                        ]
                    )
                      .filter(
                        (account) =>
                          account.bank_name ||
                          account.account_number ||
                          account.account_holder_name ||
                          account.phone_number,
                      )
                      .map((account, index) => (
                        <div key={index} className="grid grid-cols-1 gap-3 border-t border-black/[0.06] pt-3 sm:grid-cols-2 lg:grid-cols-4">
                          {paymentMethod !== 'telebirr' && <Meta label="Bank name">{account.bank_name || 'Not provided'}</Meta>}
                          <Meta label={paymentMethod === 'telebirr' ? 'Telebirr number' : 'Account number'}>
                            <CopyableValue
                              value={account.account_number}
                              mono
                              empty="Not provided"
                              label={paymentMethod === 'telebirr' ? 'Telebirr number' : 'account number'}
                            />
                          </Meta>
                          <Meta label="Account holder">{account.account_holder_name || 'Not provided'}</Meta>
                          <Meta label="Phone number">
                            <CopyableValue value={account.phone_number} empty="Not provided" label="phone number" />
                          </Meta>
                        </div>
                      ))}
                  </div>
                )}
              </>
            )}
            {!isShopkeeper && !projectSuppliers.length && req.attachments?.some((attachment) => attachment.attachment_type === 'proforma') && (
              <div className="mt-4 border-t border-black/[0.06] pt-4">
                {req.attachments
                  .filter((attachment) => attachment.attachment_type === 'proforma')
                  .map((attachment) => (
                    <button
                      key={attachment.id}
                      type="button"
                      onClick={() => handleOpenDocument(attachment)}
                      className="focus-ring flex items-center gap-3 rounded-2xl bg-[var(--canvas)] px-4 py-3 text-left"
                    >
                      <FileText size={17} className="text-[var(--accent)]" />
                      <span className="truncate text-sm font-medium text-[var(--ink)]">{attachment.file_name}</span>
                      <span className="shrink-0 text-xs text-slate-500">Open Proforma</span>
                    </button>
                  ))}
              </div>
            )}
          </section>

          {!isShopkeeper && <section className="rounded-[1.75rem] bg-white p-6 sm:p-8">
            <SectionTitle title="Documents" count={req.attachments?.length ?? 0} />
            <div className="space-y-2">
              {req.attachments && req.attachments.length > 0 ? (
                req.attachments.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => handleOpenDocument(a)}
                    className="focus-ring group flex w-full items-center gap-3 rounded-2xl bg-[var(--canvas)] px-4 py-3 text-left transition-colors hover:bg-[#ebe7e2]"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[var(--accent)]">
                      <FileText size={17} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[var(--ink)]">{a.file_name}</p>
                      <p className="truncate text-xs text-slate-500">
                        {ATTACHMENT_TYPE_LABELS[a.attachment_type]}
                        {a.file_size ? ` · ${formatBytes(a.file_size)}` : ''} · {a.uploaded_by_profile?.full_name ?? 'Unknown'}
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-[var(--ink)] opacity-0 transition-opacity group-hover:opacity-100">Open</span>
                  </button>
                ))
              ) : (
                <p className="text-sm text-slate-500">No documents uploaded yet.</p>
              )}
            </div>

            <div className="mt-4 flex flex-col gap-2 border-t border-black/[0.06] pt-4 sm:flex-row">
              <select aria-label="Document type" value={uploadType} onChange={(e) => setUploadType(e.target.value as AttachmentType)} className="field h-11 !py-0 sm:w-44">
                {Object.entries(ATTACHMENT_TYPE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
              {uploadType === 'proforma' && (
                <select
                  aria-label="Project for Proforma"
                  value={uploadProjectId || req.project_id}
                  onChange={(e) => setUploadProjectId(e.target.value)}
                  className="field h-11 !py-0 sm:w-52"
                >
                  {requestProjects.map((project) => (
                    <option key={project.id} value={project.id}>{project.name}</option>
                  ))}
                </select>
              )}
              <FilePick file={uploadFile} onFile={pickFile(setUploadFile)} />
              <Button variant="outline" onClick={handleUploadDocument} loading={uploadBusy}>
                <Upload size={16} />
                Upload
              </Button>
            </div>
          </section>}
        </div>

        {/* ── Side column: actions first so approvers see them immediately ── */}
        <div className="order-1 min-w-0 space-y-4 lg:order-2">
          {editable && (
            <section className="panel-dark relative overflow-hidden rounded-[1.75rem] p-6">
              <div className="relative">
                <span className="rounded-full bg-[var(--sun)] px-3 py-1 text-xs font-semibold text-[var(--ink)]">
                  {req.status === 'draft' ? 'Draft' : 'Proforma received'}
                </span>
                <p className="mt-3 text-2xl leading-tight font-black text-white">Ready to submit?</p>
                <p className="mt-1 text-sm text-white/60">
                  {!hasProforma
                    ? 'Add priced items, complete supplier contact and payment details, and attach a Proforma for each project before submitting.'
                    : role === 'project_manager'
                      ? 'Finance reviews this request after you submit it.'
                      : 'Submit this request to the assigned Project Manager. Project Manager requests go directly to Finance.'}
                </p>
                <div className="mt-5 flex flex-col gap-2">
                  <Button variant="accent" onClick={handleSubmit} loading={busy === 'submit'} disabled={!hasProforma} className="h-12">
                    <Send size={17} />
                    Submit for review
                  </Button>
                  <Link
                    to={{ search: `?edit=${req.id}` }}
                    className="focus-ring inline-flex h-12 items-center justify-center gap-2 rounded-full border border-white/20 px-5 text-sm font-semibold text-white transition-colors hover:bg-white/10"
                  >
                    <Pencil size={16} />
                    Edit request
                  </Link>
                  <Button variant="ghost" onClick={handleDelete} loading={busy === 'delete'} className="text-white/70 hover:!bg-white/10 hover:text-white">
                    <Trash2 size={16} />
                    Delete draft
                  </Button>
                </div>
              </div>
            </section>
          )}

          {canAct && (
            <section className="panel-dark relative overflow-hidden rounded-[1.75rem] p-6">
              <div className="relative">
                <span className="rounded-full bg-[var(--sun)] px-3 py-1 text-xs font-semibold text-[var(--ink)]">Your turn</span>
                <p className="mt-3 text-2xl leading-tight font-black text-white">Review this request</p>
                {canSetAmount && (
                  <label className="mt-4 block">
                    <span className="text-xs text-white/60">Approved amount · Proforma</span>
                    <span className="mt-1.5 flex items-center gap-1 rounded-2xl bg-white/10 px-4 py-2.5 focus-within:ring-2 focus-within:ring-[var(--sun)]">
                      <span className="text-sm font-bold text-white/50">ETB</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={approvedInput}
                        onChange={(e) => setApprovedAmount(e.target.value)}
                        className="w-full min-w-0 bg-transparent text-lg font-bold text-white outline-none"
                      />
                    </span>
                  </label>
                )}
                <div className="mt-5 flex flex-col gap-2">
                  <Button variant="accent" onClick={handleApprove} loading={busy === 'approve'} className="h-12">
                    <Check size={18} strokeWidth={2.5} />
                    Approve
                  </Button>
                  <Button onClick={handleReject} loading={busy === 'reject'} className="h-12 !bg-transparent text-white/70 hover:!bg-white/10 hover:text-white">
                    <XIcon size={16} />
                    Reject
                  </Button>
                </div>
              </div>
            </section>
          )}

          <WaitlistPanel req={req} profileId={profile?.id} canReview={myTurn && !isRequester} onChanged={load} />

          {myTurn && isRequester && (
            <section className="flex items-start gap-3 rounded-[1.75rem] bg-[var(--sun-soft)] p-5 text-sm text-[var(--ink)]">
              <ShieldCheck size={18} className="mt-0.5 shrink-0" />
              <p>This is your own request, so another {myStage ? STAGE_LABELS[myStage] : ''} reviewer has to approve it.</p>
            </section>
          )}

          {req.status === 'approved' && canPurchase && (
            <section className="rounded-[1.75rem] bg-white p-6">
              <SectionTitle title="Record purchase" />
              <div className="space-y-2">
                <input
                  value={purchaseAmount}
                  onChange={(e) => setPurchaseAmount(e.target.value)}
                  placeholder={`Actual amount paid (${formatCurrency(req.approved_amount ?? req.estimated_amount)} approved)`}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  className="field"
                />
                <FilePick file={receiptFile} onFile={pickFile(setReceiptFile)} label="Attach receipt (optional)" />
                <label className="flex cursor-pointer items-center gap-2 rounded-2xl bg-[var(--canvas)] px-4 py-3 text-sm text-[var(--ink)]">
                  <input type="checkbox" checked={onCredit} onChange={(e) => setOnCredit(e.target.checked)} className="size-4 accent-[var(--ink)]" />
                  Bought on credit (pay the supplier later)
                </label>
                {onCredit && (
                  <div>
                    <span className="mb-1.5 block text-xs text-slate-500">Pay by (optional)</span>
                    <CalendarDateField value={creditDueDate} onChange={setCreditDueDate} min={toIsoDateString(new Date())} showHint={false} />
                  </div>
                )}
                <Button onClick={handleRecordPurchase} loading={busy === 'purchase'} className="w-full">
                  Record purchase
                </Button>
              </div>
            </section>
          )}

          {req.on_credit && (
            <section
              className={clsx(
                'rounded-[1.75rem] p-5 text-sm text-[var(--ink)]',
                req.credit_paid_at ? 'bg-white' : 'bg-[var(--sun-soft)]',
              )}
            >
              <div className="flex items-start gap-3">
                <CreditCard size={18} className="mt-0.5 shrink-0" />
                <div className="min-w-0 space-y-1">
                  {req.credit_paid_at ? (
                    <>
                      <p className="font-semibold">Credit purchase: paid</p>
                      <p>
                        {req.credit_paid_by_name ?? 'Finance'} paid the supplier on {formatDateWithEthiopian(req.credit_paid_at)}.
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="font-semibold">Bought on credit: not paid yet</p>
                      <p>
                        The supplier is still owed {formatCurrency(Number(req.actual_amount ?? 0))}
                        {req.credit_due_date && <>, due {formatDateWithEthiopian(req.credit_due_date)}</>}.
                      </p>
                    </>
                  )}
                </div>
              </div>
              {!req.credit_paid_at && role === 'finance' && (
                <Button onClick={handleMarkPaid} loading={busy === 'paid'} className="mt-4 w-full">
                  Mark as paid
                </Button>
              )}
            </section>
          )}

          <TransportPanel req={req} profileId={profile?.id} role={role} onChanged={load} />

          {showPaymentReceipts && (
            <section className="rounded-[1.75rem] bg-white p-6">
              <SectionTitle title="Payment receipts" count={paymentReceipts.length} />
              <p className="mb-3 text-sm text-[var(--ink-soft)]">
                Attach the bank slip, Telebirr screenshot or receipt PDF for this payment.
              </p>
              {paymentReceipts.length > 0 && (
                <ul className="mb-3 space-y-2">
                  {paymentReceipts.map((attachment) => (
                    <li key={attachment.id}>
                      <button
                        type="button"
                        onClick={() => handleOpenDocument(attachment)}
                        className="focus-ring flex w-full items-center gap-3 rounded-2xl bg-[var(--canvas)] px-4 py-3 text-left transition-colors hover:bg-[#ebe7e2]"
                      >
                        <ReceiptText size={17} className="shrink-0 text-[var(--accent)]" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-[var(--ink)]">{attachment.file_name}</span>
                          <span className="block truncate text-xs text-slate-500">
                            {format(new Date(attachment.uploaded_at), 'MMM d, yyyy')}
                            {attachment.file_size ? ` · ${formatBytes(attachment.file_size)}` : ''}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="space-y-2">
                <FilePick file={paymentReceipt} onFile={pickFile(setPaymentReceipt)} label="Choose a receipt, screenshot or PDF" />
                <Button variant="outline" onClick={handleUploadPaymentReceipt} loading={paymentReceiptBusy} className="w-full">
                  <Upload size={16} />
                  Upload receipt
                </Button>
              </div>
            </section>
          )}

          {canComplete && (
            <section className="rounded-[1.75rem] bg-white p-6">
              <SectionTitle title={t('Close it out')} />
              <p className="mb-4 text-sm text-[var(--ink-soft)]">{t('All item quantities are received. Mark the request complete.')}</p>
              <Button onClick={handleComplete} loading={busy === 'complete'} className="w-full">
                {t('Mark as completed')}
              </Button>
            </section>
          )}

          {!isShopkeeper && (
            <section className="rounded-[1.75rem] bg-white p-6">
              <SectionTitle title="Activity history" />
              {history.length === 0 ? (
                <p className="text-sm text-slate-500">No audit events for this request yet.</p>
              ) : (
                <ol className="space-y-4">
                  {history.map((event) => (
                    <li key={event.id} className="flex gap-3">
                      <Avatar
                        initials={event.actor?.avatar_initials ?? 'SY'}
                        size={32}
                        src={event.actor?.avatar_url}
                        index={event.actor?.full_name.length}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-[var(--ink)]">{event.actor?.full_name ?? 'System'}</p>
                        <p className="text-sm text-slate-500">{event.description}</p>
                        <p className="mt-1 text-xs text-slate-400">{format(new Date(event.created_at), 'MMM d, yyyy · h:mm a')}</p>
                        {(event.waiting_time || event.total_time) && (
                          <p className="mt-0.5 text-xs text-[var(--ink-soft)]">
                            {event.waiting_time ? `Waiting time · ${event.waiting_time}` : null}
                            {event.waiting_time && event.total_time ? ' · ' : null}
                            {event.total_time ? `Total time · ${event.total_time}` : null}
                          </p>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
              {(role === 'admin' || role === 'ceo') && (
                <Link
                  to={`/audit?entity_type=purchase_request&entity_id=${req.id}`}
                  className="mt-4 inline-block text-xs font-semibold text-[var(--ink)] underline underline-offset-2"
                >
                  Open in Audit log
                </Link>
              )}
            </section>
          )}

          {!isShopkeeper && (
            <section className="rounded-[1.75rem] bg-white p-6">
              <SectionTitle title="Approval trail" />
              {timeline.totalText && (
                <p className="mb-5 text-xs font-medium tracking-wide text-slate-500">{timeline.totalText}</p>
              )}
              <ol className="space-y-5">
                {timeline.steps.map((step, i) => {
                  const last = i === timeline.steps.length - 1
                  if (step.kind === 'submitted') {
                    return (
                      <li key={step.key} className="relative flex gap-3">
                        {!last && <span className="absolute top-10 bottom-[-1.25rem] left-[1.1rem] w-px bg-black/10" />}
                        <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#d3efdf] text-[#1e8c66]">
                          <Send size={15} strokeWidth={2.5} />
                        </span>
                        <div className="min-w-0 pt-0.5">
                          <p className="text-sm font-semibold text-[var(--ink)]">Submitted</p>
                          <p className="text-xs text-slate-500">
                            {format(new Date(step.at), 'MMM d, yyyy · h:mm a')}
                          </p>
                        </div>
                      </li>
                    )
                  }

                  const { decision, current, approval, label, durationText } = step
                  return (
                    <li key={step.key} className="relative flex gap-3">
                      {!last && <span className="absolute top-10 bottom-[-1.25rem] left-[1.1rem] w-px bg-black/10" />}
                      <span
                        className={clsx(
                          'relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
                          decision === 'approved' && 'bg-[#d3efdf] text-[#1e8c66]',
                          decision === 'rejected' && 'bg-[var(--accent-soft)] text-[var(--accent)]',
                          decision === 'pending' && (current ? 'bg-[var(--sun)] text-[var(--ink)]' : 'bg-[var(--canvas)] text-slate-400'),
                        )}
                      >
                        {decision === 'approved' ? (
                          <Check size={16} strokeWidth={3} />
                        ) : decision === 'rejected' ? (
                          <XIcon size={16} strokeWidth={3} />
                        ) : current ? (
                          <Clock size={16} />
                        ) : (
                          <ShieldCheck size={16} />
                        )}
                      </span>
                      <div className="min-w-0 pt-0.5">
                        <p className="text-sm font-semibold text-[var(--ink)]">{label}</p>
                        <p className="text-xs text-slate-500">
                          {decision === 'pending'
                            ? current
                              ? 'Waiting on review'
                              : EDITABLE_STATUSES.includes(req.status)
                                ? 'Starts after submission'
                                : 'Not reached yet'
                            : `${decision === 'approved' ? 'Approved' : 'Rejected'}${
                                approval?.reviewer ? ` by ${approval.reviewer.full_name}` : ''
                              }${
                                approval?.decided_at
                                  ? ` · ${format(new Date(approval.decided_at), 'MMM d, yyyy · h:mm a')}`
                                  : ''
                              }`}
                        </p>
                        {durationText && (
                          <p className="mt-0.5 text-xs text-[var(--ink-soft)]">{durationText}</p>
                        )}
                        {approval?.comments && (
                          <p className="mt-1 text-xs text-[var(--ink-soft)] italic">“{approval.comments}”</p>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ol>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

function CopyableValue({
  value,
  empty = 'Not provided',
  label,
  mono = false,
}: {
  value?: string | null
  empty?: string
  /** Short name for aria / toast, e.g. "account number" */
  label: string
  mono?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const text = value?.trim() ?? ''
  if (!text) return <>{empty}</>

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      notify.success(`Copied ${label}`)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      notify.warning(`Could not copy ${label}`)
    }
  }

  return (
    <span className="inline-flex max-w-full items-center gap-1.5">
      <span className={clsx('min-w-0 truncate', mono && 'font-mono tracking-wide')}>{text}</span>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          void copy()
        }}
        className="focus-ring inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-black/[0.05] hover:text-[var(--ink)]"
        aria-label={copied ? `Copied ${label}` : `Copy ${label}`}
        title={copied ? 'Copied' : `Copy ${label}`}
      >
        {copied ? <Check size={14} className="text-[#1e8c66]" /> : <Copy size={14} />}
      </button>
    </span>
  )
}

function Meta({
  label,
  children,
  hint,
  emphasize = false,
}: {
  label: string
  children: ReactNode
  /** Full text shown on hover when the row is truncated */
  hint?: string
  emphasize?: boolean
}) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-slate-500">{label}</p>
      <div className="group relative mt-1 min-w-0">
        <div
          className={clsx(
            'overflow-x-auto whitespace-nowrap [scrollbar-width:thin] text-[var(--ink)]',
            emphasize ? 'text-base font-black tracking-tight' : 'text-sm font-semibold',
          )}
        >
          {children}
        </div>
        {hint ? (
          <div
            role="tooltip"
            className="pointer-events-none absolute left-0 top-[calc(100%+0.35rem)] z-30 hidden max-w-[16rem] rounded-lg bg-[var(--ink)] px-2.5 py-1.5 text-xs leading-snug font-medium text-white shadow-lg group-hover:block"
          >
            {hint}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function SectionTitle({ title, count, action }: { title: string; count?: number; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center gap-2.5">
      <h2 className="text-xl font-bold text-[var(--ink)]">{title}</h2>
      {count !== undefined && (
        <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-[var(--canvas)] px-2 text-xs font-medium text-[var(--ink)]">{count}</span>
      )}
      {action && <div className="ml-auto">{action}</div>}
    </div>
  )
}

function FilePick({ file, onFile, label = 'Choose a file' }: { file: File | null; onFile: (f: File | null) => void; label?: string }) {
  return (
    <label className="field flex h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 !py-0 hover:border-black/20">
      <Paperclip size={16} className="shrink-0 text-slate-400" />
      <span className={clsx('min-w-0 flex-1 truncate', !file && 'text-slate-400')}>{file ? file.name : label}</span>
      {file && <span className="shrink-0 text-xs text-slate-400">{formatBytes(file.size)}</span>}
      {file && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault()
            onFile(null)
          }}
          aria-label="Remove file"
          className="text-slate-400 hover:text-[var(--ink)]"
        >
          <XIcon size={14} />
        </button>
      )}
      <input
        type="file"
        accept={ACCEPT_ATTR}
        className="sr-only"
        onChange={(e) => {
          onFile(e.target.files?.[0] ?? null)
          e.target.value = ''
        }}
      />
    </label>
  )
}
