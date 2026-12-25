import type { JsonRecord } from '../integration/safety.mts'
import {
  businessHealth,
  businessReady,
  businessRequest,
  createDraft,
  createProject,
  draftAction,
  expectStatus,
  frameJobEvents,
  getAsset,
  getDraft,
  listTasks,
  projectBase,
  usageSummary,
} from './business.mts'
import {
  createReadyFrameJob,
  reconcileJob,
  scopeForProject,
  taskUsageSnapshot,
  waitForBusinessReady,
} from './api-helpers.mts'
import { verifyLookupMissing, verifyLookupVersions } from './compat-lookup.mts'
import { completeFrameJobWithProvider } from './frame-helpers.mts'
import {
  assertRecord,
  errorCodeOf,
  providerClaim,
  providerComplete,
  providerGetExecution,
  providerReadVersionBytes,
  type ExecutionAttempt,
} from './provider.mts'
import { addTimeline, check, type CreatedJob, type DrillState } from './state.mts'
import {
  assertEventTypes,
  assertTaskSettled,
  draftOfResponse,
  errorCodeOfBusiness,
  errorCodeOfJob,
  recordOf,
  recordsOf,
  requireProxy,
  stringOf,
} from './values.mts'

async function submitInflight(
  state: DrillState,
): Promise<{ readonly job: CreatedJob; readonly attempt: ExecutionAttempt }> {
  const job = await createReadyFrameJob(state, `qa-rec-inflight-${state.env.runId}`)
  state.ids.frameJ1 = job.jobId
  const submitted = await reconcileJob(state, job.jobId)
  check(
    state,
    '在途任务 J1 已提交平台',
    submitted.executionId !== null && submitted.status === 'accepted',
    `status=${String(submitted.status)} execution=${String(submitted.executionId)}`,
  )
  state.ids.executionJ1 = String(submitted.executionId)
  addTimeline(state, 'outage', 'inflight_submitted', {
    jobId: job.jobId,
    executionId: state.ids.executionJ1,
  })
  const claim = await providerClaim({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionJ1,
    leaseOwner: 'provider-j1',
    leaseTtlMs: 30_000,
  })
  check(
    state,
    '断网前模拟供应商认领 J1',
    claim.status === 200 && claim.attempt !== undefined,
    `status=${claim.status} code=${errorCodeOf(claim.response) ?? ''}`,
  )
  return { job, attempt: claim.attempt! }
}

async function verifyOfflineHealth(state: DrillState): Promise<void> {
  const health = await businessHealth(state.session.baseUrl)
  const ready = await businessReady(state.session.baseUrl)
  check(state, '断网时业务 /health 仍可用', health, `health=${health}`)
  check(
    state,
    '断网时业务 /ready 返回 503 PLATFORM_UNAVAILABLE',
    ready.status === 503 && recordOf(ready.json)?.code === 'PLATFORM_UNAVAILABLE',
    `status=${ready.status} body=${JSON.stringify(ready.json).slice(0, 200)}`,
  )
}

async function verifyOfflineReads(state: DrillState): Promise<void> {
  const asset = await getAsset(state.biz, state.source.assetId)
  const draft = await getDraft(state.biz, state.ids.draft1 ?? '')
  const tasks = await listTasks(state.biz)
  const usage = await usageSummary(state.biz, `?taskId=${encodeURIComponent(state.ids.taskReject ?? '')}`)
  check(
    state,
    '断网时历史素材/草稿/任务/账本仍可回查',
    asset.asset !== undefined &&
      draft.draft !== undefined &&
      Array.isArray(tasks.tasks) &&
      typeof usage.status === 'string',
  )
}

async function verifyOfflineUploadRejected(state: DrillState): Promise<void> {
  const offlineUpload = await businessRequest(
    state.session.baseUrl,
    `${projectBase(state.biz)}/assets/uploads`,
    {
      method: 'POST',
      cookie: state.session.cookie,
      body: { fileName: 'offline.mp4', contentType: 'video/mp4', byteSize: 1024 },
    },
  )
  addTimeline(state, 'outage', 'offline_upload_attempt', {
    status: offlineUpload.status,
    code: errorCodeOfBusiness(offlineUpload) ?? null,
  })
  check(
    state,
    '断网时新上传被拒绝且不返回成功',
    offlineUpload.status >= 400,
    `status=${offlineUpload.status}`,
  )
}

