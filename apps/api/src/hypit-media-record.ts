import { isDeepStrictEqual } from 'node:util'
import { isIdentifier } from './access-policy.js'
import type { Artifact, MediaKey, MediaOrder, Progress, Step } from './canvas-assistant/hypit-ledger.js'
import { digest } from './canvas-assistant/turn-key.js'

const keyFields = ['workspaceId', 'ownerNamespace', 'workbench', 'userId', 'canvasId', 'jobId']
const scopeFields = ['projectId', 'grantId', 'profileKey', 'nodeId', 'assetId', 'versionId']
const requestFields = [
  ...keyFields,
  ...scopeFields,
  'expectedVersion',
  'grantRevision',
  'sha256',
  'byteSize',
  'action',
  'fingerprint',
  'maxJobs',
  'maxPages',
]
const hash = /^[0-9a-f]{64}$/u
export function ensure(valid: unknown): asserts valid {
  if (!valid) throw new Error('助手媒体记录无效或已过期')
}

function fields(value: object, names: string[]) {
  ensure(value && Object.getPrototypeOf(value) === Object.prototype)
  ensure(Object.entries(value).every(([k, v]) => names.includes(k) && v != null))
}

function integer(value: number, min = 1, max = Number.MAX_SAFE_INTEGER) {
  ensure(Number.isSafeInteger(value) && value >= min && value <= max)
}

export function mediaId(key: MediaKey) {
  const { workspaceId, ownerNamespace, workbench, userId, canvasId, jobId } = key
  const identity = { workspaceId, ownerNamespace, workbench, userId, canvasId, jobId }
  ensure(
    workbench === 'ic' && Object.values(identity).every(isIdentifier) && /^media-[a-f0-9]{64}$/u.test(jobId),
  )
  return { id: 'hm_' + digest(Object.values(identity)), ...identity }
}

export function checkOrder(order: MediaOrder) {
  fields(order, requestFields)
  const { projectId, grantId, profileKey, nodeId, assetId, versionId } = order
  ensure([projectId, grantId, profileKey, nodeId, assetId, versionId].every(isIdentifier))
  ensure([order.sha256, order.fingerprint].every((v) => typeof v === 'string' && hash.test(v)))
  for (const n of [order.expectedVersion, order.grantRevision, order.byteSize]) integer(n)
  if (order.action === 'cut') ensure(order.maxJobs === 1 && order.maxPages === 1)
  else {
    ensure(order.action === 'tiles')
    integer(order.maxJobs, 2, 400)
    integer(order.maxPages, 1, Math.min(order.maxJobs - 1, 200))
  }
  return mediaId(order)
}

function timeBase(time: { timeBaseNumerator: number; timeBaseDenominator: number }) {
  integer(time.timeBaseNumerator)
  integer(time.timeBaseDenominator)
}
function checkTimes(p: Progress) {
  if (p.clock) {
    fields(p.clock, ['timeBaseNumerator', 'timeBaseDenominator', 'firstPts', 'durationPts', 'endConfirmed'])
    timeBase(p.clock)
    integer(p.clock.firstPts, Number.MIN_SAFE_INTEGER)
    integer(p.clock.durationPts)
    ensure(typeof p.clock.endConfirmed === 'boolean')
  }
  if (p.duration) {
    fields(p.duration, ['durationPts', 'timeBaseNumerator', 'timeBaseDenominator'])
    timeBase(p.duration)
    integer(p.duration.durationPts)
  }
}

