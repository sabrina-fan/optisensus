import { cancelExecution, claimExecution, expectProblem, expectStatus } from './identity-verify-http.mts'
import { ownUsageView } from './identity-verify-cross.mts'
import {
  attemptFrom,
  attemptsOf,
  executionIdFrom,
  snapshotOf,
  submitScoped,
  type IsolationContext,
} from './identity-verify-context.mts'
import { IntegrationError } from './safety.mts'

async function claimPrimaryFirst(ctx: IsolationContext) {
  const { input, namespaces } = ctx
  const claim = await claimExecution(input, 'primary', namespaces.primary, ctx.a1, {
    leaseOwner: 'qa-worker-a1',
  })
  const attempt = attemptFrom(claim, '主应用认领执行')
  const running = await snapshotOf(input, 'primary', namespaces.primary, ctx.a1, '认领后读取主应用执行')
  if (running.status !== 'running') {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '主应用认领后状态不是 running')
  }
  const a1Attempts = await attemptsOf(input, 'primary', namespaces.primary, ctx.a1, '认领后主应用事件')
  if (a1Attempts !== 1) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '主应用认领尝试次数不是 1')
  }
  return { attempt, a1Attempts }
}

async function queuePrimarySecondTask(ctx: IsolationContext) {
  const { input, namespaces, sharedAsset } = ctx
  const a3Submit = await submitScoped(
    input,
    'primary',
    namespaces.primary,
    `iso-${input.runId}-a3`,
    sharedAsset,
  )
  const a3 = executionIdFrom(a3Submit, '主应用第二任务排队')
  const a4Submit = await submitScoped(
    input,
    'primary',
    namespaces.primary,
    `iso-${input.runId}-a4`,
    sharedAsset,
  )
  expectProblem('主应用排队再满拒绝', a4Submit, 429, 'QUEUE_FULL', [namespaces.primary])
  return { a3, queueFullStatus: a4Submit.status }
}

async function assertPrimaryCapacityLimited(ctx: IsolationContext, a3: string) {
  const { input, namespaces } = ctx
  const a3Limited = await claimExecution(input, 'primary', namespaces.primary, a3, {
    leaseOwner: 'qa-worker-a3',
  })
  expectProblem('主应用并发上限拒绝认领', a3Limited, 429, 'CAPACITY_LIMITED', [namespaces.primary])
  const a3Snapshot = await snapshotOf(
    input,
    'primary',
    namespaces.primary,
    a3,
    '并发拒绝后读取主应用排队任务',
  )
  if (a3Snapshot.status !== 'queued') {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '容量拒绝后主应用排队任务状态改变')
  }
  const a3Attempts = await attemptsOf(
    input,
    'primary',
    namespaces.primary,
    a3,
    '并发拒绝后主应用排队任务事件',
  )
  if (a3Attempts !== 0) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '容量拒绝后产生了主应用执行尝试')
  }
  return { a3Attempts, capacityLimitedStatus: a3Limited.status }
}

export async function claimPrimaryAndExhaust(ctx: IsolationContext) {
  const first = await claimPrimaryFirst(ctx)
  const queued = await queuePrimarySecondTask(ctx)
  const limited = await assertPrimaryCapacityLimited(ctx, queued.a3)
  return {
    a3: queued.a3,
    attemptNumber: first.attempt.attemptNumber,
    fencingToken: first.attempt.fencingToken,
    a1Attempts: first.a1Attempts,
    a3Attempts: limited.a3Attempts,
    queueFullStatus: queued.queueFullStatus,
    capacityLimitedStatus: limited.capacityLimitedStatus,
  }
}

export async function claimSecondWhilePrimaryLimited(ctx: IsolationContext) {
  const { input, namespaces, sharedAsset } = ctx
  const b2Submit = await submitScoped(
    input,
    'second',
    namespaces.second,
    `iso-${input.runId}-b2`,
    sharedAsset,
  )
  const b2 = executionIdFrom(b2Submit, '主应用限额下第二应用新键提交')
  const b1Claim = await claimExecution(input, 'second', namespaces.second, ctx.b1, {
    leaseOwner: 'qa-worker-b1',
  })
  const b1Attempt = attemptFrom(b1Claim, '主应用限额下第二应用认领首任务')
  const b2Claim = await claimExecution(input, 'second', namespaces.second, b2, {
    leaseOwner: 'qa-worker-b2',
  })
  const b2Attempt = attemptFrom(b2Claim, '主应用限额下第二应用认领次任务')
  const b1Attempts = await attemptsOf(input, 'second', namespaces.second, ctx.b1, '第二应用首任务事件')
  const b2Attempts = await attemptsOf(input, 'second', namespaces.second, b2, '第二应用次任务事件')
  if (b1Attempts !== 1 || b2Attempts !== 1) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '第二应用尝试次数不符')
  }
  return {
    b2,
    b1AttemptNumber: b1Attempt.attemptNumber,
    b2AttemptNumber: b2Attempt.attemptNumber,
    b1Attempts,
    b2Attempts,
  }
}

export async function releasePrimaryCapacity(ctx: IsolationContext, a3: string) {
  const { input, namespaces } = ctx
  const cancelA1 = await cancelExecution(input, 'primary', namespaces.primary, ctx.a1)
  expectStatus('取消主应用首任务释放容量', cancelA1.status, 202, cancelA1.json)
  const cancelled = await snapshotOf(input, 'primary', namespaces.primary, ctx.a1, '取消后读取主应用首任务')
  if (cancelled.status !== 'cancelled') {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '取消后主应用首任务状态不符')
  }
  const a3Claim = await claimExecution(input, 'primary', namespaces.primary, a3, {
    leaseOwner: 'qa-worker-a3',
  })
  const attempt = attemptFrom(a3Claim, '容量释放后认领主应用排队任务')
  const a3Attempts = await attemptsOf(
    input,
    'primary',
    namespaces.primary,
    a3,
    '容量释放后主应用排队任务事件',
  )
  if (attempt.attemptNumber !== 1 || a3Attempts !== 1) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '容量释放后主应用尝试次数不符')
  }
  return { a1Status: cancelled.status, a3AttemptNumber: attempt.attemptNumber, a3Attempts }
}

export async function cleanupOwned(ctx: IsolationContext, a3: string, b2: string) {
  const { input, namespaces } = ctx
  const cancels = [
    {
      label: '取消主应用排队任务',
      response: await cancelExecution(input, 'primary', namespaces.primary, a3),
    },
    {
      label: '取消第二应用首任务',
      response: await cancelExecution(input, 'second', namespaces.second, ctx.b1),
    },
    { label: '取消第二应用次任务', response: await cancelExecution(input, 'second', namespaces.second, b2) },
  ]
  for (const item of cancels) {
    expectStatus(item.label, item.response.status, 202, item.response.json)
  }
  const a3Final = await snapshotOf(input, 'primary', namespaces.primary, a3, '清理后读取主应用排队任务')
  const b1Final = await snapshotOf(input, 'second', namespaces.second, ctx.b1, '清理后读取第二应用首任务')
  const b2Final = await snapshotOf(input, 'second', namespaces.second, b2, '清理后读取第二应用次任务')
  const ownA1 = await ownUsageView(ctx, 'primary', namespaces.primary, ctx.usageA1, ctx.a1)
  const ownB1 = await ownUsageView(ctx, 'second', namespaces.second, ctx.usageB1, ctx.b1)
  return {
    statuses: { a3: a3Final.status, b1: b1Final.status, b2: b2Final.status },
    ownA1,
    ownB1,
  }
}
