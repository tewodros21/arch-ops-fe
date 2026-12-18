import type { Approval, ApprovalDecision, ApprovalStage, RequestStatus } from '@/types'

/**
 * Compact duration for tight UI (hero Total time + trail).
 * At most two units so it fits: 45m · 1h 10m · 1d 4h · 1w 2d
 */
export function formatDurationCompact(ms: number): string {
  const clamped = Math.max(0, ms)
  const totalMins = Math.floor(clamped / 60_000)
  if (totalMins < 1) return clamped > 0 ? '<1m' : '0m'
  if (totalMins < 60) return `${totalMins}m`

  const hours = Math.floor(totalMins / 60)
  const mins = totalMins % 60
  if (hours < 24) return mins ? `${hours}h ${mins}m` : `${hours}h`

  const days = Math.floor(hours / 24)
  const remHours = hours % 24
  if (days < 7) return remHours ? `${days}d ${remHours}h` : `${days}d`

  const weeks = Math.floor(days / 7)
  const remDays = days % 7
  return remDays ? `${weeks}w ${remDays}d` : `${weeks}w`
}

export type TrailEntry = {
  key: string
  stage: ApprovalStage
  label: string
  approval?: Approval
}

export type TimelineStageStep = {
  kind: 'stage'
  key: string
  stage: ApprovalStage
  label: string
  approval?: Approval
  decision: ApprovalDecision
  current: boolean
  /** Pending: "Waiting time · 5m". Done: "Waiting time was · 5m". */
  durationText: string | null
}

export type TimelineSubmittedStep = {
  kind: 'submitted'
  key: 'submitted'
  at: string
}

export type TimelineStep = TimelineSubmittedStep | TimelineStageStep

export type ApprovalTimeline = {
  /** e.g. "Total time to approve · 1d 4h" — null before submit */
  totalText: string | null
  /** Hero meta next to Submitted: short label + duration value */
  totalMeta: { label: string; value: string } | null
  steps: TimelineStep[]
}

const APPROVAL_DONE: RequestStatus[] = ['approved', 'purchased', 'partially_received', 'completed']
const IN_REVIEW: RequestStatus[] = ['awaiting_pm', 'awaiting_finance']

function parseTime(value: string | null | undefined): number | null {
  if (!value) return null
  const t = new Date(value).getTime()
  return Number.isFinite(t) ? t : null
}

/**
 * Clock start for a trail row.
 * Same-stage rows (e.g. two project PMs) run in parallel — they share one start
 * (submit, or when the previous *different* stage finished), so approving both
 * at once does not make the second show 0m.
 * The next stage (Finance) starts when the last parallel approval in the prior
 * stage was decided (max decided_at in that group).
 */
function stepStartMs(trail: TrailEntry[], index: number, submittedMs: number | null): number | null {
  const stage = trail[index]?.stage
  let i = index - 1
  while (i >= 0 && trail[i]?.stage === stage) i -= 1
  if (i < 0) return submittedMs

  const prevStage = trail[i]?.stage
  const groupEnds: number[] = []
  while (i >= 0 && trail[i]?.stage === prevStage) {
    const decided = parseTime(trail[i]?.approval?.decided_at)
    if (decided != null) groupEnds.push(decided)
    i -= 1
  }
  if (groupEnds.length) return Math.max(...groupEnds)
  return submittedMs
}

/** Average of compact duration strings like 45m / 2h 15m / 1d 4h / 1w 2d. */
export function averageCompactDuration(values: string[]): string {
  if (!values.length) return '0m'
  const totalMs = values.reduce((sum, value) => sum + parseCompactDurationMs(value), 0)
  return formatDurationCompact(totalMs / values.length)
}

function parseCompactDurationMs(value: string): number {
  const parts = value.trim().split(/\s+/)
  let ms = 0
  for (const part of parts) {
    if (part === '<1m') {
      ms += 30_000
      continue
    }
    const match = /^(\d+)([mhdw])$/.exec(part)
    if (!match) continue
    const amount = Number(match[1])
    const unit = match[2]
    if (unit === 'm') ms += amount * 60_000
    else if (unit === 'h') ms += amount * 3_600_000
    else if (unit === 'd') ms += amount * 86_400_000
    else if (unit === 'w') ms += amount * 7 * 86_400_000
  }
  return ms
}

/** Compact total time for list rows (uses approvals when present, else updated_at). */
export function purchaseRequestTotalTime(
  request: {
    status: RequestStatus
    submitted_at?: string | null
    updated_at?: string
    approvals?: Approval[] | null
  },
  now: Date = new Date(),
): string | null {
  const submittedMs = parseTime(request.submitted_at)
  if (submittedMs == null) return null

  if (IN_REVIEW.includes(request.status)) {
    return formatDurationCompact(now.getTime() - submittedMs)
  }

  if (APPROVAL_DONE.includes(request.status) || request.status === 'rejected') {
    const decided = (request.approvals ?? [])
      .map((row) => parseTime(row.decided_at))
      .filter((t): t is number => t != null)
    const endMs = decided.length
      ? Math.max(...decided)
      : parseTime(request.updated_at)
    if (endMs == null) return null
    return formatDurationCompact(endMs - submittedMs)
  }

  return null
}

/**
 * Build Approval trail milestones + durations from submitted_at and existing trail rows.
 */
export function buildApprovalTimeline(input: {
  submittedAt?: string | null
  status: RequestStatus
  trail: TrailEntry[]
  currentStage: ApprovalStage | null
  now?: Date
}): ApprovalTimeline {
  const nowMs = (input.now ?? new Date()).getTime()
  const submittedMs = parseTime(input.submittedAt)
  const steps: TimelineStep[] = []

  if (submittedMs != null && input.submittedAt) {
    steps.push({ kind: 'submitted', key: 'submitted', at: input.submittedAt })
  }

  for (let i = 0; i < input.trail.length; i += 1) {
    const entry = input.trail[i]
    const decision: ApprovalDecision = entry.approval?.decision ?? 'pending'
    const current = input.currentStage === entry.stage && decision === 'pending'
    const startMs = stepStartMs(input.trail, i, submittedMs)
    const decidedMs = parseTime(entry.approval?.decided_at)

    let durationText: string | null = null
    if (decision === 'approved' || decision === 'rejected') {
      if (startMs != null && decidedMs != null) {
        durationText = `Waiting time was · ${formatDurationCompact(decidedMs - startMs)}`
      }
    } else if (current && startMs != null) {
      durationText = `Waiting time · ${formatDurationCompact(nowMs - startMs)}`
    }

    steps.push({
      kind: 'stage',
      key: entry.key,
      stage: entry.stage,
      label: entry.label,
      approval: entry.approval,
      decision,
      current,
      durationText,
    })
  }

  let totalText: string | null = null
  let totalMeta: ApprovalTimeline['totalMeta'] = null
  if (submittedMs != null) {
    if (APPROVAL_DONE.includes(input.status) || input.status === 'rejected') {
      const decidedTimes = input.trail
        .map((row) => parseTime(row.approval?.decided_at))
        .filter((t): t is number => t != null)
      const endMs = decidedTimes.length ? Math.max(...decidedTimes) : null
      if (endMs != null) {
        const value = formatDurationCompact(endMs - submittedMs)
        totalText = `Total time for this request · ${value}`
        totalMeta = { label: 'Total time', value }
      }
    } else if (IN_REVIEW.includes(input.status)) {
      const value = formatDurationCompact(nowMs - submittedMs)
      totalText = `Total time for this request · ${value}`
      totalMeta = { label: 'Total time', value }
    }
  }

  return { totalText, totalMeta, steps }
}
