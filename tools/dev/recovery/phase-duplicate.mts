import { createReadyFrameJob, reconcileJob, taskUsageSnapshot } from './api-helpers.mts'
import { frameJobEvents } from './business.mts'
import { completeFrameJobWithProvider } from './frame-helpers.mts'
import { errorCodeOf, providerClaim, providerLookup } from './provider.mts'
import { check, sleep, type CreatedJob, type DrillState } from './state.mts'
import { assertTaskSettled, eventTypesOf, recordOf, recordsOf, requireProxy, stringOf } from './values.mts'

async function submitDropped(state: DrillState): Promise<{
  readonly job: CreatedJob
  readonly dropped: Record<string, unknown>
  readonly nextAttemptAt: string | undefined
}> {
  const job = await createReadyFrameJob(state, `qa-rec-dup-${state.env.runId}`)
  state.ids.frameDup = job.jobId
  const proxy = requireProxy(state)
  proxy.resetRequests()
  proxy.dropAfterNextForward({ method: 'POST', pathPrefix: '/v2/media/frame-jobs' })
  const dropped = await reconcileJob(state, job.jobId)
  const submitOutbox = recordsOf(dropped.outbox).find((entry) => stringOf(entry.operation) === 'submit')
  const nextAttemptAt = stringOf(submitOutbox?.nextAttemptAt)
  const dispatchingOk =
    dropped.status === 'dispatching' &&
    dropped.executionId === null &&
    submitOutbox?.status === 'pending' &&
    submitOutbox.lastErrorCode === 'SUBMIT_UNAVAILABLE' &&
    nextAttemptAt !== undefined
  check(
    state,
    '重复派发丢响应后任务进入待核对而非误判成功',
    dispatchingOk,
    `status=${String(dropped.status)} outbox=${JSON.stringify(submitOutbox)}`,
  )
  return { job, dropped, nextAttemptAt }
}

function dropTypesOk(types: readonly string[]): boolean {
  return (
    types.includes('task.dispatch_started') &&
    types.includes('task.receipt_lost') &&
    !types.includes('task.submitted')
  )
}

async function verifyDropEvents(
  state: DrillState,
  job: CreatedJob,
): Promise<{ readonly submitCount: number; readonly droppedCount: number }> {
  const events = await frameJobEvents(state.biz, job.jobId)
  const types = eventTypesOf(events)
  check(
    state,
    '丢回执记录 receipt_lost 且未记 submitted',
    dropTypesOk(types),
    `types=${[...new Set(types)].join(',')}`,
  )
  const proxy = requireProxy(state)
  const submitCount = proxy.requests.filter(
    (entry) => entry.method === 'POST' && entry.path === '/v2/media/frame-jobs',
  ).length
  const droppedCount = proxy.requests.filter((entry) => entry.action === 'drop-after-forward').length
  check(
    state,
    '代理只转发一次提交并真实丢弃响应',
    submitCount === 1 && droppedCount === 1,
    `submit=${submitCount} dropped=${droppedCount}`,
  )
  return { submitCount, droppedCount }
}

async function lookupOriginal(state: DrillState, job: CreatedJob): Promise<string> {
  const lookup = await providerLookup({
    env: state.env,
    caller: state.caller,
    version: 'v2',
    idempotencyKey: job.intentKey,
    traceId: 'qa-rec-trace-dup-lookup',
  })
  const executionId = stringOf(recordOf(lookup.json)?.executionId)
  check(
    state,
    '平台已受理丢回执的提交且可按原幂等键查回',
    lookup.status === 200 && executionId !== undefined,
    `status=${lookup.status} execution=${String(executionId)}`,
  )
  state.ids.executionDup = executionId ?? ''
  return executionId ?? ''
}

async function waitForRetry(nextAttemptAt: string | undefined): Promise<void> {
  const nextAttemptMs = nextAttemptAt === undefined ? Date.now() : Date.parse(nextAttemptAt)
  const waitMs = Math.max(0, nextAttemptMs - Date.now()) + 150
  if (waitMs > 0) await sleep(Math.min(waitMs, 3000))
}

async function adoptOriginal(state: DrillState, job: CreatedJob, executionId: string) {
  const proxy = requireProxy(state)
  proxy.resetRequests()
  const adopted = await reconcileJob(state, job.jobId)
  check(
    state,
    '对账先查单接管原执行而不重复提交',
    adopted.status === 'accepted' && adopted.executionId === executionId,
    `status=${String(adopted.status)} execution=${String(adopted.executionId)}`,
  )
  const adoptTypes = eventTypesOf(await frameJobEvents(state.biz, job.jobId))
  check(
    state,
    '接管原执行记录 lookup_found',
    adoptTypes.includes('task.lookup_found') && adoptTypes.includes('task.receipt_lost'),
    `types=${[...new Set(adoptTypes)].join(',')}`,
  )
  const lookupCount = proxy.requests.filter(
    (entry) => entry.method === 'POST' && entry.path === '/v2/executions/lookup',
  ).length
  const resubmitCount = proxy.requests.filter(
    (entry) => entry.method === 'POST' && entry.path === '/v2/media/frame-jobs',
  ).length
  check(
    state,
    '恢复对账仅查单一次且未重复提交',
    lookupCount === 1 && resubmitCount === 0,
    `lookup=${lookupCount} submit=${resubmitCount}`,
  )
  return { adopted, lookupCount, resubmitCount }
}

async function completeAdopted(state: DrillState, job: CreatedJob): Promise<void> {
  const claim = await providerClaim({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionDup ?? '',
    leaseOwner: 'provider-dup',
    leaseTtlMs: 30_000,
  })
  check(
    state,
    '模拟供应商认领查回的执行',
    claim.status === 200 && claim.attempt !== undefined,
    `status=${claim.status} code=${errorCodeOf(claim.response) ?? ''}`,
  )
  await completeFrameJobWithProvider(state, {
    jobId: job.jobId,
    executionId: state.ids.executionDup ?? '',
    attempt: claim.attempt!,
    leaseOwner: 'provider-dup',
  })
  const completed = await reconcileJob(state, job.jobId)
  check(
    state,
    '查回执行完成后对账成功并登记输出',
    completed.status === 'succeeded' && recordOf(recordOf(completed.output)?.registration) !== undefined,
    `status=${String(completed.status)}`,
  )
  assertTaskSettled(state, '重复派发恢复任务只结算一次', await taskUsageSnapshot(state, job.jobId))
}

export async function phaseDuplicateDispatch(state: DrillState): Promise<void> {
  const { job, nextAttemptAt } = await submitDropped(state)
  const counts = await verifyDropEvents(state, job)
  const executionId = await lookupOriginal(state, job)
  await waitForRetry(nextAttemptAt)
  const adopted = await adoptOriginal(state, job, executionId)
  await completeAdopted(state, job)
  state.phases.duplicateDispatch = {
    status: 'ok',
    jobId: job.jobId,
    executionId: state.ids.executionDup,
    firstSubmitForwarded: counts.submitCount,
    lookupRequests: adopted.lookupCount,
    resubmitRequests: adopted.resubmitCount,
    adoptedStatus: stringOf(adopted.adopted.status) ?? '',
    usage: await taskUsageSnapshot(state, job.jobId),
  }
}
