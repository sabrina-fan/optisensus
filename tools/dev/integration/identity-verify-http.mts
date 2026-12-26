import { signWorkerToken, type WorkerKeys } from './worker-identity.mts'
import { randomUUID } from 'node:crypto'
import { FULL_SERVICE_SCOPE, signActorToken, type ActorTokenInput } from './identity-token.mts'
import { bearer, errorCodeOf, requestJson, type JsonResponse } from './platform-http.mts'
import type { RuntimeManifest, RuntimeSecrets } from './runtime-files.mts'
import { IntegrationError, isRecord } from './safety.mts'

const FAR_EXPIRY_MS = 10 * 60_000
const PNG_CONTENT_TYPE = 'image/png'
const SOURCE_SHA = 'a'.repeat(64)

export type ActorName = 'primary' | 'second'

export type IdentityTarget = {
  workerPrivateKeys: Pick<WorkerKeys, ActorName>
  manifest: RuntimeManifest
  runtimeSecrets: RuntimeSecrets
  platformBaseUrl: string
  runId: string
}

export type TokenOverrides = {
  actorId?: string
  omitActorId?: boolean
  scope?: string
  clientId?: string
  tenantId?: string
  environment?: string
  issuer?: string
  audience?: string
  signingKeyPem?: string
  keyId?: string
  ttlSeconds?: number
  now?: Date
}

export type RequestOptions = {
  token?: string
  headers?: Record<string, string>
  actorId?: string
}

export type SubmitOptions = {
  actor: ActorName
  namespace: string
  actorId?: string
  idempotencyKey: string
  assetSuffix?: string
  assetVersionId?: string
  objectVersion?: string
  token?: string
  scope?: string
}

export const PRIMARY_ACTOR = 'synthetic-primary-actor'
const SECOND_ACTOR = 'synthetic-second-actor'

function actorIdOf(actor: ActorName): string {
  return actor === 'primary' ? PRIMARY_ACTOR : SECOND_ACTOR
}

const TOKEN_OVERRIDE_KEYS = [
  'scope',
  'clientId',
  'tenantId',
  'environment',
  'issuer',
  'audience',
  'signingKeyPem',
  'keyId',
  'ttlSeconds',
  'now',
] as const

function withTokenOverrides(base: ActorTokenInput, overrides: TokenOverrides): ActorTokenInput {
  const result: ActorTokenInput = { ...base }
  for (const key of TOKEN_OVERRIDE_KEYS) {
    const value = overrides[key]
    if (value !== undefined) Reflect.set(result, key, value)
  }
  return result
}

export function tokenFor(
  input: IdentityTarget,
  actor: ActorName,
  namespace: string,
  overrides: TokenOverrides = {},
): string {
  const actorId = overrides.omitActorId ? undefined : (overrides.actorId ?? actorIdOf(actor))
  const base: ActorTokenInput = {
    manifest: input.manifest,
    runtimeSecrets: input.runtimeSecrets,
    actor,
    ownerNamespace: namespace,
    ...(actorId === undefined ? {} : { actorId }),
  }
  return signActorToken(withTokenOverrides(base, overrides)).token
}

export function traceHeaders(namespace: string, actorId: string, tenantId: string): Record<string, string> {
  return {
    'x-tenant-id': tenantId,
    'x-namespace': namespace,
    'x-actor-id': actorId,
    'x-trace-id': randomUUID(),
  }
}

export function expectStatus(label: string, status: number, expected: number, json: unknown): void {
  if (status !== expected) {
    const code = errorCodeOf(json) ?? 'UNKNOWN'
    throw new IntegrationError(
      'IDENTITY_VERIFY_FAILED',
      `${label} 预期状态 ${expected}，实际 ${status}（${code}）`,
    )
  }
}

export function asRecordOrThrow(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', `${label} 响应不是对象`)
  }
  return value
}

function assertNoLeak(label: string, text: string, secrets: readonly string[]): void {
  for (const secret of secrets) {
    if (secret.length > 0 && text.includes(secret)) {
      throw new IntegrationError('IDENTITY_VERIFY_FAILED', `${label} 响应泄露内部标识 ${secret}`)
    }
  }
}

export function expectProblem(
  label: string,
  response: JsonResponse,
  status: number,
  code: string,
  secrets: readonly string[] = [],
): void {
  expectStatus(label, response.status, status, response.json)
  const actual = errorCodeOf(response.json) ?? 'UNKNOWN'
  if (actual !== code) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', `${label} 预期错误码 ${code}，实际 ${actual}`)
  }
  assertNoLeak(label, response.text, secrets)
}

export function jobStatusOf(response: JsonResponse, label: string): string {
  const record = asRecordOrThrow(response.json, label)
  if (typeof record.status !== 'string') {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', `${label} 缺少 status`)
  }
  return record.status
}

