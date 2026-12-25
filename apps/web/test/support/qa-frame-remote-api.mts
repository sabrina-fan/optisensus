import { createHash } from 'node:crypto'
import type { QaFrameRemotePlatform } from './qa-frame-remote-platform.mts'

export type Json = Record<string, unknown>
export type Remote = QaFrameRemotePlatform

export function sha256(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function stringOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

export function recordOf(value: unknown): Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : {}
}

export function wait(ms: number): Promise<void> {
  return new Promise((resolveWait) => setTimeout(resolveWait, ms))
}

export function contextOf(remote: Remote, traceId: string): Json {
  return {
    clientId: remote.identity.clientId,
    environment: remote.identity.environment,
    tenantId: remote.identity.tenantId,
    namespace: remote.caller.ownerNamespace,
    actorId: remote.caller.actorId,
    traceId,
  }
}

export async function issueReadGrant(
  remote: Remote,
  versionId: string,
  purpose = 'transfer',
): Promise<{ status: number; grant: Json; text: string }> {
  const response = await remote.request(
    'POST',
    `/v1/storage/assets/${encodeURIComponent(versionId)}/read-grants`,
    {
      body: { purpose },
    },
  )
  return { status: response.status, grant: recordOf(response.body.grant), text: response.text }
}

export async function issueWriteGrant(
  remote: Remote,
  input: { contentType: string; maxBytes: number; retentionClass: string },
): Promise<{ status: number; writeId: string; grant: Json; text: string }> {
  const response = await remote.request('POST', '/v1/storage/write-grants', { body: input })
  return {
    status: response.status,
    writeId: stringOf(response.body.writeId),
    grant: recordOf(response.body.grant),
    text: response.text,
  }
}

export async function uploadBytes(
  remote: Remote,
  name: string,
  bytes: Buffer,
  contentType: string,
): Promise<Json> {
  const digest = sha256(bytes)
  const write = await issueWriteGrant(remote, {
    contentType,
    maxBytes: bytes.length,
    retentionClass: 'original',
  })
  if (write.status !== 201) throw new Error(`${name} 写授权失败 ${write.status} ${write.text}`)
  const put = await fetch(String(write.grant.url), {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: bytes as unknown as BodyInit,
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  })
  const putBody = recordOf(await put.json().catch(() => ({})))
  if (put.status !== 200 && put.status !== 201) throw new Error(`${name} 上传失败: ${put.status}`)
  const complete = await remote.request(
    'POST',
    `/v1/storage/write-grants/${encodeURIComponent(write.writeId)}/complete`,
    { body: { sha256: digest, fileName: name } },
  )
  if (complete.status !== 201 && complete.status !== 200) {
    throw new Error(`${name} 完成上传失败: ${complete.status} ${complete.text}`)
  }
  const version = recordOf(complete.body.version)
  return {
    writeId: write.writeId,
    digest,
    byteSize: bytes.length,
    putStatus: put.status,
    putBody,
    completeStatus: complete.status,
    completeBody: complete.body,
    versionId: version.versionId ?? null,
    versionSha256: version.sha256 ?? null,
    versionByteSize: version.byteSize ?? null,
  }
}

export async function waitExecution(
  remote: Remote,
  executionId: string,
  options: { timeoutMs?: number; intervalMs?: number; throwOnTimeout?: boolean } = {},
): Promise<Json> {
  const timeoutMs = options.timeoutMs ?? 30_000
  const intervalMs = options.intervalMs ?? 150
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const response = await remote.getExecution(executionId)
    const body = recordOf(response.body)
    if (typeof body.status === 'string' && ['succeeded', 'failed', 'cancelled'].includes(body.status)) {
      return body
    }
    await wait(intervalMs)
  }
  if (options.throwOnTimeout === false) return {}
  throw new Error(`执行超时: ${executionId}`)
}

export async function readVersionBytes(
  grantUrl: string,
  range?: string,
): Promise<{ status: number; bytes: Buffer; headers: Headers }> {
  const response = await fetch(grantUrl, {
    headers: range === undefined ? {} : { Range: range },
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  })
  return {
    status: response.status,
    bytes: Buffer.from(await response.arrayBuffer()),
    headers: response.headers,
  }
}
