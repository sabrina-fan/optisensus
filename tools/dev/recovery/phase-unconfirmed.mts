import type { JsonRecord } from '../integration/safety.mts'
import { createReadyFrameJob, reconcileJob, taskUsageSnapshot } from './api-helpers.mts'
import { assetAbsent, assetStatusOf } from './asset-status.mts'
import { frameJobEvents } from './business.mts'
import { outputPayloadOf } from './frame-helpers.mts'
import {
  assertRecord,
  errorCodeOf,
  prepareProviderOutput,
  providerClaim,
  providerComplete,
  providerGetExecution,
  providerProgress,
  providerUsageReceipt,
  type ExecutionAttempt,
} from './provider.mts'
import { check, type DrillState } from './state.mts'
import { assertTaskReleased, errorCodeOfJob, eventTypesOf, recordOf, stringOf } from './values.mts'

type UnconfirmedSession = {
  readonly jobId: string
  readonly executionId: string
  readonly attempt: ExecutionAttempt
}

async function submitUnconfirmed(state: DrillState): Promise<UnconfirmedSession> {
  const job = await createReadyFrameJob(state, `qa-rec-unconfirmed-${state.env.runId}`)
  state.ids.frameUnconfirmed = job.jobId
  const submitted = await reconcileJob(state, job.jobId)
  const executionId = stringOf(submitted.executionId)
  check(
    state,
    '未确认输出任务已提交平台',
    submitted.status === 'accepted' && executionId !== undefined,
    `status=${String(submitted.status)} execution=${String(executionId)}`,
  )
  state.ids.executionUnconfirmed = executionId ?? ''
  const claim = await providerClaim({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionUnconfirmed,
    leaseOwner: 'provider-unconfirmed',
    leaseTtlMs: 30_000,
  })
  check(
    state,
    '模拟供应商认领未确认输出任务',
    claim.status === 200 && claim.attempt !== undefined,
    `status=${claim.status}`,
  )
  return { jobId: job.jobId, executionId: state.ids.executionUnconfirmed, attempt: claim.attempt! }
}