function frameSubmitBody(input: {
  context: {
    clientId: string
    environment: string
    tenantId: string
    namespace: string
    actorId: string
    traceId: string
  }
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

function actorContext(
  input: IdentityTarget,
  actor: ActorName,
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

export async function submitFrame(input: IdentityTarget, options: SubmitOptions): Promise<JsonResponse> {
  const actorId = options.actorId ?? actorIdOf(options.actor)
  const body = frameSubmitBody({
    context: actorContext(input, options.actor, options.namespace, actorId, randomUUID()),
    idempotencyKey: options.idempotencyKey,
    assetVersionId: options.assetVersionId ?? `av_iso_${input.runId}_${options.assetSuffix ?? options.actor}`,
    objectVersion: options.objectVersion ?? `obj_iso_${input.runId}_${options.assetSuffix ?? options.actor}`,
  })
  const token =
    options.token ??
    tokenFor(
      input,
      options.actor,
      options.namespace,
      options.scope === undefined ? {} : { scope: options.scope },
    )
  return requestJson(`${input.platformBaseUrl}/v2/media/frame-jobs`, {
    method: 'POST',
    headers: bearer(token),
    bodyJson: body,
  })
}

function identityHeaders(
  input: IdentityTarget,
  actor: ActorName,
  namespace: string,
  options: RequestOptions,
): Record<string, string> {
  return (
    options.headers ??
    traceHeaders(namespace, options.actorId ?? actorIdOf(actor), input.manifest.identity.tenantId)
  )
}

export async function getExecution(
  input: IdentityTarget,
  actor: ActorName,
  namespace: string,
  executionId: string,
  options: RequestOptions = {},
): Promise<JsonResponse> {
  const token = options.token ?? tokenFor(input, actor, namespace)
  return requestJson(`${input.platformBaseUrl}/v2/executions/${executionId}`, {
    headers: { ...bearer(token), ...identityHeaders(input, actor, namespace, options) },
  })
}

export async function cancelExecution(
  input: IdentityTarget,
  actor: ActorName,
  namespace: string,
  executionId: string,
  options: RequestOptions = {},
): Promise<JsonResponse> {
  const token = options.token ?? tokenFor(input, actor, namespace)
  return requestJson(`${input.platformBaseUrl}/v2/executions/${executionId}/cancel`, {
    method: 'POST',
    headers: { ...bearer(token), ...identityHeaders(input, actor, namespace, options) },
    bodyJson: {},
  })
}

export async function claimExecution(
  input: IdentityTarget,
  actor: ActorName,
  namespace: string,
  executionId: string,
  options: { leaseOwner?: string; token?: string } = {},
): Promise<JsonResponse> {
  const token =
    options.token ??
    signWorkerToken(input, actor, input.workerPrivateKeys[actor], actorIdOf(actor), namespace)
  return requestJson(`${input.platformBaseUrl}/v2/executions/${executionId}/claim`, {
    method: 'POST',
    headers: bearer(token),
    bodyJson: { leaseOwner: options.leaseOwner ?? `qa-lease-${actor}`, leaseTtlMs: 30_000 },
  })
}

export async function executionEvents(
  input: IdentityTarget,
  actor: ActorName,
  namespace: string,
  executionId: string,
  options: RequestOptions = {},
): Promise<JsonResponse> {
  const token = options.token ?? tokenFor(input, actor, namespace)
  return requestJson(`${input.platformBaseUrl}/v2/executions/${executionId}/events`, {
    headers: { ...bearer(token), ...identityHeaders(input, actor, namespace, options) },
  })
}

export async function usageRecord(
  input: IdentityTarget,
  actor: ActorName,
  namespace: string,
  usageId: string,
  options: RequestOptions = {},
): Promise<JsonResponse> {
  const token = options.token ?? tokenFor(input, actor, namespace)
  return requestJson(`${input.platformBaseUrl}/v2/usage/${usageId}`, {
    headers: { ...bearer(token), ...identityHeaders(input, actor, namespace, options) },
  })
}

export async function usageDetail(
  input: IdentityTarget,
  actor: ActorName,
  namespace: string,
  usageId: string,
): Promise<JsonResponse> {
  return requestJson(`${input.platformBaseUrl}/v2/usage/${usageId}/detail`, {
    headers: {
      ...bearer(tokenFor(input, actor, namespace)),
      ...traceHeaders(namespace, actorIdOf(actor), input.manifest.identity.tenantId),
    },
  })
}

export function eventAttemptStarts(response: JsonResponse, label: string): number {
  expectStatus(label, response.status, 200, response.json)
  const record = asRecordOrThrow(response.json, label)
  if (!Array.isArray(record.events)) {
    throw new IntegrationError('IDENTITY_VERIFY_FAILED', `${label} 缺少 events`)
  }
  return record.events.filter((event) => isRecord(event) && event.type === 'attempt_started').length
}

export { FULL_SERVICE_SCOPE }
