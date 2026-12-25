import type { JsonRecord } from '../integration/safety.mts'
import { resolve } from 'node:path'
import {
  expectStatus,
  getAsset,
  getDraft,
  getFrameJob,
  getTask,
  taskAction,
  taskEvents,
} from './business.mts'
import {
  loginBusiness,
  scopeForProject,
  taskUsageSnapshot,
  tokenProbeVersion,
  waitForBusinessReady,
} from './api-helpers.mts'
import { rebuildDataTopologyOnFreshHost, startTopologyServices, stopTopologyServices } from './context.mts'
import { pathExists } from './files.mts'
import { readinessEnvelope, readinessInner } from './frame-helpers.mts'
import { completeFrameJobWithProvider } from './frame-helpers.mts'
import {
  assertRecord,
  errorCodeOf,
  providerClaim,
  providerLookup,
  providerReadVersionBytes,
  providerToken,
} from './provider.mts'
import { addTimeline, check, type DrillState } from './state.mts'
import { assertEventTypes, assertTaskSettled, recordOf, recordsOf, stringOf } from './values.mts'

import type { RecoveryComposePorts } from './compose.mts'

type TopologyPorts = { readonly oldDbPorts: RecoveryComposePorts; readonly newDbPorts: RecoveryComposePorts }

async function prepareTopologyB(
  state: DrillState,
): Promise<{ readonly ports: TopologyPorts; readonly workspaceBFresh: boolean }> {
  const oldDbPorts = { ...state.env.dbPorts }
  await stopTopologyServices(state.env)
  const newDbPorts = await rebuildDataTopologyOnFreshHost(state.env)
  state.env.platformAuthMode = 'rotated-only'
  addTimeline(state, 'topology-b', 'topology_rebuilt_on_fresh_host', {
    oldDbPorts,
    newDbPorts,
    topology: state.env.topologyLabel,
    activeWorkspace: state.env.activeWorkspace.slice(state.env.runRoot.length + 1),
    platformAuthMode: state.env.platformAuthMode,
  })
  const workspaceBFresh =
    !(await pathExists(resolve(state.env.activeWorkspace, 'worker-work'))) &&
    !(await pathExists(resolve(state.env.activeWorkspace, 'preview-cache')))
  const running = await startTopologyServices(state.env)
  addTimeline(state, 'topology-b', 'topology_b_services_started', { pids: running.pids })
  await loginBusiness(state)
  const ready = await waitForBusinessReady(state, 20_000)
  check(
    state,
    '拓扑 B 接入同一测试库与对象存储后业务 /ready 200',
    ready.status === 200,
    `status=${ready.status} body=${JSON.stringify(ready.json).slice(0, 200)}`,
  )
  check(state, '拓扑 B 使用全新本地工作区目录（缓存/临时盘为空）', workspaceBFresh)
  return { ports: { oldDbPorts, newDbPorts }, workspaceBFresh }
}

async function verifyTopologyCutoverKeys(state: DrillState, versionId: string) {
  const oldAfterCutover = await tokenProbeVersion(
    state,
    providerToken(state.env, state.caller, { key: 'old' }),
    versionId,
  )
  const rotatedAfterCutover = await tokenProbeVersion(
    state,
    providerToken(state.env, state.caller, { key: 'rotated' }),
    versionId,
  )
  const expiredAfterCutover = await tokenProbeVersion(
    state,
    providerToken(state.env, state.caller, { key: 'rotated', ttlSeconds: -10 }),
    versionId,
  )
  check(
    state,
    '轮换切流后旧密钥被拒绝、新密钥可用',
    oldAfterCutover.status === 401 &&
      rotatedAfterCutover.status === 200 &&
      expiredAfterCutover.status === 401,
    `old=${oldAfterCutover.status} rotated=${rotatedAfterCutover.status} expired=${expiredAfterCutover.status}`,
  )
  return { oldAfterCutover, rotatedAfterCutover, expiredAfterCutover }
}

type TopologyHistory = {
  readonly versions: readonly unknown[]
  readonly d1: JsonRecord | undefined
  readonly d2: JsonRecord | undefined
  readonly j1: JsonRecord | undefined
  readonly rejectTask: JsonRecord | undefined
  readonly approveTask: JsonRecord | undefined
}

