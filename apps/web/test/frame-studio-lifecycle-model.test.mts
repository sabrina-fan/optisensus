import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseStudioJob } from '../lib/frame-studio-api.ts'
import {
  canRenewJob,
  cancelBadgeText,
  isCancelling,
  isTerminalConflict,
  jobStatusDescription,
  jobStatusLabel,
  mergeStudioHistory,
  needsAuthorizationRenewal,
  pollShouldStop,
  reservationLabel,
} from '../app/workbench/[workbench]/projects/[projectId]/frame-jobs/frame-studio-workspace-model.ts'

const farFuture = new Date(Date.now() + 600_000).toISOString()
const nearFuture = new Date(Date.now() + 1_000).toISOString()
const past = new Date(Date.now() - 1_000).toISOString()

function job(overrides: Record<string, unknown> = {}) {
  return {
    jobId: 'tsk_lifecycle_1',
    intentKey: 'cy-studio-life',
    status: 'running',
    progress: 20,
    executionId: 'exe_1',
    executionStatus: 'running',
    usageId: 'usg_1',
    error: null,
    output: null,
    createdAt: '2026-12-24T00:00:00.000Z',
    terminalAt: null,
    source: {
      versionId: 'astv_src',
      authorizationState: 'active',
      authorizationExpiresAt: farFuture,
    },
    intentContext: {},
    reservations: [],
    cancelRequested: false,
    cancelState: null,
    ...overrides,
  }
}

test('续签条件：运行中临期或授权阻塞自动续签，终态与远未到期不触发', () => {
  const running = job()
  assert.equal(needsAuthorizationRenewal(running), false)
  const near = job({
    source: { versionId: 'astv_src', authorizationState: 'active', authorizationExpiresAt: nearFuture },
  })
  assert.equal(needsAuthorizationRenewal(near), true)
  const expired = job({
    source: { versionId: 'astv_src', authorizationState: 'expired', authorizationExpiresAt: past },
  })
  assert.equal(needsAuthorizationRenewal(expired), true)
  const blocked = job({
    status: 'authorization_blocked',
    error: { code: 'AUTHORIZATION_EXPIRED', retryable: false },
  })
  assert.equal(needsAuthorizationRenewal(blocked), true)
  assert.equal(jobStatusLabel(blocked), '授权失效')
  assert.match(jobStatusDescription(blocked), /自动续签/u)
  assert.equal(canRenewJob(blocked), true)
  const succeeded = job({ status: 'succeeded', error: null })
  assert.equal(needsAuthorizationRenewal(succeeded), false)
  assert.equal(canRenewJob(succeeded), false)
  assert.equal(pollShouldStop(succeeded), true)
  assert.equal(pollShouldStop(running), false)
})

test('取消中与成功优先：状态标签、徽标与说明区分请求中、平台已受理与成功覆盖', () => {
  const requested = job({ cancelRequested: true, cancelState: 'requested' })
  assert.equal(isCancelling(requested), true)
  assert.equal(jobStatusLabel(requested), '取消中')
  assert.equal(cancelBadgeText(requested), '取消中 · 等待平台确认')
  assert.match(jobStatusDescription(requested), /平台权威终态/u)
  assert.equal(pollShouldStop(requested), false)
  const accepted = job({ cancelRequested: true, cancelState: 'accepted' })
  assert.equal(isCancelling(accepted), true)
  assert.equal(cancelBadgeText(accepted), '取消中 · 平台已受理取消')
  const superseded = job({
    status: 'succeeded',
    progress: 100,
    cancelRequested: true,
    cancelState: 'superseded',
  })
  assert.equal(isCancelling(superseded), false)
  assert.equal(jobStatusLabel(superseded), '已完成')
  assert.equal(cancelBadgeText(superseded), '成功优先 · 取消已覆盖')
  assert.match(jobStatusDescription(superseded), /仅结算一次/u)
  assert.equal(pollShouldStop(superseded), true)
  const cancelled = job({
    status: 'cancelled',
    progress: 0,
    cancelRequested: true,
    cancelState: 'completed',
    error: { code: 'CANCELLED_BEFORE_DISPATCH', retryable: false },
  })
  assert.equal(isCancelling(cancelled), false)
  assert.equal(jobStatusLabel(cancelled), '已取消')
  assert.equal(cancelBadgeText(cancelled), '取消已确认')
  assert.match(jobStatusDescription(cancelled), /预留已释放/u)
  assert.equal(reservationLabel('released'), '已释放')
})

test('终态失败与终态冲突：失败显示不自动重跑，冲突冻结发布与结算', () => {
  const failed = job({
    status: 'failed',
    error: { code: 'GRANT_EXPIRED', retryable: false },
    terminalAt: '2026-12-24T00:00:10.000Z',
  })
  assert.equal(jobStatusLabel(failed), '失败')
  assert.match(jobStatusDescription(failed), /不再自动重试/u)
  assert.match(jobStatusDescription(failed), /手动重试/u)
  assert.equal(needsAuthorizationRenewal(failed), false)
  const conflicts = {
    status: 'awaiting_verification',
    cancelRequested: false,
    cancelState: null,
    error: { code: 'TERMINAL_CONFLICT', retryable: false, settlement: 'disputed' },
    source: { versionId: 'astv_src', authorizationState: 'active', authorizationExpiresAt: farFuture },
  }
  assert.equal(isTerminalConflict(conflicts), true)
  assert.equal(jobStatusLabel(conflicts), '终态冲突冻结')
  assert.equal(cancelBadgeText(conflicts), '终态冲突 · 冻结')
  assert.match(jobStatusDescription(conflicts), /冻结发布与结算/u)
  assert.equal(pollShouldStop(conflicts), true)
  assert.equal(canRenewJob(conflicts), false)
  assert.equal(needsAuthorizationRenewal(conflicts), false)
})

test('历史合并保留原失败单并更新最新单，解析器保留取消与授权字段', () => {
  const oldJob = job({
    jobId: 'tsk_old',
    status: 'failed',
    error: { code: 'GRANT_EXPIRED', retryable: false },
  })
  const retry = job({ jobId: 'tsk_new', status: 'ready' })
  const merged = mergeStudioHistory([oldJob], retry)
  assert.deepEqual(
    merged.map((entry) => entry.jobId),
    ['tsk_new', 'tsk_old'],
  )
  const updated = mergeStudioHistory(merged, { ...oldJob, updatedAt: 'later' } as never)
  assert.deepEqual(
    updated.map((entry) => entry.jobId),
    ['tsk_new', 'tsk_old'],
  )
  assert.equal((updated[1] as unknown as { updatedAt?: string }).updatedAt, 'later')

  const parsed = parseStudioJob({
    status: 'ok',
    replayed: false,
    job: job({
      status: 'awaiting_verification',
      cancelRequested: true,
      cancelState: 'accepted',
      error: { code: 'GRANT_EXPIRED', retryable: false, settlement: 'disputed' },
      source: {
        versionId: 'astv_src',
        authorizationState: 'expired',
        authorizationExpiresAt: past,
      },
    }),
  })
  assert.ok(parsed)
  assert.equal(parsed.job.cancelRequested, true)
  assert.equal(parsed.job.cancelState, 'accepted')
  assert.equal(parsed.job.error?.retryable, false)
  assert.equal(parsed.job.error?.settlement, 'disputed')
  assert.equal(parsed.job.source.authorizationState, 'expired')
  assert.equal(parsed.job.source.authorizationExpiresAt, past)
})
