import { useState } from 'react'
import { Clock, Hourglass } from 'lucide-react'
import { Button, CalendarDateField } from '@/components/ui'
import { notify } from '@/lib/notify'
import { unwaitlistRequest, waitlistRequest } from '@/lib/workflow'
import type { PurchaseRequest } from '@/types'
import { formatDateWithEthiopian, toIsoDateString } from '@/utils'

const DEFAULT_DAYS = 3
const MAX_DAYS = 60

function isoInDays(days: number) {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return toIsoDateString(d)
}

/**
 * Waitlist for PM and Finance reviewers: park a request to decide later and get a daily
 * reminder from a chosen date. Only the person who waitlisted it can decide it or take it off.
 */
export function WaitlistPanel({
  req,
  profileId,
  canReview,
  onChanged,
}: {
  req: PurchaseRequest
  profileId: string | undefined
  /** It is this user's turn to approve or reject */
  canReview: boolean
  onChanged: () => void
}) {
  const [open, setOpen] = useState(false)
  const [remindOn, setRemindOn] = useState(() => isoInDays(DEFAULT_DAYS))
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const waitlist = req.waitlist

  async function put() {
    if (!remindOn) {
      notify.warning('Pick the date you want to be reminded')
      return
    }
    setBusy(true)
    const { error } = await waitlistRequest(req.id, remindOn, note.trim())
    setBusy(false)
    if (error) {
      notify.error(`Could not put this request on the waitlist: ${error}`)
      return
    }
    notify.success("On your waitlist. We'll remind you.")
    setOpen(false)
    setNote('')
    onChanged()
  }

  async function release() {
    setBusy(true)
    const { error } = await unwaitlistRequest(req.id)
    setBusy(false)
    if (error) {
      notify.error(`Could not take this request off the waitlist: ${error}`)
      return
    }
    notify.success('Taken off the waitlist')
    onChanged()
  }

  if (waitlist) {
    const mine = !!profileId && waitlist.by_id === profileId
    const canRelease = mine || (waitlist.by_id === null && canReview)
    const who = mine ? 'You' : (waitlist.by_name ?? 'A reviewer')
    return (
      <section className="rounded-[1.75rem] bg-[var(--sun-soft)] p-5 text-sm text-[var(--ink)]">
        <div className="flex items-start gap-3">
          <Hourglass size={18} className="mt-0.5 shrink-0" />
          <div className="min-w-0 space-y-1.5">
            <p className="font-semibold">On the waitlist</p>
            <p>
              {who} put this request on the waitlist on {formatDateWithEthiopian(waitlist.at)}.
              {waitlist.remind_on && mine && <> Reminders start {formatDateWithEthiopian(waitlist.remind_on)}.</>}
            </p>
            {waitlist.note && <p className="rounded-xl bg-white/60 px-3 py-2 whitespace-pre-wrap">{waitlist.note}</p>}
            {mine && <p className="text-[var(--ink-soft)]">Approve or reject it when you're ready, or take it off the waitlist.</p>}
            {!mine && waitlist.by_name && canReview && (
              <p className="text-[var(--ink-soft)]">Only {waitlist.by_name} can decide it or take it off the waitlist.</p>
            )}
          </div>
        </div>
        {canRelease && (
          <Button onClick={() => void release()} loading={busy} className="mt-4 w-full">
            Take off waitlist
          </Button>
        )}
      </section>
    )
  }

  if (!canReview) return null

  return (
    <section className="rounded-[1.75rem] bg-white p-5 text-sm text-[var(--ink)]">
      {!open ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-[var(--ink-soft)]">Not ready to decide yet?</p>
          <Button variant="outline" onClick={() => setOpen(true)} className="shrink-0">
            <Clock size={16} />
            Put on waitlist
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="font-semibold">Put on waitlist</p>
          <p className="text-[var(--ink-soft)]">Only you can decide it or take it off. You'll get a reminder every day from this date.</p>
          <div>
            <span className="mb-1.5 block text-xs text-slate-500">Remind me on</span>
            <CalendarDateField value={remindOn} onChange={setRemindOn} min={isoInDays(0)} showHint={false} />
            {remindOn > isoInDays(MAX_DAYS) && <p className="mt-1 text-xs text-[var(--accent)]">Pick a date within {MAX_DAYS} days.</p>}
          </div>
          <label className="block">
            <span className="mb-1.5 block text-xs text-slate-500">Note (optional)</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 500))}
              rows={2}
              placeholder="e.g. Waiting for the site survey"
              className="field resize-none"
            />
          </label>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy} className="flex-1">
              Cancel
            </Button>
            <Button onClick={() => void put()} loading={busy} disabled={!remindOn || remindOn > isoInDays(MAX_DAYS)} className="flex-1">
              Put on waitlist
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
