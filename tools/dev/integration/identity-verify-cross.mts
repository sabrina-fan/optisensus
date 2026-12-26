import {
  asRecordOrThrow,
  cancelExecution,
  claimExecution,
  executionEvents,
  expectProblem,
  expectStatus,
  getExecution,
  tokenFor,
  usageDetail,
  usageRecord,
  type ActorName,
} from './identity-verify-http.mts'
import { attemptsOf, secretsOf, snapshotOf, type IsolationContext } from './identity-verify-context.mts'
import { IntegrationError } from './safety.mts'

export async function assertCrossReadDenied(ctx: IsolationContext) {
  const { input, namespaces, a1, b1 } = ctx
  const secrets = secretsOf(ctx)
  const secondReadsA1 = await getExecution(input, 'second', namespaces.second, a1)
  expectProblem('第二应用读取主应用执行', secondReadsA1, 403, 'FORBIDDEN', secrets)
  const primaryReadsB1 = await getExecution(input, 'primary', namespaces.primary, b1)
  expectProblem('主应用读取第二应用执行', primaryReadsB1, 403, 'FORBIDDEN', secrets)
  return { secondReadsPrimary: secondReadsA1.status, primaryReadsSecond: primaryReadsB1.status }
}

export async function assertCrossMutationDenied(ctx: IsolationContext) {
  const { input, namespaces, a1, b1 } = ctx
  const secrets = secretsOf(ctx)
  const businessClaim = await claimExecution(input, 'primary', namespaces.primary, a1, {
    token: tokenFor(input, 'primary', namespaces.primary),
  })
  expectProblem('业务令牌认领本应用执行', businessClaim, 403, 'FORBIDDEN', secrets)
  const secondClaimA1 = await claimExecution(input, 'second', namespaces.second, a1, {
    leaseOwner: 'intruder-second-app',
  })
  expectProblem('第二应用认领主应用执行', secondClaimA1, 403, 'FORBIDDEN', secrets)
  const primaryClaimB1 = await claimExecution(input, 'primary', namespaces.primary, b1, {
    leaseOwner: 'intruder-primary-app',
  })
  expectProblem('主应用认领第二应用执行', primaryClaimB1, 403, 'FORBIDDEN', secrets)
  const secondCancelA1 = await cancelExecution(input, 'second', namespaces.second, a1)
  expectProblem('第二应用取消主应用执行', secondCancelA1, 403, 'FORBIDDEN', secrets)
  const primaryCancelB1 = await cancelExecution(input, 'primary', namespaces.primary, b1)
  expectProblem('主应用取消第二应用执行', primaryCancelB1, 403, 'FORBIDDEN', secrets)
  const a1After = await snapshotOf(input, 'primary', namespaces.primary, a1, '跨应用拒绝后读取主应用执行')
  const b1After = await snapshotOf(input, 'second', namespaces.second, b1, '跨应用拒绝后读取第二应用执行')
  if (a1After.status !== 'queued' || b1After.status !== 'queued') {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '跨应用认领或取消改变了执行状态')
  }
  const { a1Attempts, b1Attempts } = await attemptsAfterMutation(ctx)
  return {
    secondClaimPrimary: secondClaimA1.status,
    primaryClaimSecond: primaryClaimB1.status,
    secondCancelPrimary: secondCancelA1.status,
    primaryCancelSecond: primaryCancelB1.status,
    a1Attempts,
    b1Attempts,
  }
}

async function attemptsAfterMutation(ctx: IsolationContext) {
  const { input, namespaces, a1, b1 } = ctx
  const a1Attempts = await attemptsOf(input, 'primary', namespaces.primary, a1, '跨应用拒绝后主应用事件')
  const b1Attempts = await attemptsOf(input, 'second', namespaces.second, b1, '跨应用拒绝后第二应用事件')
  if (a1Attempts !== 0 || b1Attempts !== 0) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '跨应用认领产生了执行尝试')
  }
  return { a1Attempts, b1Attempts }
}

export async function ownUsageView(
  ctx: IsolationContext,
  actor: ActorName,
  namespace: string,
  usageId: string,
  executionId: string,
) {
  const response = await usageRecord(ctx.input, actor, namespace, usageId)
  expectStatus('读取自身用量', response.status, 200, response.json)
  const view = asRecordOrThrow(response.json, '读取自身用量')
  if (view.executionId !== executionId || view.assetVersionId !== ctx.sharedAsset.assetVersionId) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '自身用量归属的账本或对象不符')
  }
  const detail = await usageDetail(ctx.input, actor, namespace, usageId)
  expectStatus('读取自身用量明细', detail.status, 200, detail.json)
  return {
    usageId,
    executionId,
    assetVersionId: view.assetVersionId,
    state: view.state,
    quantity: view.quantity,
    detailReadable: detail.status === 200,
  }
}

export async function assertCrossQueryDenied(ctx: IsolationContext) {
  const { input, namespaces, a1, b1, usageA1, usageB1 } = ctx
  const secrets = secretsOf(ctx)
  const secondEvents = await executionEvents(input, 'second', namespaces.second, a1)
  expectProblem('第二应用读取主应用事件', secondEvents, 403, 'FORBIDDEN', secrets)
  const primaryEvents = await executionEvents(input, 'primary', namespaces.primary, b1)
  expectProblem('主应用读取第二应用事件', primaryEvents, 403, 'FORBIDDEN', secrets)
  const usageCross = await crossUsageDenied(ctx, usageA1, usageB1)
  const ownA1 = await ownUsageView(ctx, 'primary', namespaces.primary, usageA1, a1)
  const ownB1 = await ownUsageView(ctx, 'second', namespaces.second, usageB1, b1)
  return {
    crossEvents: { secondReadsPrimary: secondEvents.status, primaryReadsSecond: primaryEvents.status },
    crossUsage: usageCross.record,
    crossUsageDetail: usageCross.detail,
    ownA1,
    ownB1,
  }
}

async function crossUsageDenied(ctx: IsolationContext, usageA1: string, usageB1: string) {
  const { input, namespaces } = ctx
  const secrets = secretsOf(ctx)
  const secondUsage = await usageRecord(input, 'second', namespaces.second, usageA1)
  expectProblem('第二应用读取主应用用量', secondUsage, 404, 'NOT_FOUND', secrets)
  const primaryUsage = await usageRecord(input, 'primary', namespaces.primary, usageB1)
  expectProblem('主应用读取第二应用用量', primaryUsage, 404, 'NOT_FOUND', secrets)
  const secondDetail = await usageDetail(input, 'second', namespaces.second, usageA1)
  expectProblem('第二应用读取主应用用量明细', secondDetail, 404, 'NOT_FOUND', secrets)
  const primaryDetail = await usageDetail(input, 'primary', namespaces.primary, usageB1)
  expectProblem('主应用读取第二应用用量明细', primaryDetail, 404, 'NOT_FOUND', secrets)
  return {
    record: { secondReadsPrimary: secondUsage.status, primaryReadsSecond: primaryUsage.status },
    detail: { secondReadsPrimary: secondDetail.status, primaryReadsSecond: primaryDetail.status },
  }
}