async function readTopologyHistory(state: DrillState): Promise<TopologyHistory> {
  const asset = await getAsset(state.biz, state.source.assetId)
  const versions = recordsOf(assertRecord(asset.asset, '拓扑 B 素材详情').versions)
  const d1 = recordOf((await getDraft(state.biz, state.ids.draft1 ?? '')).draft)
  const d2 = recordOf(
    (await getDraft(scopeForProject(state, state.ids.project2 ?? ''), state.ids.draftPending ?? '')).draft,
  )
  const j1 = recordOf((await getFrameJob(state.biz, state.ids.frameJ1 ?? '')).job)
  const rejectTask = recordOf((await getTask(state.biz, state.ids.taskReject ?? '')).task)
  const approveTask = recordOf((await getTask(state.biz, state.ids.taskApprove ?? '')).task)
  return { versions, d1, d2, j1, rejectTask, approveTask }
}

function stateIs(task: JsonRecord | undefined, status: string): boolean {
  return task?.status === status
}

function rejectedTaskPreserved(task: JsonRecord | undefined): boolean {
  return stateIs(task, 'failed') && task?.approvalStatus === 'rejected'
}

function pendingTaskPreserved(task: JsonRecord | undefined): boolean {
  return stateIs(task, 'awaiting_approval') && task?.approvalStatus === 'pending'
}

function topologyHistoryPreserved(history: TopologyHistory): boolean {
  const tasksOk =
    stateIs(history.j1, 'succeeded') &&
    rejectedTaskPreserved(history.rejectTask) &&
    pendingTaskPreserved(history.approveTask)
  return (
    history.versions.length >= 2 &&
    stateIs(history.d1, 'published') &&
    stateIs(history.d2, 'published') &&
    tasksOk
  )
}

async function verifyTopologyHistory(state: DrillState): Promise<void> {
  const history = await readTopologyHistory(state)
  check(
    state,
    '拓扑重建后历史、草稿、拒绝审批与在途成功状态均保留',
    topologyHistoryPreserved(history),
    `versions=${history.versions.length} d1=${String(history.d1?.status)} d2=${String(history.d2?.status)} j1=${String(history.j1?.status)} reject=${String(history.rejectTask?.status)} approve=${String(history.approveTask?.status)}`,
  )
}

async function verifyTopologyObjects(state: DrillState): Promise<void> {
  const j1Settled = await taskUsageSnapshot(state, state.ids.frameJ1 ?? '')
  assertTaskSettled(state, '拓扑重建后 J1 已结算费用保持一致', j1Settled)
  const outputBytes = await providerReadVersionBytes(state.env, state.caller, state.ids.outputVersionJ1 ?? '')
  check(
    state,
    '拓扑重建后对象存储中的正式输出可读',
    outputBytes.status === 200 && outputBytes.sha256 === state.media.outputJpeg.sha256,
    `status=${outputBytes.status}`,
  )
  const sourceBytes = await providerReadVersionBytes(state.env, state.caller, state.source.v2.versionId)
  check(
    state,
    '拓扑重建后对象存储中的正式源对象可读',
    sourceBytes.status === 200 && sourceBytes.sha256 === state.source.v2.sha256,
    `status=${sourceBytes.status}`,
  )
  const readiness = await readinessEnvelope(state, {
    kind: 'version',
    assetId: state.source.assetId,
    versionId: state.source.v2.versionId,
    mapping: state.mapping,
    requestPoint: state.requestPoint,
  })
  check(
    state,
    '拓扑重建后重新探测源素材可定位',
    readinessInner(readiness).state === 'locatable',
    JSON.stringify(readinessInner(readiness)).slice(0, 300),
  )
}

async function verifyTopologyLookups(state: DrillState): Promise<void> {
  for (const version of ['v1', 'v2'] as const) {
    const found = await providerLookup({
      env: state.env,
      caller: state.caller,
      version,
      idempotencyKey: `qa-rec-inflight-${state.env.runId}`,
      traceId: `qa-rec-trace-topology-b-lookup-${version}`,
    })
    check(
      state,
      `拓扑重建后兼容版本 ${version} 仍可回查 J1`,
      found.status === 200 && stringOf(recordOf(found.json)?.executionId) === state.ids.executionJ1,
      `status=${found.status} execution=${String(stringOf(recordOf(found.json)?.executionId))}`,
    )
  }
}

