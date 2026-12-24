import { randomUUID } from 'node:crypto'
import { FULL_SERVICE_SCOPE, signActorToken } from './identity-token.mts'
import { bearer, errorCodeOf, requestJson } from './platform-http.mts'
import type { RuntimeManifest, RuntimeSecrets } from './runtime-files.mts'
import { IntegrationError, isRecord } from './safety.mts'

const PRIMARY_NAMESPACE_SUFFIX = 'primary'
const PRIMARY_ACTOR = 'synthetic-primary-actor'
const SECOND_ACTOR = 'synthetic-second-actor'
const FAR_EXPIRY_MS = 10 * 60_000
const PNG_CONTENT_TYPE = 'image/png'
const SOURCE_SHA = 'a'.repeat(64)

export type IdentityVerifyInput = {
  manifest: RuntimeManifest
  runtimeSecrets: RuntimeSecrets
  platformBaseUrl: string
  runId: string
}

function expectStatus(label: string, status: number, expected: number, json: unknown): void {
  if (status !== expected) {
    const code = errorCodeOf(json) ?? 'UNKNOWN'
    throw new IntegrationError(
      'IDENTITY_VERIFY_FAILED',
      `${label} 预期状态 ${expected}，实际 ${status}（${code}）`,
    )
  }
}

function asRecordOrThrow(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', `${label} 响应不是对象`)
  }
  return value
}

function actorContext(
  input: IdentityVerifyInput,
  actor: 'primary' | 'second',
  namespace: string,
  actorId: string,
  traceId: string,
) {
  const grant = actor === 'second' ? input.manifest.identity.second : input.manifest.identity.primary
  return {
    clientId: grant.clientId,
    environment: input.manifest.identity.environment,
    tenantId: input.manifest.identity.tenantId,
    namespace,
    actorId,
    traceId,
  }
}

function frameSubmitBody(input: {
  context: ReturnType<typeof actorContext>
  idempotencyKey: string
  assetVersionId: string
  objectVersion: string
}) {
  const expiresAt = new Date(Date.now() + FAR_EXPIRY_MS).toISOString()
  return {
    contractVersion: '0.2.0',
    context: input.context,
    idempotencyKey: input.idempotencyKey,
    assetVersionId: input.assetVersionId,
    transfer: {
      readGrants: [
        {
          role: 'source',
          url: 'https://media-grants.optisensus.invalid/source/synthetic',
          expiresAt,
          sha256: SOURCE_SHA,
          byteSize: 24,
          objectVersion: input.objectVersion,
        },
      ],
      writeGrant: {
        url: 'https://media-grants.optisensus.invalid/output/synthetic',
        expiresAt,
        maxBytes: 65_536,
        contentType: PNG_CONTENT_TYPE,
      },
    },
    selection: { strategy: 'timestamp', point: { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 1000 } },
    output: { format: 'png', sizing: { mode: 'long-edge', maxLongEdge: 1280 } },
    operation: 'media.frame',
  }
}

function traceHeaders(ownerNamespace: string, actorId: string, tenantId: string) {
  return {
    'x-tenant-id': tenantId,
    'x-namespace': ownerNamespace,
    'x-actor-id': actorId,
    'x-trace-id': randomUUID(),
  }
}

async function submitJob(
  input: IdentityVerifyInput,
  actor: 'primary' | 'second',
  namespace: string,
  actorId: string,
  idempotencyKey: string,
): Promise<{ executionId: string }> {
  const body = frameSubmitBody({
    context: actorContext(input, actor, namespace, actorId, randomUUID()),
    idempotencyKey,
    assetVersionId: `av_iso_${input.runId}_${actor}`,
    objectVersion: `obj_iso_${input.runId}_${actor}`,
  })
  const { token } = signActorToken({
    manifest: input.manifest,
    runtimeSecrets: input.runtimeSecrets,
    actor,
    ownerNamespace: namespace,
    actorId,
    scope: FULL_SERVICE_SCOPE,
  })
  const response = await requestJson(`${input.platformBaseUrl}/v2/media/frame-jobs`, {
    method: 'POST',
    headers: bearer(token),
    bodyJson: body,
  })
  expectStatus(`${actor} 提交执行`, response.status, 202, response.json)
  const record = asRecordOrThrow(response.json, `${actor} 提交执行`)
  const executionId = record.executionId
  if (typeof executionId !== 'string' || executionId.length === 0) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '提交执行未返回 executionId')
  }
  return { executionId }
}

async function getExecution(
  input: IdentityVerifyInput,
  actor: 'primary' | 'second',
  namespace: string,
  actorId: string,
  executionId: string,
): Promise<{ status: number; json: unknown }> {
  const { token } = signActorToken({
    manifest: input.manifest,
    runtimeSecrets: input.runtimeSecrets,
    actor,
    ownerNamespace: namespace,
    actorId,
    scope: FULL_SERVICE_SCOPE,
  })
  const headers = {
    ...bearer(token),
    ...traceHeaders(namespace, actorId, input.manifest.identity.tenantId),
  }
  const response = await requestJson(`${input.platformBaseUrl}/v2/executions/${executionId}`, {
    headers,
  })
  return { status: response.status, json: response.json }
}

