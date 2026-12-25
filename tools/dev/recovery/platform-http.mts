import { createHash } from 'node:crypto'
import { FULL_SERVICE_SCOPE, signActorToken } from '../integration/identity-token.mts'
import { signServiceToken } from '../integration/jwt.mts'
import { IntegrationError, isRecord, type JsonRecord } from '../integration/safety.mts'
import type { RuntimeManifest, RuntimeSecrets } from '../integration/runtime-files.mts'

export type PlatformResponse = {
  readonly status: number
  readonly headers: Headers
  readonly json: unknown
  readonly text: string
  readonly bytes: Buffer
}

export type PlatformCaller = {
  readonly ownerNamespace: string
  readonly actorId: string
}

export type TokenOverride = {
  readonly keyId: string
  readonly clientId: string
  readonly privateKeyPem: string
  readonly actorId?: string
  readonly scope?: string
  readonly ttlSeconds?: number
  readonly now?: Date
}

export type PlatformAuth = {
  readonly manifest: RuntimeManifest
  readonly runtimeSecrets: RuntimeSecrets
}

export const STORAGE_ADMIN_SCOPE = 'storage.admin'
export const MEDIA_WORKER_SCOPE = 'media.worker'
export const MEDIA_EXECUTE_SCOPE = 'media.execute'

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function asRecord(value: unknown, label: string): JsonRecord {
  if (!isRecord(value)) {
    throw new IntegrationError('PLATFORM_RESPONSE_INVALID', `${label}不是对象`)
  }
  return value
}

export function asArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new IntegrationError('PLATFORM_RESPONSE_INVALID', `${label}不是数组`)
  }
  return value
}

export type PlatformRequestOptions = {
  readonly method?: string
  readonly token?: string
  readonly headers?: Record<string, string>
  readonly body?: unknown
  readonly bodyBytes?: Uint8Array
  readonly contentType?: string
  readonly timeoutMs?: number
}

function requestHeaders(options: PlatformRequestOptions): Record<string, string> {
  const headers: Record<string, string> = {
    accept: 'application/json',
    ...options.headers,
  }
  if (options.token !== undefined) headers.authorization = `Bearer ${options.token}`
  return headers
}

function requestBody(options: PlatformRequestOptions, headers: Record<string, string>): BodyInit | undefined {
  if (options.bodyBytes !== undefined) {
    headers['content-type'] = options.contentType ?? 'application/octet-stream'
    return new Uint8Array(options.bodyBytes)
  }
  if (options.body !== undefined) {
    headers['content-type'] = options.contentType ?? 'application/json'
    return JSON.stringify(options.body)
  }
  return undefined
}

async function fetchPlatform(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(15_000) })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new IntegrationError('PLATFORM_UNREACHABLE', `平台请求失败：${message.slice(0, 200)}`)
  }
}

function parsedJson(text: string): unknown {
  if (text.length === 0) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

export async function platformRequest(
  url: string,
  options: PlatformRequestOptions = {},
): Promise<PlatformResponse> {
  const headers = requestHeaders(options)
  const body = requestBody(options, headers)
  const init: RequestInit = {
    method: options.method ?? 'GET',
    headers,
    ...(body === undefined ? {} : { body }),
  }
  const response = await fetchPlatform(url, init)
  const bytes = Buffer.from(await response.arrayBuffer())
  const text = bytes.toString('utf8')
  return { status: response.status, headers: response.headers, json: parsedJson(text), text, bytes }
}

export function errorCodeOf(response: PlatformResponse): string | undefined {
  if (!isRecord(response.json)) return undefined
  const code = response.json.code ?? response.json.error
  return typeof code === 'string' ? code : undefined
}

export function signActor(input: {
  readonly auth: PlatformAuth
  readonly ownerNamespace: string
  readonly actorId: string
  readonly actor?: 'primary' | 'second'
  readonly scope?: string
  readonly override?: TokenOverride
}): string {
  if (input.override !== undefined) {
    return signServiceToken({
      privateKeyPem: input.override.privateKeyPem,
      keyId: input.override.keyId,
      clientId: input.override.clientId,
      issuer: input.auth.manifest.identity.issuer,
      audience: input.auth.manifest.identity.audience,
      environment: input.auth.manifest.identity.environment,
      tenantId: input.auth.manifest.identity.tenantId,
      ownerNamespace: input.ownerNamespace,
      actorId: input.override.actorId ?? input.actorId,
      scope: input.override.scope ?? input.scope ?? FULL_SERVICE_SCOPE,
      ...(input.override.ttlSeconds === undefined ? {} : { ttlSeconds: input.override.ttlSeconds }),
      ...(input.override.now === undefined ? {} : { now: input.override.now }),
    }).token
  }
  return signActorToken({
    manifest: input.auth.manifest,
    runtimeSecrets: input.auth.runtimeSecrets,
    actor: input.actor ?? 'primary',
    ownerNamespace: input.ownerNamespace,
    actorId: input.actorId,
    scope: input.scope ?? FULL_SERVICE_SCOPE,
  }).token
}

export async function platformHealth(baseUrl: string): Promise<boolean> {
  try {
    const response = await platformRequest(`${baseUrl}/health`, { timeoutMs: 2000 })
    return response.status === 200 && isRecord(response.json) && response.json.status === 'ok'
  } catch {
    return false
  }
}

export async function workerHealth(baseUrl: string, workerToken: string): Promise<boolean> {
  try {
    const response = await platformRequest(`${baseUrl}/health`, {
      headers: { 'x-platform-worker-token': workerToken },
      timeoutMs: 2000,
    })
    return response.status === 200 && isRecord(response.json) && response.json.status === 'ok'
  } catch {
    return false
  }
}
