import { issueMediaReadGrant } from '../media-primitives.js'
import type { ExecutionV2, ExecutionV3 } from '../mp-003-contract.js'
import type { Stamp, Step, BudgetUnit } from './hypit-ledger.js'
import { digest } from './turn-key.js'
import { byteLimit, invalidOutput, unavailable, type Session } from './hypit-runtime.js'
import { registerOutput, sizing } from './hypit-output.js'

function lookupRequest(s: Session, step: Step) {
  const base = { context: s.runtime.context, idempotencyKey: step.key }
  return s.order.action === 'cut'
    ? ({ ...base, contractVersion: '0.3.2', operation: 'media.trim' } as const)
    : ({ ...base, contractVersion: '0.2.0', operation: 'media.frame' } as const)
}
async function transfer(s: Session) {
  const { assets, caller } = s.runtime
  const { versionId, sha256, byteSize, ownerNamespace, action } = s.order
  const read = await issueMediaReadGrant({
    platform: assets,
    caller,
    purpose: 'transfer',
    source: { assetVersionId: versionId, ownerNamespace, sha256, byteSize },
  })
  if (read.kind !== 'ok') return unavailable()
  const contentType = action === 'cut' ? 'video/mp4' : 'image/jpeg'
  const maxBytes = action === 'cut' ? byteLimit : 4 * 1024 * 1024
  const grant = await assets.createWriteGrant(caller, { contentType, maxBytes, retentionClass: 'temp' })
  if (grant.contentType !== contentType || grant.maxBytes !== maxBytes || grant.method !== 'PUT')
    return unavailable()
  return { readGrants: [read.readGrant] as const, grant, maxBytes }
}
async function submit(s: Session, step: Step) {
  const {
    plan,
    runtime: { media },
    order: { versionId: assetVersionId },
  } = s
  const request = lookupRequest(s, step)
  const { readGrants, grant, maxBytes } = await transfer(s)
  const { url, expiresAt } = grant
  step.writeId = grant.writeId
  await s.authorize()
  await s.checkpoint()
  if (request.operation === 'media.trim' && plan.action === 'cut') {
    const { startMs, endMs } = plan
    return media.submitJob({
      ...request,
      assetVersionId,
      transfer: { readGrants, writeGrant: { url, expiresAt, maxBytes, contentType: 'video/mp4' } },
      output: { format: 'mp4', startMs, endMs },
    })
  }
  if (request.operation !== 'media.frame' || plan.action !== 'tiles' || !step.point) return invalidOutput()
  return media.submit({
    ...request,
    assetVersionId,
    transfer: { readGrants, writeGrant: { url, expiresAt, maxBytes, contentType: 'image/jpeg' } },
    selection: { strategy: 'timestamp', point: step.point },
    output: sizing(plan.spec.cell),
  })
}
function identity(s: Session) {
  const { caller, context } = s.runtime
  return [{ ...caller, traceId: context.traceId }, context.tenantId] as const
}
async function execution(s: Session, step: Step, fresh: boolean) {
  const { media } = s.runtime
  if (!fresh && !step.executionId) {
    const req = lookupRequest(s, step)
    const result = req.operation === 'media.trim' ? await media.lookupJob(req) : await media.lookup(req)
    if (result.kind === 'found') return result.execution
    if (result.kind !== 'authoritative-not-accepted' || result.status !== 204 || !result.mayAutoResubmit)
      return
  }
  return fetchExecution(s, step)
}
async function fetchExecution(s: Session, step: Step) {
  const { media } = s.runtime
  if (!step.executionId) {
    const result = await submit(s, step)
    if (result.kind === 'ambiguous' || result.kind === 'conflict') return
    if (result.kind !== 'accepted') return invalidOutput('media_submit_rejected')
    step.executionId = result.executionId
    await s.checkpoint()
  }
  const args = [step.executionId, ...identity(s)] as const
  const result =
    s.order.action === 'cut' ? await media.getExecutionV3(...args) : await media.getExecution(...args)
  return result.kind === 'found' ? result.execution : undefined
}
type Job = ExecutionV2 | ExecutionV3
function measuredTotals(
  totals: readonly import('../mp-003-client-types.js').UsageTotal[],
  units: readonly BudgetUnit[],
) {
  const measured: Partial<Record<BudgetUnit, number>> = {}
  for (const unit of units) {
    const matches = totals.filter((t) => t.unit === unit)
    const total = matches[0]
    if (matches.length !== 1 || !total || total.unknownCount !== 0) return
    const value = total.measured
    if (value === null || !Number.isSafeInteger(value) || value < 0) return
    measured[unit] = value
  }
  return measured
}
async function measuredUsage(s: Session, job: Job) {
  const result = await s.runtime.media.getUsageDetail(job.usageId, ...identity(s))
  if (result.kind !== 'found') return
  const d = result.detail
  if (
    d.executionId !== job.executionId ||
    d.usageId !== job.usageId ||
    d.assetVersionId !== s.order.versionId ||
    d.state !== 'settled' ||
    d.quantity !== 1
  )
    return
  return measuredTotals(d.totals, s.requiredUnits)
}
async function account(s: Session, step: Step, job: Job) {
  const { media } = s.runtime
  const args = [job.usageId, ...identity(s)] as const
  const result = s.order.action === 'cut' ? await media.getUsageV3(...args) : await media.getUsage(...args)
  if (result.kind !== 'found') return false
  const { executionId, usageId, assetVersionId, state, quantity } = result.usage
  if (executionId !== job.executionId || usageId !== job.usageId || assetVersionId !== s.order.versionId)
    return false
  const usage = await verifiedAmount(s, job, state, quantity)
  if (!usage) return false
  step.usage = usage
  await s.checkpoint()
  return true
}
async function verifiedAmount(s: Session, job: Job, state: string, quantity: number) {
  if (job.status !== 'succeeded')
    return state === 'released' && quantity === 0 ? { state, quantity } : undefined
  if (state !== 'settled' || quantity !== 1) return
  if (!s.requiredUnits.length) return { state, quantity }
  const measured = await measuredUsage(s, job)
  return measured ? { state, quantity, measured } : undefined
}
function matches(s: Session, step: Step, job: Job) {
  return (
    job.assetVersionId === s.order.versionId &&
    (!step.executionId || job.executionId === step.executionId) &&
    (!step.usageId || step.usageId === job.usageId) &&
    !s.progress.jobs.some(
      (other) => other !== step && (other.executionId === job.executionId || other.usageId === job.usageId),
    )
  )
}
export async function advance(s: Session, index: number, point?: Stamp) {
  const { jobs } = s.progress
  if (index >= s.order.maxJobs || index > jobs.length) return invalidOutput()
  const key = 'hypit-' + digest([s.order.jobId, s.order.fingerprint, index, point])
  const fresh = !jobs[index]
  const step = jobs[index] ?? { key, ...(point ? { point } : {}) }
  if (step.key !== key) return invalidOutput()
  jobs[index] = step
  const job = await execution(s, step, fresh)
  if (!job || !matches(s, step, job)) return false
  return reconcile(s, step, job)
}
async function reconcile(s: Session, step: Step, job: Job) {
  step.executionId = job.executionId
  step.usageId = job.usageId
  step.status = job.status
  await s.checkpoint()
  if (job.status === 'queued' || job.status === 'running') return false
  if (!(await account(s, step, job))) return false
  if (job.status !== 'succeeded') return invalidOutput('media_execution_' + job.status)
  if (!job.output) return invalidOutput()
  await s.authorize()
  await registerOutput(s, step, job.output)
  await s.checkpoint()
  return true
}
