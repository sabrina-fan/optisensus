import type { JsonRecord } from '../integration/safety.mts'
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
  restartAllServices,
  scopeForProject,
  taskUsageSnapshot,
  waitForBusinessReady,
} from './api-helpers.mts'
import { restartDataContainers } from './context.mts'
import { assertRecord, providerGetExecution, providerReadVersionBytes, providerVersion } from './provider.mts'
import { addTimeline, check, type DrillState } from './state.mts'
import {
  assertEventTypes,
  assertTaskReleased,
  assertTaskSettled,
  errorCodeOfJob,
  recordOf,
  recordsOf,
  stringOf,
} from './values.mts'

function publishedDraft(draft: JsonRecord | undefined): boolean {
  return draft?.status === 'published'
}

function j1Registered(job: JsonRecord | undefined): boolean {
  return job?.status === 'succeeded' && stringOf(recordOf(job.output)?.objectVersion) !== undefined
}

function awaitingDecision(task: JsonRecord | undefined): boolean {
  return task?.status === 'awaiting_approval' && task.approvalStatus === 'pending'
}

async function verifyRestartHistory(state: DrillState): Promise<number> {
  const asset = await getAsset(state.biz, state.source.assetId)
  const assetDetail = assertRecord(asset.asset, '服务重启后素材详情')
  const versions = recordsOf(assetDetail.versions)
  check(state, '服务重启后素材版本历史仍完整', versions.length >= 2, `versions=${versions.length}`)
  const draft1 = await getDraft(state.biz, state.ids.draft1 ?? '')
  check(
    state,
    '服务重启后已发布草稿仍可回查',
    publishedDraft(recordOf(draft1.draft)),
    `status=${String(recordOf(draft1.draft)?.status)}`,
  )
  const scope2 = scopeForProject(state, state.ids.project2 ?? '')
  const draft2 = await getDraft(scope2, state.ids.draftPending ?? '')
  check(
    state,
    '服务重启后补登引用草稿仍为已发布',
    publishedDraft(recordOf(draft2.draft)),
    `status=${String(recordOf(draft2.draft)?.status)}`,
  )
  const j1 = await getFrameJob(state.biz, state.ids.frameJ1 ?? '')
  check(
    state,
    '服务重启后在途任务 J1 保持成功与登记输出',
    j1Registered(recordOf(j1.job)),
    `status=${String(recordOf(j1.job)?.status)}`,
  )
  return versions.length
}

async function verifyRestartOutputsAndApprovals(state: DrillState): Promise<void> {
  const outputBytes = await providerReadVersionBytes(state.env, state.caller, state.ids.outputVersionJ1 ?? '')
  check(
    state,
    '服务重启后已登记输出对象仍可读',
    outputBytes.status === 200 && outputBytes.sha256 === state.media.outputJpeg.sha256,
    `status=${outputBytes.status}`,
  )
  const settled = await taskUsageSnapshot(state, state.ids.frameJ1 ?? '')
  assertTaskSettled(state, '服务重启后 J1 结算记录保持一次', settled)
  await verifyPendingApprovals(state)
}

async function verifyPendingApprovals(state: DrillState): Promise<void> {
  const approveBefore = recordOf((await getTask(state.biz, state.ids.taskApprove ?? '')).task)
  check(
    state,
    '服务重启后待审批任务保持等待审批',
    awaitingDecision(approveBefore),
    `status=${String(approveBefore?.status)} approval=${String(approveBefore?.approvalStatus)}`,
  )
  const rejectBefore = recordOf((await getTask(state.biz, state.ids.taskReject ?? '')).task)
  check(
    state,
    '服务重启后待拒绝审批任务保持等待审批',
    awaitingDecision(rejectBefore),
    `status=${String(rejectBefore?.status)} approval=${String(rejectBefore?.approvalStatus)}`,
  )
}

async function verifyContainerRestart(state: DrillState): Promise<void> {
  await restartDataContainers(state.env)
  addTimeline(state, 'restart', 'containers_restarted', {})
  await loginBusiness(state)
  const ready = await waitForBusinessReady(state, 20_000)
  check(
    state,
    '数据容器重启后业务 /ready 恢复 200',
    ready.status === 200,
    `status=${ready.status} body=${JSON.stringify(ready.json).slice(0, 200)}`,
  )
  const j1Exec = await providerGetExecution({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionJ1 ?? '',
    traceId: 'qa-rec-trace-container-restart-j1',
  })
  check(
    state,
    '数据容器重启后平台终态查询仍成功',
    j1Exec.status === 200 && recordOf(j1Exec.json)?.status === 'succeeded',
    `status=${j1Exec.status} execution=${String(recordOf(j1Exec.json)?.status)}`,
  )
  const outputAfterContainer = await providerVersion(state.env, state.caller, state.ids.outputVersionJ1 ?? '')
  check(
    state,
    '数据容器重启后对象版本仍 ready',
    outputAfterContainer.version?.status === 'ready',
    `status=${String(outputAfterContainer.version?.status)}`,
  )
  const assetAfterContainer = await getAsset(state.biz, state.source.assetId)
  check(state, '数据容器重启后历史素材仍可回查', assetAfterContainer.asset !== undefined)
}

async function rejectAfterContainerRestart(state: DrillState): Promise<JsonRecord> {
  const rejectResponse = await taskAction(state.biz, state.ids.taskReject ?? '', 'approve', {
    decision: 'reject',
  })
  const rejectBody = expectStatus(rejectResponse, [200], '拒绝审批任务')
  const rejected = assertRecord(rejectBody.task, '拒绝后的任务')
  check(
    state,
    '数据容器重启后拒绝审批生效',
    rejected.status === 'failed' &&
      rejected.approvalStatus === 'rejected' &&
      errorCodeOfJob(rejected) === 'APPROVAL_REJECTED',
    `status=${String(rejected.status)} approval=${String(rejected.approvalStatus)} error=${JSON.stringify(rejected.error)}`,
  )
  const rejectEvents = await taskEvents(state.biz, state.ids.taskReject ?? '')
  assertEventTypes(state, '拒绝审批任务审计完整', rejectEvents, ['task.rejected', 'task.budget_released'])
  const rejectedUsage = await taskUsageSnapshot(state, state.ids.taskReject ?? '')
  assertTaskReleased(state, '拒绝审批任务释放预算且不结算', rejectedUsage, 'approval_rejected')
  return rejectedUsage as unknown as JsonRecord
}

export async function phaseServiceAndContainerRestart(state: DrillState): Promise<void> {
  await restartAllServices(state, 'restart', '服务重启')
  const versions = await verifyRestartHistory(state)
  await verifyRestartOutputsAndApprovals(state)
  addTimeline(state, 'restart', 'service_restart_verified', { versions })
  await verifyContainerRestart(state)
  const rejectedUsage = await rejectAfterContainerRestart(state)
  const settled = await taskUsageSnapshot(state, state.ids.frameJ1 ?? '')
  state.phases.restarts = {
    status: 'ok',
    servicesRestarted: true,
    containersRestarted: true,
    j1Usage: settled,
    rejectedUsage,
    pendingApprovalPreserved: true,
  }
}
