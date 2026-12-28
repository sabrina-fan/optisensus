import { bearer, errorCodeOf, requestJson } from './platform-http.mts'
import { IntegrationError } from './safety.mts'
import {
  asRecordOrThrow,
  expectProblem,
  expectStatus,
  getExecution,
  tokenFor,
  type IdentityTarget,
} from './identity-verify-http.mts'
import {
  executionIdFrom,
  executionSnapshot,
  submitScoped,
  type IsolationContext,
  type Namespaces,
  type SharedAsset,
} from './identity-verify-context.mts'
import {
  assertCrossMutationDenied,
  assertCrossQueryDenied,
  assertCrossReadDenied,
} from './identity-verify-cross.mts'
import {
  claimPrimaryAndExhaust,
  claimSecondWhilePrimaryLimited,
  cleanupOwned,
  releasePrimaryCapacity,
} from './identity-verify-capacity.mts'
import { verifyCnyReplay } from './identity-verify-cny.mts'
import { verifyForgedIdentity } from './identity-forgery.mts'

const PRIMARY_NAMESPACE_SUFFIX = 'primary'
const PNG_CONTENT_TYPE = 'image/png'

export type IdentityVerifyInput = IdentityTarget

async function verifyProbe(input: IdentityVerifyInput, primaryNamespace: string) {
  const anonymous = await requestJson(`${input.platformBaseUrl}/v1/identity/probe`)
  expectStatus('匿名访问身份探针', anonymous.status, 401, anonymous.json)
  const probeToken = tokenFor(input, 'primary', primaryNamespace, { scope: 'platform.probe' })
  const probe = await requestJson(`${input.platformBaseUrl}/v1/identity/probe`, {
    headers: bearer(probeToken),
  })
  expectStatus('主客户端身份探针', probe.status, 200, probe.json)
  const probeRecord = asRecordOrThrow(probe.json, '主客户端身份探针')
  const subject = asRecordOrThrow(probeRecord.subject, '主客户端身份探针 subject')
  const expectedSubject = {
    issuer: input.manifest.identity.issuer,
    audience: input.manifest.identity.audience,
    clientId: input.manifest.identity.primary.clientId,
    environment: input.manifest.identity.environment,
    tenantId: input.manifest.identity.tenantId,
    ownerNamespace: primaryNamespace,
    actorId: 'synthetic-primary-actor',
    scope: 'platform.probe',
  }
  for (const [key, expected] of Object.entries(expectedSubject)) {
    if (subject[key] !== expected) {
      throw new IntegrationError('IDENTITY_VERIFY_FAILED', `主客户端身份探针 subject.${key} 不符`)
    }
  }
  const deniedToken = tokenFor(input, 'primary', primaryNamespace, { scope: 'platform.probe' })
  const denied = await requestJson(`${input.platformBaseUrl}/v1/storage/uploads`, {
    method: 'POST',
    headers: bearer(deniedToken),
    bodyJson: { fileName: 'denied.png', contentType: PNG_CONTENT_TYPE, byteSize: 24 },
  })
  expectStatus('仅探针令牌调用存储写接口', denied.status, 403, denied.json)
  if (errorCodeOf(denied.json) !== 'SERVICE_SCOPE_FORBIDDEN') {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '仅探针令牌调用存储未被 scope 拒绝')
  }
  return {
    anonymousStatus: anonymous.status,
    anonymousCode: errorCodeOf(anonymous.json) ?? null,
    subject: expectedSubject,
    probeOnlyStorageStatus: denied.status,
    probeOnlyStorageCode: errorCodeOf(denied.json) ?? null,
  }
}

async function openPrimaryExecution(input: IdentityVerifyInput, namespace: string, shared: SharedAsset) {
  const key = `iso-${input.runId}`
  const first = await submitScoped(input, 'primary', namespace, key, shared)
  const a1 = executionIdFrom(first, '主应用提交执行')
  const replay = await submitScoped(input, 'primary', namespace, key, shared)
  const replayId = executionIdFrom(replay, '主应用同键重放')
  if (replayId !== a1) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '同幂等键重放未复用同一 executionId')
  }
  const queueFull = await submitScoped(input, 'primary', namespace, `${key}-a2`, shared)
  expectProblem('主应用排队满拒绝新键', queueFull, 429, 'QUEUE_FULL', [namespace])
  const snapshot = executionSnapshot(
    await getExecution(input, 'primary', namespace, a1),
    '主应用读取自身执行',
  )
  return { key, a1, replayId, snapshot }
}

async function openSecondExecution(
  input: IdentityVerifyInput,
  namespace: string,
  shared: SharedAsset,
  key: string,
) {
  const submit = await submitScoped(input, 'second', namespace, key, shared)
  const b1 = executionIdFrom(submit, '第二应用同键提交执行')
  const snapshot = executionSnapshot(
    await getExecution(input, 'second', namespace, b1),
    '第二应用读取自身执行',
  )
  return { b1, snapshot }
}