async function approveAndDispatchOnTopologyB(state: DrillState): Promise<void> {
  const approveResponse = await taskAction(state.biz, state.ids.taskApprove ?? '', 'approve', {
    decision: 'approve',
  })
  const approveBody = expectStatus(approveResponse, [200], '批准待审批任务')
  const approved = assertRecord(approveBody.task, '批准后的任务')
  check(
    state,
    '拓扑重建后恢复待审批任务并批准',
    approved.status === 'ready' && approved.approvalStatus === 'approved',
    `status=${String(approved.status)} approval=${String(approved.approvalStatus)}`,
  )
  const approveEvents = await taskEvents(state.biz, state.ids.taskApprove ?? '')
  assertEventTypes(state, '批准审批任务记录 task.approved', approveEvents, ['task.approved'])
  const dispatchResponse = await taskAction(state.biz, state.ids.taskApprove ?? '', 'reconcile', {})
  const dispatched = assertRecord(
    assertRecord(expectStatus(dispatchResponse, [200], '批准后派发任务').task, '批准后派发任务'),
    '批准后派发任务详情',
  )
  const approveExecutionId = stringOf(dispatched.executionId)
  check(
    state,
    '批准后任务使用轮换密钥提交平台成功',
    dispatched.status === 'accepted' && approveExecutionId !== undefined,
    `status=${String(dispatched.status)} execution=${String(approveExecutionId)}`,
  )
  state.ids.executionApprove = approveExecutionId ?? ''
}

type ApproveClaim = Awaited<ReturnType<typeof providerClaim>>

async function completeApprovedTask(state: DrillState, claim: ApproveClaim): Promise<JsonRecord> {
  check(
    state,
    '拓扑重建后模拟供应商认领审批任务执行',
    claim.status === 200 && claim.attempt !== undefined,
    `status=${claim.status} code=${errorCodeOf(claim.response) ?? ''}`,
  )
  await completeFrameJobWithProvider(state, {
    jobId: state.ids.taskApprove ?? '',
    executionId: state.ids.executionApprove ?? '',
    attempt: claim.attempt!,
    leaseOwner: 'provider-approve',
  })
  const approveReconcile = await taskAction(state.biz, state.ids.taskApprove ?? '', 'reconcile', {})
  const finalBody = assertRecord(
    expectStatus(approveReconcile, [200], '审批任务完成对账').task,
    '审批任务完成对账 task',
  )
  check(
    state,
    '拓扑重建后审批任务对账成功并登记输出',
    finalBody.status === 'succeeded' && finalBody.output !== null,
    `status=${String(finalBody.status)}`,
  )
  const approveUsage = await taskUsageSnapshot(state, state.ids.taskApprove ?? '')
  assertTaskSettled(state, '审批任务按实测结算一次', approveUsage)
  const approveAllEvents = await taskEvents(state.biz, state.ids.taskApprove ?? '')
  assertEventTypes(state, '审批任务完整审计事件', approveAllEvents, [
    'task.approved',
    'task.submitted',
    'task.budget_settled',
  ])
  return approveUsage as unknown as JsonRecord
}

export async function phaseTopologyRebuild(state: DrillState): Promise<void> {
  const { ports, workspaceBFresh } = await prepareTopologyB(state)
  const cutover = await verifyTopologyCutoverKeys(state, state.source.v2.versionId)
  await verifyTopologyHistory(state)
  await verifyTopologyObjects(state)
  await verifyTopologyLookups(state)
  await approveAndDispatchOnTopologyB(state)
  const approveClaim = await providerClaim({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionApprove ?? '',
    leaseOwner: 'provider-approve',
    leaseTtlMs: 30_000,
  })
  const approveUsage = await completeApprovedTask(state, approveClaim)
  state.phases.topologyB = {
    status: 'ok',
    oldDbPorts: ports.oldDbPorts,
    newDbPorts: ports.newDbPorts,
    workspaceBfresh: workspaceBFresh,
    cutover: {
      old: cutover.oldAfterCutover.status,
      rotated: cutover.rotatedAfterCutover.status,
      expired: cutover.expiredAfterCutover.status,
    },
    approveExecutionId: state.ids.executionApprove,
    approveUsage,
    j1Settled: await taskUsageSnapshot(state, state.ids.frameJ1 ?? ''),
  }
}