async function createPendingDraft(state: DrillState): Promise<void> {
  const project2 = await createProject(state.session, {
    workspaceId: state.scope.workspaceId,
    workbench: state.scope.workbench,
    name: '恢复演练第二项目',
  })
  const scope2 = scopeForProject(state, project2.id)
  const pendingDraftResponse = await createDraft(scope2, {
    title: '断网期间待确认引用草稿',
    text: '等待中台恢复补登持有关系',
    references: [{ assetId: state.source.assetId }],
  })
  const pendingDraft = draftOfResponse(pendingDraftResponse, '断网创建待确认草稿', [201])
  state.ids.project2 = project2.id
  state.ids.draftPending = String(pendingDraft.draftId)
  const firstRef = recordsOf(pendingDraft.references)[0]
  addTimeline(state, 'outage', 'pending_draft_created', {
    draftId: state.ids.draftPending,
    refState: firstRef?.state ?? null,
    pendingCount: pendingDraft.pendingReferenceCount ?? null,
  })
  check(
    state,
    '断网期间跨项目引用草稿进入待确认持有',
    firstRef?.state === 'pending_hold' && pendingDraft.pendingReferenceCount === 1,
    `refState=${String(firstRef?.state)} pending=${String(pendingDraft.pendingReferenceCount)}`,
  )
  const publishPending = await draftAction(scope2, state.ids.draftPending ?? '', 'publish', {})
  check(
    state,
    '待确认引用草稿不可发布',
    publishPending.status === 409 && errorCodeOfBusiness(publishPending) === 'REFERENCE_PENDING_CONFIRMATION',
    `status=${publishPending.status} code=${errorCodeOfBusiness(publishPending) ?? ''}`,
  )
}

async function beginOutage(state: DrillState): Promise<void> {
  const proxy = requireProxy(state)
  proxy.setMode('offline')
  addTimeline(state, 'outage', 'network_offline', {})
  await verifyOfflineHealth(state)
  await verifyOfflineReads(state)
  await verifyOfflineUploadRejected(state)
  await createPendingDraft(state)
}

async function completeWhileOffline(
  state: DrillState,
  job: CreatedJob,
  attempt: ExecutionAttempt,
): Promise<JsonRecord> {
  const offlineComplete = await completeFrameJobWithProvider(state, {
    jobId: job.jobId,
    executionId: state.ids.executionJ1 ?? '',
    attempt,
    leaseOwner: 'provider-j1',
  })
  addTimeline(state, 'outage', 'provider_completed_while_business_offline', {
    jobId: job.jobId,
    executionId: state.ids.executionJ1 ?? '',
    outputObjectVersion: stringOf(offlineComplete.output.objectVersion) ?? null,
  })
  return offlineComplete.output
}

async function restoreNetwork(state: DrillState): Promise<void> {
  requireProxy(state).setMode('pass')
  const readyAfter = await waitForBusinessReady(state, 15_000)
  check(
    state,
    '网络恢复后业务 /ready 返回 200',
    readyAfter.status === 200,
    `status=${readyAfter.status} body=${JSON.stringify(readyAfter.json).slice(0, 200)}`,
  )
  addTimeline(state, 'outage', 'network_restored', { readyStatus: readyAfter.status })
}

function outputRegistration(jobAfter: JsonRecord): {
  readonly outputRecord: JsonRecord | undefined
  readonly registration: JsonRecord | undefined
  readonly outputVersionId: string | undefined
  readonly outputAssetId: string | undefined
} {
  const outputRecord = recordOf(jobAfter.output)
  const registration = recordOf(outputRecord?.registration)
  return {
    outputRecord,
    registration,
    outputVersionId: stringOf(registration?.platformVersionId),
    outputAssetId: stringOf(registration?.assetId),
  }
}