async function crossClaim(
  input: IdentityVerifyInput,
  namespace: string,
  actorId: string,
  executionId: string,
): Promise<{ status: number; json: unknown }> {
  const { token } = signActorToken({
    manifest: input.manifest,
    runtimeSecrets: input.runtimeSecrets,
    actor: 'second',
    ownerNamespace: namespace,
    actorId,
    scope: FULL_SERVICE_SCOPE,
  })
  const response = await requestJson(`${input.platformBaseUrl}/v2/executions/${executionId}/claim`, {
    method: 'POST',
    headers: bearer(token),
    bodyJson: { leaseOwner: 'intruder-second-app', leaseTtlMs: 30_000 },
  })
  return { status: response.status, json: response.json }
}

async function verifyProbe(input: IdentityVerifyInput, primaryNamespace: string) {
  const anonymous = await requestJson(`${input.platformBaseUrl}/v1/identity/probe`)
  expectStatus('匿名访问身份探针', anonymous.status, 401, anonymous.json)
  const probeToken = signActorToken({
    manifest: input.manifest,
    runtimeSecrets: input.runtimeSecrets,
    actor: 'primary',
    ownerNamespace: primaryNamespace,
    actorId: PRIMARY_ACTOR,
    scope: 'platform.probe',
  })
  const probe = await requestJson(`${input.platformBaseUrl}/v1/identity/probe`, {
    headers: bearer(probeToken.token),
  })
  expectStatus('主客户端身份探针', probe.status, 200, probe.json)
  const deniedToken = signActorToken({
    manifest: input.manifest,
    runtimeSecrets: input.runtimeSecrets,
    actor: 'primary',
    ownerNamespace: primaryNamespace,
    actorId: PRIMARY_ACTOR,
    scope: 'platform.probe',
  })
  const probeRecord = asRecordOrThrow(probe.json, '主客户端身份探针')
  const subject = asRecordOrThrow(probeRecord.subject, '主客户端身份探针 subject')
  const expectedSubject = {
    issuer: input.manifest.identity.issuer,
    audience: input.manifest.identity.audience,
    clientId: input.manifest.identity.primary.clientId,
    environment: input.manifest.identity.environment,
    tenantId: input.manifest.identity.tenantId,
    ownerNamespace: primaryNamespace,
    actorId: PRIMARY_ACTOR,
    scope: 'platform.probe',
  }
  for (const [key, expected] of Object.entries(expectedSubject)) {
    if (subject[key] !== expected) {
      throw new IntegrationError('IDENTITY_VERIFY_FAILED', `主客户端身份探针 subject.${key} 不符`)
    }
  }
  const denied = await requestJson(`${input.platformBaseUrl}/v1/storage/uploads`, {
    method: 'POST',
    headers: bearer(deniedToken.token),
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

export async function verifyIdentityIsolation(input: IdentityVerifyInput) {
  const primaryNamespace = `ns_${input.runId}_${PRIMARY_NAMESPACE_SUFFIX}`
  const secondNamespace = `ns_${input.runId}_second`
  const idempotencyKey = `iso-${input.runId}`
  const probe = await verifyProbe(input, primaryNamespace)
  const primarySubmit = await submitJob(input, 'primary', primaryNamespace, PRIMARY_ACTOR, idempotencyKey)
  const replaySubmit = await submitJob(input, 'primary', primaryNamespace, PRIMARY_ACTOR, idempotencyKey)
  const secondSubmit = await submitJob(input, 'second', secondNamespace, SECOND_ACTOR, idempotencyKey)
  if (primarySubmit.executionId !== replaySubmit.executionId) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '同幂等键重放未复用同一 executionId')
  }
  if (secondSubmit.executionId === primarySubmit.executionId) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', '第二测试应用与主应用共享了幂等结果')
  }
  const own = await getExecution(input, 'primary', primaryNamespace, PRIMARY_ACTOR, primarySubmit.executionId)
  expectStatus('主应用读取自身执行', own.status, 200, own.json)
  const crossSecondReadsPrimary = await getExecution(
    input,
    'second',
    secondNamespace,
    SECOND_ACTOR,
    primarySubmit.executionId,
  )
  expectStatus('第二应用读取主应用执行', crossSecondReadsPrimary.status, 403, crossSecondReadsPrimary.json)
  const crossPrimaryReadsSecond = await getExecution(
    input,
    'primary',
    primaryNamespace,
    PRIMARY_ACTOR,
    secondSubmit.executionId,
  )
  expectStatus('主应用读取第二应用执行', crossPrimaryReadsSecond.status, 403, crossPrimaryReadsSecond.json)
  const crossClaimResult = await crossClaim(input, secondNamespace, SECOND_ACTOR, primarySubmit.executionId)
  expectStatus('第二应用认领主应用执行', crossClaimResult.status, 403, crossClaimResult.json)
  const ownRecord = asRecordOrThrow(own.json, '主应用读取自身执行')
  return {
    probe,
    primaryExecutionId: primarySubmit.executionId,
    secondExecutionId: secondSubmit.executionId,
    replaySameExecution: true,
    secondAppDistinctExecution: true,
    ownReadStatus: own.status,
    ownExecutionStatus: typeof ownRecord.status === 'string' ? ownRecord.status : null,
    crossReadStatuses: {
      secondReadsPrimary: crossSecondReadsPrimary.status,
      primaryReadsSecond: crossPrimaryReadsSecond.status,
    },
    crossClaimStatus: crossClaimResult.status,
    crossClaimCode: errorCodeOf(crossClaimResult.json) ?? null,
  }
}
