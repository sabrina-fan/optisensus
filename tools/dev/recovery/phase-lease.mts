import { createReadyFrameJob, reconcileJob, taskUsageSnapshot } from './api-helpers.mts'
import { assetStatusOf } from './asset-status.mts'
import { completeFrameJobWithProvider, outputPayloadOf } from './frame-helpers.mts'
import {
  assertRecord,
  errorCodeOf,
  prepareProviderOutput,
  providerClaim,
  providerComplete,
  providerEvents,
  providerGetExecution,
  providerProgress,
  providerUsageReceipt,
  type ExecutionAttempt,
  type PreparedProviderOutput,
} from './provider.mts'
import { check, sleep, type CreatedJob, type DrillState } from './state.mts'
import { assertTaskSettled, eventTypesOf, recordOf, stringOf, type UsageSnapshot } from './values.mts'

const leaseLostCodes = ['LEASE_LOST', 'LEASE_EXPIRED']

function claimSucceeded(claim: Awaited<ReturnType<typeof providerClaim>>): boolean {
  return claim.status === 200 && claim.attempt !== undefined
}

async function submitLeaseJob(state: DrillState): Promise<CreatedJob> {
  const job = await createReadyFrameJob(state, `qa-rec-lease-${state.env.runId}`)
  state.ids.frameLease = job.jobId
  const submitted = await reconcileJob(state, job.jobId)
  const executionId = stringOf(submitted.executionId)
  check(
    state,
    '租约演练任务已提交平台',
    submitted.status === 'accepted' && executionId !== undefined,
    `status=${String(submitted.status)} execution=${String(executionId)}`,
  )
  state.ids.executionLease = executionId ?? ''
  return job
}

async function claimOldAndNew(
  state: DrillState,
): Promise<{ readonly first: ExecutionAttempt; readonly second: ExecutionAttempt }> {
  const firstClaim = await providerClaim({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionLease ?? '',
    leaseOwner: 'provider-old',
    leaseTtlMs: 250,
  })
  check(
    state,
    '旧执行认领短租约成功',
    claimSucceeded(firstClaim),
    `status=${firstClaim.status} code=${errorCodeOf(firstClaim.response) ?? ''}`,
  )
  const first = firstClaim.attempt!
  await sleep(400)
  const secondClaim = await providerClaim({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionLease ?? '',
    leaseOwner: 'provider-new',
    leaseTtlMs: 30_000,
  })
  const second = secondClaim.attempt
  const takeoverOk =
    claimSucceeded(secondClaim) &&
    second!.attemptNumber === first.attemptNumber + 1 &&
    second!.fencingToken > first.fencingToken
  check(
    state,
    '租约过期后新执行接管并递增尝试与围栏令牌',
    takeoverOk,
    `status=${secondClaim.status} attempt=${JSON.stringify(second ?? null)}`,
  )
  return { first, second: second! }
}

async function prepareStaleOutput(state: DrillState, job: CreatedJob) {
  const prepared = await prepareProviderOutput({
    env: state.env,
    caller: state.caller,
    bytes: state.media.outputJpeg.bytes,
    mode: 'write-grant',
    fileName: `qa-rec-lease-old-${job.jobId}.jpg`,
  })
  const output = outputPayloadOf({
    output: prepared,
    sourceObjectVersion: state.source.v2.versionId,
    actual: { ...state.requestPoint },
    width: state.media.outputJpeg.width,
    height: state.media.outputJpeg.height,
  })
  return { prepared, output }
}

function leaseRejected(status: number, code: string | undefined): boolean {
  return status === 409 && leaseLostCodes.includes(code ?? '')
}

function runningStatus(response: { status: number; json: unknown }): boolean {
  return response.status === 200 && recordOf(response.json)?.status === 'running'
}

