import {
  asRecordOrThrow,
  eventAttemptStarts,
  executionEvents,
  expectStatus,
  getExecution,
  submitFrame,
  type ActorName,
  type IdentityTarget,
} from './identity-verify-http.mts'
import { IntegrationError } from './safety.mts'

export type Namespaces = { primary: string; second: string }
export type SharedAsset = { assetVersionId: string; objectVersion: string }

export type ExecutionSnapshot = {
  executionId: string
  status: string
  usageId: string
  assetVersionId: string
}

export type IsolationContext = {
  input: IdentityTarget
  namespaces: Namespaces
  sharedAsset: SharedAsset
  a1: string
  b1: string
  usageA1: string
  usageB1: string
}

export function secretsOf(ctx: IsolationContext): string[] {
  return [ctx.a1, ctx.b1, ctx.usageA1, ctx.usageB1, ctx.namespaces.primary, ctx.namespaces.second]
}

export function executionIdFrom(response: { status: number; json: unknown }, label: string): string {
  expectStatus(label, response.status, 202, response.json)
  const record = asRecordOrThrow(response.json, label)
  if (typeof record.executionId !== 'string' || record.executionId.length === 0) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', `${label} 未返回 executionId`)
  }
  return record.executionId
}

export function executionSnapshot(
  response: { status: number; json: unknown },
  label: string,
): ExecutionSnapshot {
  expectStatus(label, response.status, 200, response.json)
  const record = asRecordOrThrow(response.json, label)
  const { executionId, status, usageId, assetVersionId } = record
  if (
    typeof executionId !== 'string' ||
    typeof status !== 'string' ||
    typeof usageId !== 'string' ||
    typeof assetVersionId !== 'string'
  ) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', `${label} 执行视图字段不完整`)
  }
  return { executionId, status, usageId, assetVersionId }
}

export function attemptFrom(
  response: { status: number; json: unknown },
  label: string,
): { attemptNumber: number; fencingToken: number } {
  expectStatus(label, response.status, 200, response.json)
  const record = asRecordOrThrow(response.json, label)
  if (typeof record.attemptNumber !== 'number' || typeof record.fencingToken !== 'number') {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', `${label} 缺少尝试编号或栅栏令牌`)
  }
  return { attemptNumber: record.attemptNumber, fencingToken: record.fencingToken }
}

export async function submitScoped(
  input: IdentityTarget,
  actor: ActorName,
  namespace: string,
  idempotencyKey: string,
  shared: SharedAsset,
) {
  return submitFrame(input, {
    actor,
    namespace,
    idempotencyKey,
    assetVersionId: shared.assetVersionId,
    objectVersion: shared.objectVersion,
  })
}

export async function snapshotOf(
  input: IdentityTarget,
  actor: ActorName,
  namespace: string,
  executionId: string,
  label: string,
) {
  return executionSnapshot(await getExecution(input, actor, namespace, executionId), label)
}

export async function attemptsOf(
  input: IdentityTarget,
  actor: ActorName,
  namespace: string,
  executionId: string,
  label: string,
) {
  return eventAttemptStarts(await executionEvents(input, actor, namespace, executionId), label)
}