async function prepareUnconfirmedOutput(state: DrillState, jobId: string) {
  const prepared = await prepareProviderOutput({
    env: state.env,
    caller: state.caller,
    bytes: state.media.outputJpeg.bytes,
    mode: 'write-grant-unuploaded',
    fileName: `qa-rec-unconfirmed-${jobId}.jpg`,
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

async function reportUnconfirmedProgress(state: DrillState, session: UnconfirmedSession): Promise<void> {
  const progress = await providerProgress({
    env: state.env,
    caller: state.caller,
    executionId: session.executionId,
    attempt: session.attempt,
    progress: 40,
  })
  check(state, '未确认输出任务进度上报', progress.status === 200, `status=${progress.status}`)
  const receipt = await providerUsageReceipt({
    env: state.env,
    caller: state.caller,
    executionId: session.executionId,
    attempt: session.attempt,
  })
  check(state, '未确认输出任务用量回执', receipt.status === 200, `status=${receipt.status}`)
}

async function completeUnconfirmed(
  state: DrillState,
  session: UnconfirmedSession,
  output: JsonRecord,
): Promise<void> {
  const completed = await providerComplete({
    env: state.env,
    caller: state.caller,
    executionId: session.executionId,
    attempt: session.attempt,
    output,
  })
  check(
    state,
    '平台接受未确认输出的执行完成（业务仍须验图）',
    completed.status === 200 && recordOf(completed.json)?.status === 'succeeded',
    `status=${completed.status} code=${errorCodeOf(completed) ?? ''}`,
  )
}

function outputRejectedConsistent(events: readonly JsonRecord[]): boolean {
  const types = eventTypesOf(events)
  const rejected = events.find((event) => stringOf(event.type) === 'frame.output_rejected')
  if (rejected === undefined) return false
  if (stringOf(recordOf(rejected.payload)?.code) !== 'EVIDENCE_MISSING') return false
  return (
    !types.includes('frame.output_registered') &&
    !types.includes('task.budget_settled') &&
    types.includes('task.budget_released')
  )
}

async function verifyRejectedOutput(state: DrillState, jobId: string): Promise<JsonRecord> {
  const job = await reconcileJob(state, jobId)
  check(
    state,
    '缺失输出对象不登记不发布并标记失败',
    job.status === 'failed' && errorCodeOfJob(job) === 'EVIDENCE_MISSING' && job.output === null,
    `status=${String(job.status)} error=${JSON.stringify(job.error)} output=${JSON.stringify(job.output).slice(0, 120)}`,
  )
  const events = await frameJobEvents(state.biz, jobId)
  const types = [...new Set(eventTypesOf(events))].join(',')
  check(
    state,
    '未确认输出记录 output_rejected 且无登记/结算事件',
    outputRejectedConsistent(events),
    `types=${types}`,
  )
  const absent = await assetAbsent(state, `ast_${jobId}`)
  check(state, '未确认输出不生成已登记素材', absent.ok, absent.detail)
  return job
}

async function verifyPlatformTerminalUntouched(
  state: DrillState,
  session: UnconfirmedSession,
  preparedObjectVersion: string,
): Promise<JsonRecord> {
  const platform = await providerGetExecution({
    env: state.env,
    caller: state.caller,
    executionId: session.executionId,
    traceId: 'qa-rec-trace-unconfirmed',
  })
  const body = assertRecord(platform.json, '未确认输出平台执行')
  check(
    state,
    '业务拒绝未确认输出不覆盖平台终态',
    platform.status === 200 &&
      body.status === 'succeeded' &&
      stringOf(recordOf(body.output)?.objectVersion) === preparedObjectVersion,
    `status=${String(body.status)}`,
  )
  return body
}

function repeatUnconfirmedUnchanged(
  beforeLedger: number,
  afterLedger: number,
  settleCount: number,
  assetAbsentOk: boolean,
): boolean {
  return afterLedger === beforeLedger && settleCount === 0 && assetAbsentOk
}

async function verifyUnconfirmedUsageAndRepeat(state: DrillState, jobId: string): Promise<void> {
  const usage = await taskUsageSnapshot(state, jobId)
  assertTaskReleased(state, '未确认输出任务释放预算且不结算', usage)
  await reconcileJob(state, jobId)
  const usageAgain = await taskUsageSnapshot(state, jobId)
  const absentAgain = await assetAbsent(state, `ast_${jobId}`)
  check(
    state,
    '重复对账未确认输出不重复扣费也不登记',
    repeatUnconfirmedUnchanged(
      usage.ledgerCount,
      usageAgain.ledgerCount,
      usageAgain.ledgerKinds.settle ?? 0,
      absentAgain.ok,
    ),
    `ledger=${usage.ledgerCount}->${usageAgain.ledgerCount} ${absentAgain.detail}`,
  )
}

export async function runUnconfirmedOutputScenario(state: DrillState): Promise<JsonRecord> {
  const session = await submitUnconfirmed(state)
  const { prepared, output } = await prepareUnconfirmedOutput(state, session.jobId)
  await reportUnconfirmedProgress(state, session)
  await completeUnconfirmed(state, session, output)
  const job = await verifyRejectedOutput(state, session.jobId)
  const platformBody = await verifyPlatformTerminalUntouched(state, session, prepared.objectVersion)
  await verifyUnconfirmedUsageAndRepeat(state, session.jobId)
  return {
    jobId: session.jobId,
    executionId: session.executionId,
    rejectedCode: errorCodeOfJob(job) ?? null,
    assetStatus: await assetStatusOf(state, `ast_${session.jobId}`),
    platformStatus: stringOf(platformBody.status) ?? null,
    released: true,
  }
}
