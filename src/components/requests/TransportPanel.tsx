import { useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { ArrowRight, Check, Truck, X as XIcon } from 'lucide-react'
import { Button, CalendarDateField, useConfirm } from '@/components/ui'
import { notify } from '@/lib/notify'
import { cancelTransport, decideTransport, requestTransport } from '@/lib/workflow'
import type { PurchaseRequest, Role, TransportRequest, TransportStatus } from '@/types'
import { formatCurrency, formatDateWithEthiopian, toIsoDateString } from '@/utils'

/** Transport can be requested once Finance has recorded the purchase */
const PURCHASED = ['purchased', 'partially_received', 'completed']

const STATUS_STYLE: Record<TransportStatus, { label: string; className: string }> = {
  pending: { label: 'Waiting for Finance', className: 'bg-[var(--sun-soft)] text-[var(--ink)]' },
  approved: { label: 'Approved & funded', className: 'bg-emerald-50 text-emerald-700' },
  rejected: { label: 'Rejected', className: 'bg-red-50 text-red-700' },
}

/**
 * Transport requests for a purchased request. The Site Engineer asks for transport of the goods;
 * Finance approves (and funds) or rejects it. One request can wait for Finance at a time.
 */
export function TransportPanel({
  req,
  profileId,
  role,
  onChanged,
}: {
  req: PurchaseRequest
  profileId: string | undefined
  role: Role | undefined
  onChanged: () => void
}) {
  const transports = req.transport_requests ?? []
  const [formOpen, setFormOpen] = useState(false)
  const purchased = PURCHASED.includes(req.status)
  const canRequest = role === 'site_engineer' && purchased && !transports.some((t) => t.status === 'pending')

  if (!purchased && transports.length === 0) return null
  if (transports.length === 0 && !canRequest) return null

  return (
    <section className="rounded-[1.75rem] bg-white p-6 text-sm text-[var(--ink)]">
      <div className="mb-3 flex items-center gap-2">
        <Truck size={18} />
        <h2 className="text-base font-bold">Transport</h2>
      </div>
      {transports.length > 0 && (
        <ul className="mb-3 space-y-3">
          {transports.map((transport) => (
            <TransportRow key={transport.id} transport={transport} profileId={profileId} role={role} onChanged={onChanged} />
          ))}
        </ul>
      )}
      {canRequest &&
        (formOpen ? (
          <TransportForm req={req} onClose={() => setFormOpen(false)} onChanged={onChanged} />
        ) : (
          <div className="flex items-center justify-between gap-3">
            <p className="text-[var(--ink-soft)]">Need the goods moved to site?</p>
            <Button variant="outline" onClick={() => setFormOpen(true)} className="shrink-0">
              <Truck size={16} />
              Request transport
            </Button>
          </div>
        ))}
    </section>
  )
}

function TransportRow({
  transport,
  profileId,
  role,
  onChanged,
}: {
  transport: TransportRequest
  profileId: string | undefined
  role: Role | undefined
  onChanged: () => void
}) {
  const confirm = useConfirm()
  const [amount, setAmount] = useState(String(Number(transport.estimated_cost)))
  const [busy, setBusy] = useState<string | null>(null)
  const pending = transport.status === 'pending'
  const style = STATUS_STYLE[transport.status]

  async function run(key: string, action: () => Promise<{ error: string | null }>, done: string, failed: string) {
    setBusy(key)
    const { error } = await action()
    setBusy(null)
    if (error) {
      notify.error(`${failed}: ${error}`)
      return
    }
    notify.success(done)
    onChanged()
  }

  async function approve() {
    const funded = Number(amount)
    if (!funded || funded <= 0) {
      notify.warning('Enter the amount to fund')
      return
    }
    const comment = await confirm({
      title: 'Approve this transport?',
      body: (
        <>
          You fund <strong className="font-semibold text-[var(--ink)]">{formatCurrency(funded)}</strong> for moving the goods.
        </>
      ),
      confirmLabel: 'Approve & fund',
      tone: 'accent',
      input: { label: 'Comment', placeholder: 'Optional', required: false },
    })
    if (comment === null) return
    await run('approve', () => decideTransport(transport.id, 'approve', comment, funded), 'Transport approved and funded', 'Could not approve the transport')
  }

  async function reject() {
    const reason = await confirm({
      title: 'Reject this transport request?',
      body: 'The Site Engineer will see your reason and can send a new request.',
      confirmLabel: 'Reject',
      tone: 'danger',
      input: { label: 'Reason', placeholder: 'Why is this rejected?', required: true },
    })
    if (reason === null) return
    await run('reject', () => decideTransport(transport.id, 'reject', reason), 'Transport request rejected', 'Could not reject the transport')
  }

  async function cancel() {
    const ok = await confirm({
      title: 'Cancel this transport request?',
      body: 'Finance will no longer see it.',
      confirmLabel: 'Cancel request',
      tone: 'danger',
    })
    if (!ok) return
    await run('cancel', () => cancelTransport(transport.id), 'Transport request cancelled', 'Could not cancel the transport request')
  }

  return (
    <li className="rounded-2xl bg-[var(--canvas)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="flex min-w-0 flex-wrap items-center gap-1.5 font-semibold">
          <span>{transport.pickup_location}</span>
          <ArrowRight size={14} className="shrink-0 text-slate-400" />
          <span>{transport.destination}</span>
        </p>
        <span className={clsx('rounded-full px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap', style.className)}>{style.label}</span>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-[var(--ink-soft)]">
        <dt>Estimated cost</dt>
        <dd className="text-right font-medium text-[var(--ink)]">{formatCurrency(Number(transport.estimated_cost))}</dd>
        {transport.approved_amount != null && (
          <>
            <dt>Funded</dt>
            <dd className="text-right font-medium text-[var(--ink)]">{formatCurrency(Number(transport.approved_amount))}</dd>
          </>
        )}
        {transport.transport_date && (
          <>
            <dt>Date</dt>
            <dd className="text-right">{formatDateWithEthiopian(transport.transport_date)}</dd>
          </>
        )}
        {transport.vehicle && (
          <>
            <dt>Vehicle</dt>
            <dd className="text-right">{transport.vehicle}</dd>
          </>
        )}
        <dt>Requested by</dt>
        <dd className="text-right">{transport.requester_name}</dd>
      </dl>
      {transport.notes && <p className="mt-2 rounded-xl bg-white/70 px-3 py-2 text-xs whitespace-pre-wrap">{transport.notes}</p>}
      {transport.reviewed_by_name && (
        <p className="mt-2 text-xs text-[var(--ink-soft)]">
          {transport.status === 'approved' ? 'Approved' : 'Rejected'} by {transport.reviewed_by_name}
          {transport.review_comment && <>: “{transport.review_comment}”</>}
        </p>
      )}

      {pending && role === 'finance' && (
        <div className="mt-3 space-y-2">
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Amount to fund"
            aria-label="Amount to fund"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            className="field"
          />
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => void reject()} loading={busy === 'reject'} disabled={!!busy} className="flex-1">
              <XIcon size={16} />
              Reject
            </Button>
            <Button variant="accent" onClick={() => void approve()} loading={busy === 'approve'} disabled={!!busy} className="flex-1">
              <Check size={16} />
              Approve & fund
            </Button>
          </div>
        </div>
      )}
      {pending && transport.requester_id === profileId && (
        <Button variant="ghost" onClick={() => void cancel()} loading={busy === 'cancel'} className="mt-2 w-full">
          Cancel request
        </Button>
      )}
    </li>
  )
}

