import { accessFail } from './access-policy.js'
import { MP002_PATHS } from './mp-002-contract.js'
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