async function reconcileAndRegisterJ1(state: DrillState, job: CreatedJob): Promise<JsonRecord> {
  const jobAfter = await reconcileJob(state, job.jobId)
  check(
    state,
    '断网期间完成的 J1 恢复对账后成功',
    jobAfter.status === 'succeeded' && errorCodeOfJob(jobAfter) === undefined,
    `status=${String(jobAfter.status)} error=${JSON.stringify(jobAfter.error).slice(0, 200)}`,
  )
  const registered = outputRegistration(jobAfter)
  const registeredOk =
    registered.outputRecord !== undefined &&
    registered.registration !== undefined &&
    registered.outputAssetId === `ast_${job.jobId}` &&
    registered.outputVersionId !== undefined &&
    registered.outputVersionId.length > 0
  check(
    state,
    'J1 输出已验证并登记素材与持有',
    registeredOk,
    `output=${JSON.stringify(registered.outputRecord).slice(0, 300)}`,
  )
  state.ids.outputAssetJ1 = registered.outputAssetId ?? ''
  state.ids.outputVersionJ1 = registered.outputVersionId ?? ''
  return jobAfter
}

async function verifyJ1OutputHistory(state: DrillState, job: CreatedJob): Promise<void> {
  const j1Events = await frameJobEvents(state.biz, job.jobId)
  assertEventTypes(state, 'J1 审计事件包含受理/验图/登记/结算', j1Events, [
    'task.submitted',
    'frame.output_verified',
    'frame.output_registered',
    'task.budget_settled',
  ])
  const j1Usage = await taskUsageSnapshot(state, job.jobId)
  assertTaskSettled(state, 'J1 费用按实测结算一次', j1Usage)
  const outputBytes = await providerReadVersionBytes(state.env, state.caller, state.ids.outputVersionJ1 ?? '')
  check(
    state,
    'J1 输出登记版本可读且摘要与合成字节一致',
    outputBytes.status === 200 && outputBytes.sha256 === state.media.outputJpeg.sha256,
    `status=${outputBytes.status} sha=${outputBytes.sha256.slice(0, 12)}`,
  )
  const outputAsset = await getAsset(state.biz, state.ids.outputAssetJ1 ?? '')
  check(
    state,
    'J1 输出素材可在历史中回查',
    outputAsset.asset !== undefined,
    `asset=${state.ids.outputAssetJ1}`,
  )
}

function pendingDraftActive(
  outbox: JsonRecord | undefined,
  draft: JsonRecord,
  ref: JsonRecord | undefined,
): boolean {
  if (outbox?.pending !== 0) return false
  if (ref?.state !== 'active') return false
  return draft.pendingReferenceCount === 0
}

async function drainPendingDraft(state: DrillState): Promise<void> {
  const scope2 = scopeForProject(state, state.ids.project2 ?? '')
  const d2Reconcile = await draftAction(scope2, state.ids.draftPending ?? '', 'reconcile')
  const d2Body = expectStatus(d2Reconcile, [200], '恢复后对账待确认草稿')
  const d2Outbox = recordOf(d2Body.outbox)
  const d2Draft = assertRecord(d2Body.draft, '对账后草稿')
  const d2Ref = recordsOf(d2Draft.references)[0]
  check(
    state,
    '恢复后待确认引用补登持有并转为 active',
    pendingDraftActive(d2Outbox, d2Draft, d2Ref),
    `outbox=${JSON.stringify(d2Outbox)} refState=${String(d2Ref?.state)} pending=${String(d2Draft.pendingReferenceCount)}`,
  )
  const d2Publish = await draftAction(scope2, state.ids.draftPending ?? '', 'publish', {})
  const d2Published = draftOfResponse(d2Publish, '恢复后发布待确认草稿', [200])
  check(
    state,
    '补登持有后草稿可发布',
    d2Published.status === 'published',
    `status=${String(d2Published.status)}`,
  )
  addTimeline(state, 'outage', 'pending_draft_reconciled_and_published', {
    draftId: state.ids.draftPending ?? null,
    outbox: d2Outbox ?? null,
  })
}

