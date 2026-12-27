import { accessFail } from './access-policy.ts'
import { MP002_PATHS } from './mp-002-contract.ts'
import type { PlatformCaller, PlatformVersion } from './platform-assets.client.js'

type RecordValue = Record<string, unknown>

export type PlatformWriteGrant = {
  writeId: string
  grantId: string
  url: string
  method: string
  expiresAt: string
  maxBytes: number
  contentType: string
}

export type WriteGrantRequester = {
  request(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    caller: PlatformCaller,
    body?: unknown,
  ): Promise<RecordValue>
}

function record(value: unknown): RecordValue | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function defined<T extends Record<string, unknown>>(
  value: T,
): value is { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.values(value).every((item) => item !== undefined)
}

function parseWriteGrant(value: unknown): PlatformWriteGrant | undefined {
  const entry = record(value)
  if (!entry) return undefined
  const writeId = text(entry.writeId)
  const grantEntry = record(entry.grant)
  if (!writeId || !grantEntry) return undefined
  const fields = {
    grantId: text(grantEntry.grantId),
    url: text(grantEntry.url),
    method: text(grantEntry.method),
    expiresAt: text(grantEntry.expiresAt),
    maxBytes: num(grantEntry.maxBytes),
    contentType: text(grantEntry.contentType),
    writeId: text(grantEntry.writeId),
  }
  if (!defined(fields) || fields.writeId !== writeId || fields.method !== 'PUT') return undefined
  return { ...fields }
}

export async function issuePlatformWriteGrant(
  platform: WriteGrantRequester,
  caller: PlatformCaller,
  input: {
    contentType: string
    maxBytes: number
    retentionClass?: 'temp' | 'original' | 'result'
  },
): Promise<PlatformWriteGrant> {
  const payload = await platform.request('POST', MP002_PATHS.writeGrants, caller, {
    contentType: input.contentType,
    maxBytes: input.maxBytes,
    retentionClass: input.retentionClass ?? 'temp',
  })
  const grant = parseWriteGrant(payload)
  if (!grant) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
  }
  return grant
}

export async function completePlatformWrite(
  platform: WriteGrantRequester,
  caller: PlatformCaller,
  writeId: string,
  input: { sha256: string; fileName?: string },
): Promise<{ version: PlatformVersion; deduplicated: boolean }> {
  const payload = await platform.request('POST', MP002_PATHS.writeComplete(writeId), caller, input)
  const version = parseVersion(payload.version)
  if (!version || typeof payload.deduplicated !== 'boolean') {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_response_invalid')
  }
  return { version, deduplicated: payload.deduplicated }
}

function parseVersion(value: unknown): PlatformVersion | undefined {
  const entry = record(value)
  if (!entry) return undefined
  const fields = {
    versionId: text(entry.versionId),
    status: text(entry.status),
    sha256: text(entry.sha256),
    byteSize: num(entry.byteSize),
    contentType: text(entry.contentType),
    fileName: text(entry.fileName),
    retentionClass: text(entry.retentionClass),
    createdAt: text(entry.createdAt),
    graceUntil: text(entry.graceUntil),
    retentionUntil: text(entry.retentionUntil),
  }
  return defined(fields) ? fields : undefined
}

export type WriteGrantIdentity = Pick<PlatformWriteGrant, 'writeId' | 'grantId' | 'maxBytes' | 'contentType'>

function writeUrlMatches(grant: PlatformWriteGrant) {
  if (!URL.canParse(grant.url)) return false
  const url = new URL(grant.url)
  const loopback = url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !loopback) return false
  if (url.username || url.password || url.hash) return false
  return url.pathname === MP002_PATHS.cosGrant(grant.grantId)
}

export function verifyWriteTarget(
  grant: PlatformWriteGrant,
  expected: Pick<WriteGrantIdentity, 'contentType' | 'maxBytes'>,
) {
  if (
    !writeUrlMatches(grant) ||
    !(Date.parse(grant.expiresAt) > Date.now()) ||
    grant.maxBytes !== expected.maxBytes ||
    grant.contentType !== expected.contentType
  ) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台写入授权不匹配', 502, 'write_target_mismatch')
  }
}

export async function renewPlatformWriteGrant(
  platform: WriteGrantRequester,
  caller: PlatformCaller,
  previous: WriteGrantIdentity,
): Promise<PlatformWriteGrant> {
  const payload = await platform.request('POST', MP002_PATHS.renewGrant(previous.grantId), caller, {})
  const grant = parseWriteGrant({ writeId: previous.writeId, grant: payload.grant })
  if (!grant || grant.grantId === previous.grantId) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台续签授权不匹配', 502, 'write_renewal_mismatch')
  }
  verifyWriteTarget(grant, previous)
  return grant
}
