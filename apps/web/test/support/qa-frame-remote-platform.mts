import { createPrivateKey, randomUUID } from 'node:crypto'
import { createServiceToken } from '../../../api/src/service-token.ts'
import type { ServiceJwtConfig } from '../../../api/src/identity-config.ts'
import type { QaFrameRemoteIdentity } from './qa-frame-remote-identity.mts'

export type QaFrameRemoteCaller = {
  readonly ownerNamespace: string
  readonly actorId: string
  readonly tenantId?: string
}

type RemoteResponse = {
  readonly status: number
  readonly body: Record<string, unknown>
  readonly text: string
}

type RequestOptions = {
  readonly body?: unknown
  readonly caller?: QaFrameRemoteCaller
  readonly scope?: string
  readonly headers?: Record<string, string>
}

export type QaFrameRemotePlatform = {
  readonly baseUrl: string
  readonly identity: QaFrameRemoteIdentity
  readonly caller: QaFrameRemoteCaller
  request(method: string, path: string, options?: RequestOptions): Promise<RemoteResponse>
  getExecution(executionId: string): Promise<RemoteResponse>
  listEvents(executionId: string, after?: number): Promise<RemoteResponse>
  usageDetail(usageId: string): Promise<RemoteResponse>
  getVersion(versionId: string): Promise<RemoteResponse>
  tokenFor(caller?: QaFrameRemoteCaller, scope?: string): string
}

const INSPECT_SCOPES = 'media.execute media.worker storage.read storage.write platform.probe'

function serviceConfigOf(identity: QaFrameRemoteIdentity): ServiceJwtConfig {
  return {
    privateKey: createPrivateKey(identity.privateKeyPem),
    keyId: identity.keyId,
    issuer: identity.issuer,
    audience: identity.audience,
    clientId: identity.clientId,
    environment: identity.environment,
    tenantId: identity.tenantId,
    ownerNamespace: 'qa-frame-remote-owner',
    scope: INSPECT_SCOPES,
    ttlSeconds: 30,
  }
}

function parseBody(text: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text)
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    // 非 JSON 响应按空对象处理。
  }
  return {}
}

function tokenScopes(identity: QaFrameRemoteIdentity, requested: string | undefined): string {
  const base = identity.scope.split(/\s+/u).filter((scope) => scope.length > 0)
  const extra = (requested ?? INSPECT_SCOPES).split(/\s+/u).filter((scope) => scope.length > 0)
  return [...new Set([...base, ...extra])].join(' ')
}

export function createQaFrameRemotePlatform(input: {
  readonly baseUrl: string
  readonly identity: QaFrameRemoteIdentity
  readonly ownerNamespace: string
  readonly actorId: string
}): QaFrameRemotePlatform {
  const config = serviceConfigOf(input.identity)
  const caller: QaFrameRemoteCaller = {
    ownerNamespace: input.ownerNamespace,
    actorId: input.actorId,
    tenantId: input.identity.tenantId,
  }
  const tokenFor = (target: QaFrameRemoteCaller = caller, scope?: string): string =>
    createServiceToken(config, {
      ownerNamespace: target.ownerNamespace,
      actorId: target.actorId,
      scope: tokenScopes(input.identity, scope),
    }).token

  const request = async (
    method: string,
    path: string,
    options: RequestOptions = {},
  ): Promise<RemoteResponse> => {
    const target = options.caller ?? caller
    const headers: Record<string, string> = {
      Accept: 'application/json',
      Authorization: `Bearer ${tokenFor(target, options.scope)}`,
      'X-Tenant-Id': target.tenantId ?? input.identity.tenantId,
      'X-Namespace': target.ownerNamespace,
      'X-Actor-Id': target.actorId,
      'X-Trace-Id': randomUUID(),
      ...options.headers,
    }
    if (options.body !== undefined) headers['Content-Type'] = 'application/json'
    const response = await fetch(`${input.baseUrl}${path}`, {
      method,
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    })
    const text = await response.text()
    return { status: response.status, body: parseBody(text), text }
  }

  return {
    baseUrl: input.baseUrl,
    identity: input.identity,
    caller,
    request,
    tokenFor,
    getExecution: (executionId) => request('GET', `/v2/executions/${encodeURIComponent(executionId)}`),
    listEvents: (executionId, after = 0) =>
      request('GET', `/v2/executions/${encodeURIComponent(executionId)}/events?after=${after}`),
    usageDetail: (usageId) => request('GET', `/v2/usage/${encodeURIComponent(usageId)}/detail`),
    getVersion: (versionId) => request('GET', `/v1/storage/assets/${encodeURIComponent(versionId)}`),
  }
}
