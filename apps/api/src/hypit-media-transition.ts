import type { MediaOrder, Progress, Step, HypitLedger } from './canvas-assistant/hypit-ledger.js'
import { ensure, unchanged, validateProgress } from './hypit-media-record.js'

function forwardOnly(prev: Step, next: Step) {
  unchanged(prev.key, next.key)
  unchanged(prev.point, next.point)
  // A definitive non-acceptance can require a new write grant. An accepted job cannot switch targets.
  if (prev.executionId) unchanged(prev.writeId, next.writeId)
  unchanged(prev.executionId, next.executionId)
  unchanged(prev.usageId, next.usageId)
  unchanged(prev.usage, next.usage)
  unchanged(prev.hit, next.hit)
  unchanged(prev.image, next.image)
  if (!prev.status) return
  ensure(next.status)
  if (prev.status === 'running') ensure(next.status !== 'queued')
  else if (prev.status !== 'queued') unchanged(prev.status, next.status)
}

function complete(order: MediaOrder, p: Progress) {
  ensure(p.pages.length)
  if (order.action === 'tiles') ensure(p.jobs.every((j) => j.image))
}

function failed(p: Progress) {
  for (const [i, job] of p.jobs.entries()) {
    if (job.usage) continue
    // A failed render can follow successful MP-003 requests. Never release an ambiguous submission.
    ensure(i === p.jobs.length - 1 && !job.executionId && p.failure === 'media_submit_rejected')
  }
}

export function advanceProgress(
  order: MediaOrder,
  prev: Progress,
  next: Progress,
  state: Parameters<HypitLedger['save']>[2],
) {
  ensure(['running', 'pending', 'succeeded', 'failed'].includes(state))
  validateProgress(next, order)
  ensure(next.jobs.length >= prev.jobs.length && next.pages.length >= prev.pages.length)
  unchanged(prev.clock, next.clock)
  unchanged(prev.duration, next.duration)
  unchanged(prev.truncated, next.truncated)
  for (const [index, job] of prev.jobs.entries()) forwardOnly(job, next.jobs[index]!)
  for (const [index, page] of prev.pages.entries()) unchanged(page, next.pages[index])
  ensure((state === 'failed') === (next.failure !== undefined))
  if (state === 'succeeded') complete(order, next)
  if (state === 'failed') failed(next)
}