const artifactFields = ['versionId', 'sha256', 'byteSize', 'contentType', 'width', 'height']
function artifact(a: Artifact, order: MediaOrder, page: boolean) {
  fields(a, page ? [...artifactFields, 'indexes'] : artifactFields)
  ensure(isIdentifier(a.versionId) && a.versionId !== order.versionId)
  ensure(typeof a.sha256 === 'string' && hash.test(a.sha256))
  ensure(a.contentType === (order.action === 'cut' ? 'video/mp4' : 'image/jpeg'))
  integer(a.width)
  integer(a.height)
  integer(a.byteSize, 1, (page ? 64 : 4) * 1024 * 1024)
}
function stepPoint(job: Step, order: MediaOrder, index: number) {
  const { point } = job
  ensure((point !== undefined) === (order.action === 'tiles'))
  if (point) {
    fields(point, ['pts', 'timeBaseNumerator', 'timeBaseDenominator'])
    timeBase(point)
    integer(point.pts, 0)
  }
  const target = point && {
    pts: point.pts,
    timeBaseNumerator: point.timeBaseNumerator,
    timeBaseDenominator: point.timeBaseDenominator,
  }
  ensure(job.key === 'hypit-' + digest([order.jobId, order.fingerprint, index, target]))
}
function stepUsage(job: Step) {
  const { usage, status } = job
  if (!usage) return
  fields(usage, ['state', 'quantity', 'measured'])
  if (status !== 'succeeded') {
    ensure(status === 'failed' || status === 'cancelled')
    ensure(usage.state === 'released' && usage.quantity === 0 && usage.measured === undefined)
    return
  }
  ensure(usage.state === 'settled' && usage.quantity === 1)
  if (usage.measured !== undefined) {
    fields(usage.measured, ['compute_ms', 'provider_fee_micros'])
    for (const value of Object.values(usage.measured)) integer(value, 0)
  }
}
function frame(job: Step, order: MediaOrder, clock: Progress['clock']) {
  const { image, hit } = job
  if (!hit && !image) return
  ensure(hit && image && order.action === 'tiles' && clock?.endConfirmed && job.usage?.state === 'settled')
  artifact(image, order, false)
  fields(hit, ['frameNumber', 'pts', 'endPts'])
  integer(hit.frameNumber, 0)
  integer(hit.pts, clock.firstPts)
  integer(hit.endPts, hit.pts + 1, clock.firstPts + clock.durationPts)
}
const stepFields = ['key', 'point', 'executionId', 'usageId', 'usage', 'status', 'writeId', 'hit', 'image']
function validateJob(job: Step, order: MediaOrder, index: number, clock: Progress['clock']) {
  fields(job, stepFields)
  stepPoint(job, order, index)
  ensure(isIdentifier(job.writeId))
  if (job.executionId !== undefined) ensure(isIdentifier(job.executionId))
  if (job.usageId !== undefined) ensure(job.executionId && isIdentifier(job.usageId))
  if (job.status !== undefined) {
    ensure(job.usageId && ['queued', 'running', 'succeeded', 'failed', 'cancelled'].includes(job.status))
  }
  stepUsage(job)
  frame(job, order, clock)
}

function outputReady(p: Progress, order: MediaOrder) {
  ensure(p.jobs.length && p.jobs.every((job) => job.usage?.state === 'settled'))
  if (order.action === 'cut') ensure(p.duration)
  else ensure(p.clock?.endConfirmed && p.truncated !== undefined)
}
function pages(p: Progress, order: MediaOrder) {
  if (p.pages.length) outputReady(p, order)
  let bytes = 0,
    count = 0
  for (const item of p.pages) {
    artifact(item, order, true)
    bytes += item.byteSize
    ensure(Array.isArray(item.indexes))
    if (order.action === 'cut') ensure(item.indexes.length === 0)
    else {
      integer(item.indexes.length, 1, 100)
      for (const index of item.indexes) {
        integer(index, 0, p.jobs.length - 1)
        ensure(p.jobs[index]?.image)
      }
      count += item.indexes.length
    }
  }
  ensure(bytes <= 64 * 1024 * 1024 && count <= 200)
}

const failures =
  /^(?:media_(?:execution_failed|execution_cancelled|output_invalid|probe_invalid|submit_rejected)|TILE_(?:INVALID|CLOCK_INVALID|CLOCK_OVERFLOW|ORDER_INVALID|RECEIPT_INVALID|RANGE_INVALID|EMPTY|PAGE_INVALID|JPEG_INVALID))$/u
function checkSummary(p: Progress, order: MediaOrder) {
  fields(p, ['jobs', 'pages', 'clock', 'truncated', 'duration', 'failure'])
  ensure(Array.isArray(p.jobs) && p.jobs.length <= order.maxJobs)
  ensure(Array.isArray(p.pages) && p.pages.length <= order.maxPages)
  ensure(p.failure === undefined || (typeof p.failure === 'string' && failures.test(p.failure)))
  ensure(p.truncated === undefined || typeof p.truncated === 'boolean')
  if (order.action === 'cut') ensure(p.clock === undefined && p.truncated === undefined)
  else ensure(p.duration === undefined)
  checkTimes(p)
}
export function validateProgress(p: Progress, order: MediaOrder) {
  checkSummary(p, order)
  for (const [i, job] of p.jobs.entries()) {
    validateJob(job, order, i, p.clock)
    if (i > 0) ensure(p.jobs[i - 1]?.image)
  }
  pages(p, order)
}

export function unchanged(previous: unknown, next: unknown) {
  if (previous !== undefined) ensure(isDeepStrictEqual(previous, next))
}