function TransportForm({ req, onClose, onChanged }: { req: PurchaseRequest; onClose: () => void; onChanged: () => void }) {
  const [pickup, setPickup] = useState(req.vendor_location || req.vendor_name || '')
  const [destination, setDestination] = useState(req.project?.name ? `${req.project.name} site` : '')
  const [date, setDate] = useState('')
  const [vehicle, setVehicle] = useState('')
  const [cost, setCost] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const valid = pickup.trim() && destination.trim() && Number(cost) > 0

  async function submit() {
    if (!valid) {
      notify.warning('Fill in where from, where to and the estimated cost')
      return
    }
    setBusy(true)
    const { error } = await requestTransport(req.id, {
      pickup_location: pickup.trim(),
      destination: destination.trim(),
      transport_date: date || null,
      vehicle: vehicle.trim(),
      estimated_cost: Number(cost),
      notes: notes.trim(),
    })
    setBusy(false)
    if (error) {
      notify.error(`Could not send the transport request: ${error}`)
      return
    }
    notify.success('Transport request sent to Finance')
    onClose()
    onChanged()
  }

  return (
    <div className="space-y-3">
      <p className="font-semibold">Request transport</p>
      <p className="text-[var(--ink-soft)]">Finance reviews it and funds the transport.</p>
      <Field label="From (pickup)">
        <input value={pickup} onChange={(e) => setPickup(e.target.value.slice(0, 255))} placeholder="e.g. Supplier shop, Merkato" className="field" />
      </Field>
      <Field label="To (destination)">
        <input value={destination} onChange={(e) => setDestination(e.target.value.slice(0, 255))} placeholder="e.g. Project site" className="field" />
      </Field>
      <Field label="Estimated cost">
        <input value={cost} onChange={(e) => setCost(e.target.value)} type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" className="field" />
      </Field>
      <div>
        <span className="mb-1.5 block text-xs text-slate-500">Transport date (optional)</span>
        <CalendarDateField value={date} onChange={setDate} min={toIsoDateString(new Date())} showHint={false} />
      </div>
      <Field label="Vehicle (optional)">
        <input value={vehicle} onChange={(e) => setVehicle(e.target.value.slice(0, 120))} placeholder="e.g. Isuzu truck" className="field" />
      </Field>
      <Field label="Notes (optional)">
        <textarea value={notes} onChange={(e) => setNotes(e.target.value.slice(0, 1000))} rows={2} className="field resize-none" />
      </Field>
      <div className="flex gap-2">
        <Button variant="outline" onClick={onClose} disabled={busy} className="flex-1">
          Cancel
        </Button>
        <Button onClick={() => void submit()} loading={busy} disabled={!valid} className="flex-1">
          Send to Finance
        </Button>
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs text-slate-500">{label}</span>
      {children}
    </label>
  )
}