async function verifyStaleProgressAndCompletion(
  state: DrillState,
  first: ExecutionAttempt,
  staleOutput: Record<string, unknown>,
): Promise<{
  readonly progress: Awaited<ReturnType<typeof providerProgress>>
  readonly complete: Awaited<ReturnType<typeof providerComplete>>
}> {
  const progress = await providerProgress({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionLease ?? '',
    attempt: first,
    progress: 10,
  })
  check(
    state,
    '过期旧执行进度上报被拒绝',
    leaseRejected(progress.status, errorCodeOf(progress)),
    `status=${progress.status} code=${errorCodeOf(progress) ?? ''}`,
  )
  const complete = await providerComplete({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionLease ?? '',
    attempt: first,
    output: staleOutput,
  })
  check(
    state,
    '旧执行迟到完成被拒绝且不覆盖新尝试',
    leaseRejected(complete.status, errorCodeOf(complete)),
    `status=${complete.status} code=${errorCodeOf(complete) ?? ''}`,
  )
  const stillRunning = await providerGetExecution({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionLease ?? '',
    traceId: 'qa-rec-trace-lease-running',
  })
  check(
    state,
    '旧执行迟到提交后平台仍保持新尝试运行中',
    runningStatus(stillRunning),
    `status=${String(recordOf(stillRunning.json)?.status)}`,
  )
  return { progress, complete }
}

function finalOutputMatches(
  state: DrillState,
  body: Record<string, unknown>,
  newOutput: Record<string, unknown>,
): boolean {
  const output = recordOf(body.output)
  return (
    body.status === 'succeeded' &&
    stringOf(output?.sha256) === state.media.outputJpeg.sha256 &&
    stringOf(output?.objectVersion) === stringOf(newOutput.objectVersion)
  )
}

async function completeNewAttempt(
  state: DrillState,
  job: CreatedJob,
  first: ExecutionAttempt,
  second: ExecutionAttempt,
  staleOutput: Record<string, unknown>,
): Promise<{
  readonly staleAfterSuccess: Awaited<ReturnType<typeof providerComplete>>
  readonly finalBody: Record<string, unknown>
}> {
  const newCompletion = await completeFrameJobWithProvider(state, {
    jobId: job.jobId,
    executionId: state.ids.executionLease ?? '',
    attempt: second,
    leaseOwner: 'provider-new',
  })
  const staleAfterSuccess = await providerComplete({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionLease ?? '',
    attempt: first,
    output: staleOutput,
  })
  check(
    state,
    '新尝试成功后旧执行再次迟到完成仍被拒绝',
    staleAfterSuccess.status === 409,
    `status=${staleAfterSuccess.status} code=${errorCodeOf(staleAfterSuccess) ?? ''}`,
  )
  const finalExecution = await providerGetExecution({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionLease ?? '',
    traceId: 'qa-rec-trace-lease-final',
  })
  const finalBody = assertRecord(finalExecution.json, '租约演练最终执行')
  check(
    state,
    '租约接管后的终态保持新尝试输出',
    finalExecution.status === 200 && finalOutputMatches(state, finalBody, newCompletion.output),
    `status=${String(finalBody.status)} sha=${String(recordOf(finalBody.output)?.sha256)}`,
  )
  return { staleAfterSuccess, finalBody }
}

async function reconcileLeaseRegistration(
  state: DrillState,
  job: CreatedJob,
  oldPrepared: PreparedProviderOutput,
): Promise<{
  readonly completedJob: Record<string, unknown>
  readonly registeredVersionId: string | undefined
  readonly usage: UsageSnapshot
}> {
  const completedJob = await reconcileJob(state, job.jobId)
  const registeredVersionId = stringOf(
    recordOf(recordOf(completedJob.output)?.registration)?.platformVersionId,
  )
  const registrationOk =
    completedJob.status === 'succeeded' &&
    registeredVersionId !== undefined &&
    registeredVersionId !== oldPrepared.objectVersion &&
    registeredVersionId !== oldPrepared.versionId
  check(
    state,
    '租约接管任务对账成功且只登记新输出',
    registrationOk,
    `status=${String(completedJob.status)} registered=${String(registeredVersionId)}`,
  )
  const usage = await taskUsageSnapshot(state, job.jobId)
  assertTaskSettled(state, '租约接管任务按实测结算一次', usage)
  return { completedJob, registeredVersionId, usage }
}

