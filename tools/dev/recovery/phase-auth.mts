import type { JsonRecord } from '../integration/safety.mts'
import { createReadyFrameJob, reconcileJob, taskUsageSnapshot } from './api-helpers.mts'
import { frameJobAction, frameJobEvents } from './business.mts'
import { completeFrameJobWithProvider } from './frame-helpers.mts'
import { errorCodeOf, providerClaim, providerLookup } from './provider.mts'
import { check, futureIso, sleep, type CreatedJob, type DrillState } from './state.mts'
import {
  assertEventTypes,
  assertTaskReserved,
  assertTaskSettled,
  errorCodeOfJob,
  eventTypesOf,
  jobOfResponse,
  recordOf,
  stringOf,
} from './values.mts'

async function createExpiringAuthJob(state: DrillState): Promise<{
  readonly job: CreatedJob
  readonly deadline: string
}> {
  const deadline = futureIso(2500)
  const job = await createReadyFrameJob(state, `qa-rec-auth-${state.env.runId}`, {
    authorizationExpiresAt: deadline,
  })
  state.ids.frameAuth = job.jobId
  const waitMs = Date.parse(deadline) - Date.now() + 250
  if (waitMs > 0) await sleep(waitMs)
  return { job, deadline }
}

async function verifyAuthBlocked(state: DrillState, job: CreatedJob): Promise<JsonRecord> {
  const blocked = await reconcileJob(state, job.jobId)
  const blockedOk =
    blocked.status === 'authorization_blocked' &&
    errorCodeOfJob(blocked) === 'AUTHORIZATION_EXPIRED' &&
    blocked.executionId === null
  check(
    state,
    '授权过期后任务阻塞在待授权状态',
    blockedOk,
    `status=${String(blocked.status)} error=${JSON.stringify(blocked.error)} execution=${String(blocked.executionId)}`,
  )
  const blockedEvents = await frameJobEvents(state.biz, job.jobId)
  assertEventTypes(state, '授权过期记录 dispatch_blocked', blockedEvents, ['task.dispatch_blocked'])
  const noExecution = await providerLookup({
    env: state.env,
    caller: state.caller,
    version: 'v2',
    idempotencyKey: job.intentKey,
    traceId: 'qa-rec-trace-auth-blocked-lookup',
  })
  check(state, '授权过期阻塞不产生平台执行', noExecution.status === 204, `status=${noExecution.status}`)
  assertTaskReserved(state, '授权过期阻塞期间预算保持预留', await taskUsageSnapshot(state, job.jobId))
  return blocked
}

function renewedAuthOk(job: JsonRecord, deadline: string): boolean {
  const source = recordOf(job.source)
  return (
    job.status === 'ready' &&
    source?.authorizationState === 'active' &&
    source.authorizationExpiresAt === deadline
  )
}

async function renewBlockedAuth(state: DrillState, job: CreatedJob): Promise<JsonRecord> {
  const renewalDeadline = futureIso()
  const response = await frameJobAction(state.biz, job.jobId, 'authorization', {
    authorizationExpiresAt: renewalDeadline,
  })
  const renewedJob = jobOfResponse(response, '续签阻塞任务授权', [200])
  check(
    state,
    '重新授权后本地任务恢复 ready 且授权有效',
    renewedAuthOk(renewedJob, renewalDeadline),
    `status=${String(renewedJob.status)} source=${JSON.stringify(renewedJob.source).slice(0, 250)}`,
  )
  const events = await frameJobEvents(state.biz, job.jobId)
  assertEventTypes(state, '重新授权记录 updated 与 renewed', events, [
    'task.authorization_updated',
    'task.authorization_renewed',
  ])
  return renewedJob
}

async function dispatchAndActiveRenew(state: DrillState, job: CreatedJob): Promise<void> {
  const dispatched = await reconcileJob(state, job.jobId)
  const executionId = stringOf(dispatched.executionId)
  check(
    state,
    '续签后可重新提交平台并建立执行',
    dispatched.status === 'accepted' && executionId !== undefined,
    `status=${String(dispatched.status)} execution=${String(executionId)}`,
  )
  state.ids.executionAuth = executionId ?? ''
  const activeDeadline = futureIso(1_200_000)
  const activeRenew = await frameJobAction(state.biz, job.jobId, 'authorization', {
    authorizationExpiresAt: activeDeadline,
  })
  const activeRenewed = jobOfResponse(activeRenew, '活动执行续签授权', [200])
  const source = recordOf(activeRenewed.source)
  check(
    state,
    '活动执行可向平台续签授权',
    activeRenewed.status === 'accepted' && source?.authorizationExpiresAt === activeDeadline,
    `status=${String(activeRenewed.status)} expiresAt=${String(source?.authorizationExpiresAt)}`,
  )
  const events = await frameJobEvents(state.biz, job.jobId)
  const renewCount = eventTypesOf(events).filter((type) => type === 'task.authorization_renewed').length
  check(
    state,
    '活动执行续签追加 authorization_renewed 事件',
    renewCount >= 2,
    `types=${[...new Set(eventTypesOf(events))].join(',')}`,
  )
}

async function completeAuthJob(state: DrillState, job: CreatedJob): Promise<void> {
  const claim = await providerClaim({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionAuth ?? '',
    leaseOwner: 'provider-auth',
    leaseTtlMs: 30_000,
  })
  check(
    state,
    '续签后的执行可被模拟供应商认领',
    claim.status === 200 && claim.attempt !== undefined,
    `status=${claim.status} code=${errorCodeOf(claim.response) ?? ''}`,
  )
  await completeFrameJobWithProvider(state, {
    jobId: job.jobId,
    executionId: state.ids.executionAuth ?? '',
    attempt: claim.attempt!,
    leaseOwner: 'provider-auth',
  })
  const completed = await reconcileJob(state, job.jobId)
  check(
    state,
    '授权过期恢复任务完成后对账成功',
    completed.status === 'succeeded' && recordOf(recordOf(completed.output)?.registration) !== undefined,
    `status=${String(completed.status)}`,
  )
  assertTaskSettled(state, '授权过期恢复任务按实测结算一次', await taskUsageSnapshot(state, job.jobId))
}

export async function phaseAuthExpiryAndRenewal(state: DrillState): Promise<void> {
  const { job } = await createExpiringAuthJob(state)
  const blocked = await verifyAuthBlocked(state, job)
  const renewedJob = await renewBlockedAuth(state, job)
  await dispatchAndActiveRenew(state, job)
  await completeAuthJob(state, job)
  state.phases.authExpiry = {
    status: 'ok',
    jobId: job.jobId,
    blockedStatus: stringOf(blocked.status) ?? '',
    blockedReason: errorCodeOfJob(blocked) ?? null,
    renewedStatus: stringOf(renewedJob.status) ?? '',
    executionId: state.ids.executionAuth,
    activeRenew: true,
    usage: await taskUsageSnapshot(state, job.jobId),
  }
}