function assertDistinctExecutions(
  primary: { a1: string; snapshot: { usageId: string; assetVersionId: string } },
  second: { b1: string; snapshot: { usageId: string; assetVersionId: string } },
  sharedAsset: SharedAsset,
) {
  if (second.b1 === primary.a1) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '第二测试应用与主应用共享了幂等结果')
  }
  if (
    primary.snapshot.assetVersionId !== sharedAsset.assetVersionId ||
    second.snapshot.assetVersionId !== sharedAsset.assetVersionId
  ) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '两应用同键任务的对象归属不符')
  }
  if (primary.snapshot.usageId === second.snapshot.usageId) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '两应用共享了用量账本')
  }
}

async function openIsolation(input: IdentityVerifyInput) {
  const namespaces: Namespaces = {
    primary: `ns_${input.runId}_${PRIMARY_NAMESPACE_SUFFIX}`,
    second: `ns_${input.runId}_second`,
  }
  const sharedAsset: SharedAsset = {
    assetVersionId: `av_iso_${input.runId}_shared`,
    objectVersion: `obj_iso_${input.runId}_shared`,
  }
  const probe = await verifyProbe(input, namespaces.primary)
  const primary = await openPrimaryExecution(input, namespaces.primary, sharedAsset)
  const second = await openSecondExecution(input, namespaces.second, sharedAsset, primary.key)
  assertDistinctExecutions(primary, second, sharedAsset)
  const ctx: IsolationContext = {
    input,
    namespaces,
    sharedAsset,
    a1: primary.a1,
    b1: second.b1,
    usageA1: primary.snapshot.usageId,
    usageB1: second.snapshot.usageId,
  }
  return { probe, primary, second, sharedAsset, ctx }
}

type IsolationSetup = Awaited<ReturnType<typeof openIsolation>>
type IsolationResults = {
  crossRead: Awaited<ReturnType<typeof assertCrossReadDenied>>
  crossMutation: Awaited<ReturnType<typeof assertCrossMutationDenied>>
  crossQuery: Awaited<ReturnType<typeof assertCrossQueryDenied>>
  capacity: Awaited<ReturnType<typeof claimPrimaryAndExhaust>>
  secondUnaffected: Awaited<ReturnType<typeof claimSecondWhilePrimaryLimited>>
  forged: Awaited<ReturnType<typeof verifyForgedIdentity>>
  release: Awaited<ReturnType<typeof releasePrimaryCapacity>>
  cleanup: Awaited<ReturnType<typeof cleanupOwned>>
  cny: Awaited<ReturnType<typeof verifyCnyReplay>>
}

function buildResult(setup: IsolationSetup, results: IsolationResults) {
  const { probe, primary, second, sharedAsset, ctx } = setup
  return {
    probe,
    primaryExecutionId: primary.a1,
    secondExecutionId: second.b1,
    replaySameExecution: true,
    secondAppDistinctExecution: true,
    sharedAsset: {
      assetVersionId: sharedAsset.assetVersionId,
      objectVersion: sharedAsset.objectVersion,
      primaryAssetVersionId: primary.snapshot.assetVersionId,
      secondAssetVersionId: second.snapshot.assetVersionId,
    },
    usageAccounts: {
      primaryUsageId: ctx.usageA1,
      secondUsageId: ctx.usageB1,
      distinct: ctx.usageA1 !== ctx.usageB1,
    },
    ownReadStatus: 200,
    crossReadStatuses: results.crossRead,
    crossMutation: results.crossMutation,
    crossQuery: results.crossQuery,
    capacity: results.capacity,
    secondUnaffected: results.secondUnaffected,
    forged: results.forged,
    release: results.release,
    cleanup: results.cleanup,
    cny: results.cny,
  }
}

export async function verifyIdentityIsolation(input: IdentityVerifyInput) {
  const setup = await openIsolation(input)
  const { ctx } = setup
  const crossRead = await assertCrossReadDenied(ctx)
  const crossMutation = await assertCrossMutationDenied(ctx)
  const crossQuery = await assertCrossQueryDenied(ctx)
  const capacity = await claimPrimaryAndExhaust(ctx)
  const secondUnaffected = await claimSecondWhilePrimaryLimited(ctx)
  const forged = await verifyForgedIdentity(input, {
    primaryNamespace: ctx.namespaces.primary,
    secondNamespace: ctx.namespaces.second,
    primaryExecutionId: ctx.a1,
    primaryUsageId: ctx.usageA1,
  })
  const release = await releasePrimaryCapacity(ctx, capacity.a3)
  const cleanup = await cleanupOwned(ctx, capacity.a3, secondUnaffected.b2)
  const cny = await verifyCnyReplay(ctx)
  return buildResult(setup, {
    cny,
    crossRead,
    crossMutation,
    crossQuery,
    capacity,
    secondUnaffected,
    forged,
    release,
    cleanup,
  })
}