function lateUsageUnchanged(before: UsageSnapshot, after: UsageSnapshot): boolean {
  return (
    after.ledgerCount === before.ledgerCount &&
    (after.ledgerKinds.settle ?? 0) === 2 &&
    after.settledByUnit.provider_fee_micros === 360 &&
    after.settledByUnit.compute_ms === 1200
  )
}

async function sendLateReceipt(
  state: DrillState,
  job: CreatedJob,
  first: ExecutionAttempt,
  usageBefore: UsageSnapshot,
): Promise<{
  readonly receipt: Awaited<ReturnType<typeof providerUsageReceipt>>
  readonly usageAfter: UsageSnapshot
}> {
  const receipt = await providerUsageReceipt({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionLease ?? '',
    attempt: first,
  })
  await reconcileJob(state, job.jobId)
  const usageAfter = await taskUsageSnapshot(state, job.jobId)
  check(
    state,
    '旧执行迟到回执不导致业务重复扣费或新增账本',
    lateUsageUnchanged(usageBefore, usageAfter),
    `lateReceiptStatus=${receipt.status} ledger=${usageBefore.ledgerCount}->${usageAfter.ledgerCount}`,
  )
  return { receipt, usageAfter }
}

function leaseEventsComplete(types: readonly string[]): boolean {
  const attemptStarts = types.filter((type) => type === 'attempt_started').length
  return types.includes('lease_expired') && types.includes('succeeded') && attemptStarts === 2
}

async function verifyLeaseEvents(
  state: DrillState,
  jobId: string,
  completedJob: Record<string, unknown>,
  registeredVersionId: string | undefined,
): Promise<string[]> {
  const events = await providerEvents({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionLease ?? '',
  })
  const types = eventTypesOf(events)
  const attemptStarts = types.filter((type) => type === 'attempt_started').length
  check(
    state,
    '租约过期与重新认领审计事件完整',
    leaseEventsComplete(types),
    `types=${[...new Set(types)].join(',')} attemptStarts=${attemptStarts}`,
  )
  const assetStatus = await assetStatusOf(state, `ast_${jobId}`)
  const registered = stringOf(recordOf(recordOf(completedJob.output)?.registration)?.platformVersionId)
  check(state, '旧执行迟到对象未登记为素材', assetStatus === 200 && registered === registeredVersionId)
  return types
}

export async function phaseLeaseAndLateAttempt(state: DrillState): Promise<void> {
  const job = await submitLeaseJob(state)
  const { first, second } = await claimOldAndNew(state)
  const { prepared: oldPrepared, output: staleOutput } = await prepareStaleOutput(state, job)
  const stale = await verifyStaleProgressAndCompletion(state, first, staleOutput)
  const completed = await completeNewAttempt(state, job, first, second, staleOutput)
  const registration = await reconcileLeaseRegistration(state, job, oldPrepared)
  const late = await sendLateReceipt(state, job, first, registration.usage)
  const platformTypes = await verifyLeaseEvents(
    state,
    job.jobId,
    registration.completedJob,
    registration.registeredVersionId,
  )
  state.phases.leaseExpiry = {
    status: 'ok',
    jobId: job.jobId,
    executionId: state.ids.executionLease,
    attemptA: { number: first.attemptNumber, fencingToken: first.fencingToken },
    attemptB: { number: second.attemptNumber, fencingToken: second.fencingToken },
    staleProgress: { status: stale.progress.status, code: errorCodeOf(stale.progress) ?? null },
    staleComplete: { status: stale.complete.status, code: errorCodeOf(stale.complete) ?? null },
    staleAfterSuccess: {
      status: completed.staleAfterSuccess.status,
      code: errorCodeOf(completed.staleAfterSuccess) ?? null,
    },
    lateReceipt: { status: late.receipt.status, code: errorCodeOf(late.receipt) ?? null },
    registeredVersionId: registration.registeredVersionId ?? null,
    lateObjectVersion: oldPrepared.objectVersion,
    platformEvents: [...new Set(platformTypes)],
    usage: late.usageAfter,
  }
}