const duplicateCodes = ['ALREADY_TERMINAL', 'LEASE_LOST', 'LEASE_EXPIRED']

async function verifyDuplicateTerminal(
  state: DrillState,
  job: CreatedJob,
  attempt: ExecutionAttempt,
  output: JsonRecord,
): Promise<{ readonly status: number; readonly usageBefore: Awaited<ReturnType<typeof taskUsageSnapshot>> }> {
  const usageBefore = await taskUsageSnapshot(state, job.jobId)
  const duplicateComplete = await providerComplete({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionJ1 ?? '',
    attempt,
    output,
  })
  check(
    state,
    '重复完成终态执行被拒绝且不覆盖结果',
    duplicateComplete.status === 409 && duplicateCodes.includes(errorCodeOf(duplicateComplete) ?? ''),
    `status=${duplicateComplete.status} code=${errorCodeOf(duplicateComplete) ?? ''}`,
  )
  const executionAfter = await providerGetExecution({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionJ1 ?? '',
    traceId: 'qa-rec-trace-j1-after-dup',
  })
  const body = assertRecord(executionAfter.json, 'J1 重复完成后执行')
  check(
    state,
    'J1 平台终态与输出保持原结果',
    executionAfter.status === 200 &&
      body.status === 'succeeded' &&
      stringOf(recordOf(body.output)?.sha256) === state.media.outputJpeg.sha256,
    `status=${executionAfter.status} body=${JSON.stringify(body).slice(0, 250)}`,
  )
  return { status: duplicateComplete.status, usageBefore }
}

async function verifyNoRechargeAfterDuplicate(
  state: DrillState,
  job: CreatedJob,
  duplicateStatus: number,
  usageBefore: Awaited<ReturnType<typeof taskUsageSnapshot>>,
): Promise<Awaited<ReturnType<typeof taskUsageSnapshot>>> {
  const jobAfterDup = await reconcileJob(state, job.jobId)
  const usageAfter = await taskUsageSnapshot(state, job.jobId)
  const unchanged =
    jobAfterDup.status === 'succeeded' &&
    usageAfter.ledgerCount === usageBefore.ledgerCount &&
    (usageAfter.ledgerKinds.settle ?? 0) === 2 &&
    usageAfter.settledByUnit.provider_fee_micros === 360 &&
    usageAfter.settledByUnit.compute_ms === 1200
  check(
    state,
    '重复完成后再次对账不覆盖终态且不重复扣费',
    unchanged,
    `status=${String(jobAfterDup.status)} before=${usageBefore.ledgerCount} after=${usageAfter.ledgerCount}`,
  )
  return usageAfter
}

export async function phaseInflightOutageAndRecovery(state: DrillState): Promise<void> {
  const { job, attempt } = await submitInflight(state)
  await beginOutage(state)
  const offlineOutput = await completeWhileOffline(state, job, attempt)
  await restoreNetwork(state)
  await reconcileAndRegisterJ1(state, job)
  await verifyJ1OutputHistory(state, job)
  await drainPendingDraft(state)
  await verifyLookupVersions(state, job)
  await verifyLookupMissing(state)
  const duplicate = await verifyDuplicateTerminal(state, job, attempt, offlineOutput)
  const j1UsageAfterDup = await verifyNoRechargeAfterDuplicate(
    state,
    job,
    duplicate.status,
    duplicate.usageBefore,
  )
  state.phases.outageRecovery = {
    status: 'ok',
    frameJ1: job.jobId,
    executionJ1: state.ids.executionJ1,
    outputVersionJ1: state.ids.outputVersionJ1,
    outputAssetJ1: state.ids.outputAssetJ1,
    pendingDraft: state.ids.draftPending,
    pendingDraftPublished: true,
    completedWhileOffline: true,
    duplicateCompletionStatus: duplicate.status,
    usage: j1UsageAfterDup,
  }
}
