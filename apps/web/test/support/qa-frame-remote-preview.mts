import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { QaFrameRemoteServices } from './qa-frame-remote-services.mts'

type Json = Record<string, unknown>

function recordOf(value: unknown): Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : {}
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function previewPath(services: QaFrameRemoteServices, projectId: string, jobId: string): string {
  return `${services.jobApiPath(projectId)}/${encodeURIComponent(jobId)}`
}

async function issueLink(
  services: QaFrameRemoteServices,
  projectId: string,
  jobId: string,
  action: 'preview-links' | 'preview-links/refresh' | 'preview-revoke',
): Promise<{ status: number; body: Json }> {
  const response = await services.api(`${previewPath(services, projectId, jobId)}/${action}`, {
    method: 'POST',
    cookie: services.account.cookie,
  })
  return { status: response.status, body: response.body }
}

async function readPreview(
  services: QaFrameRemoteServices,
  projectId: string,
  jobId: string,
  token: string,
  range?: string,
): Promise<{ status: number; headers: Headers; bytes: Buffer; body: Json }> {
  const headers: Record<string, string> = { Cookie: services.account.cookie, Accept: '*/*' }
  if (range !== undefined) headers.Range = range
  const response = await fetch(
    `${services.apiBase}${previewPath(services, projectId, jobId)}/preview/${encodeURIComponent(token)}`,
    { headers, redirect: 'error' },
  )
  const bytes = Buffer.from(await response.arrayBuffer())
  let body: Json = {}
  try {
    const parsed: unknown = JSON.parse(bytes.toString('utf8'))
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed as Json
  } catch {
    // 图像字节不解析为 JSON。
  }
  return { status: response.status, headers: response.headers, bytes, body }
}

function tokenOf(body: Json): string {
  const token = recordOf(body.link).token
  assert.equal(typeof token, 'string', '预览响应应返回链接令牌')
  return token as string
}

function linkMeta(body: Json): Json {
  const link = recordOf(body.link)
  return {
    jobId: link.jobId,
    assetVersionId: link.assetVersionId,
    outputObjectVersion: link.outputObjectVersion,
    issuedAt: link.issuedAt,
    expiresAt: link.expiresAt,
    ttlSeconds: link.ttlSeconds,
    reexecuted: link.reexecuted,
  }
}

async function jobDispatchCount(
  services: QaFrameRemoteServices,
  projectId: string,
  jobId: string,
): Promise<{ executionId: unknown; submitted: number; dispatched: number; verified: number }> {
  const base = previewPath(services, projectId, jobId)
  const jobResponse = await services.api(base, { cookie: services.account.cookie })
  const eventsResponse = await services.api(`${base}/events`, { cookie: services.account.cookie })
  const events = Array.isArray(recordOf(eventsResponse.body).events)
    ? (recordOf(eventsResponse.body).events as Json[])
    : []
  void eventsResponse
  return {
    executionId: recordOf(recordOf(jobResponse.body).job).executionId,
    submitted: events.filter((event) => event.type === 'task.submitted').length,
    dispatched: events.filter((event) => event.type === 'task.dispatch_started').length,
    verified: events.filter((event) => event.type === 'frame.output_verified').length,
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function issueAndReadPreview(
  services: QaFrameRemoteServices,
  projectId: string,
  jobId: string,
  outputSha256: string,
): Promise<{
  issued: { status: number; body: Json }
  link: Json
  tokenA: string
  full: { status: number; bytes: Buffer }
  range: { status: number; bytes: Buffer }
}> {
  const issued = await issueLink(services, projectId, jobId, 'preview-links')
  assert.equal(issued.status, 200, JSON.stringify(issued.body))
  const link = recordOf(issued.body.link)
  assert.equal(link.reexecuted, false)
  assert.ok(Number(link.ttlSeconds) <= 60 && Number(link.ttlSeconds) >= 1)
  const tokenA = tokenOf(issued.body)
  const full = await readPreview(services, projectId, jobId, tokenA)
  assert.equal(full.status, 200)
  assert.equal(sha256(full.bytes), outputSha256)
  assert.equal(full.headers.get('cache-control'), 'no-store')
  const range = await readPreview(services, projectId, jobId, tokenA, 'bytes=0-99')
  assert.equal(range.status, 206)
  assert.equal(range.bytes.length, 100)
  assert.equal(sha256(range.bytes), sha256(full.bytes.subarray(0, 100)))
  return { issued, link, tokenA, full, range }
}

export async function runPreviewExpiryAndReuse(
  services: QaFrameRemoteServices,
  projectId: string,
  jobId: string,
  outputSha256: string,
): Promise<Json> {
  const before = await jobDispatchCount(services, projectId, jobId)
  const { issued, link, tokenA, full, range } = await issueAndReadPreview(
    services,
    projectId,
    jobId,
    outputSha256,
  )
  const waitMs = Date.parse(String(link.expiresAt)) - Date.now() + 150
  if (waitMs > 0) await wait(waitMs)
  const expiredFull = await readPreview(services, projectId, jobId, tokenA)
  assert.equal(expiredFull.status, 410)
  assert.equal(expiredFull.body.code, 'PREVIEW_LINK_EXPIRED')
  const expiredRange = await readPreview(services, projectId, jobId, tokenA, 'bytes=0-99')
  assert.equal(expiredRange.status, 410)
  assert.equal(expiredRange.body.code, 'PREVIEW_LINK_EXPIRED')

  const refreshed = await issueLink(services, projectId, jobId, 'preview-links/refresh')
  assert.equal(refreshed.status, 200, JSON.stringify(refreshed.body))
  const tokenB = tokenOf(refreshed.body)
  assert.notEqual(tokenB, tokenA)
  const refreshedFull = await readPreview(services, projectId, jobId, tokenB)
  assert.equal(refreshedFull.status, 200)
  assert.equal(sha256(refreshedFull.bytes), outputSha256)
  const refreshedRange = await readPreview(services, projectId, jobId, tokenB, 'bytes=0-99')
  assert.equal(refreshedRange.status, 206)
  const after = await jobDispatchCount(services, projectId, jobId)
  assert.deepEqual(after, before, '刷新预览不应重新执行取帧')
  assert.equal(recordOf(refreshed.body.link).reexecuted, false)
  return {
    issued: linkMeta(issued.body),
    readBeforeExpiry: {
      status: full.status,
      rangeStatus: range.status,
      bytes: full.bytes.length,
      sha256: outputSha256,
    },
    expiredAt: new Date().toISOString(),
    readAfterExpiry: {
      fullStatus: expiredFull.status,
      fullCode: expiredFull.body.code,
      rangeStatus: expiredRange.status,
      rangeCode: expiredRange.body.code,
    },
    refreshed: linkMeta(refreshed.body),
    cacheReuse: {
      fullStatus: refreshedFull.status,
      rangeStatus: refreshedRange.status,
      bytes: refreshedFull.bytes.length,
      sha256: outputSha256,
      reexecuted: false,
    },
    noReexecution: { before, after },
  }
}

export async function runPreviewRevoke(
  services: QaFrameRemoteServices,
  projectId: string,
  jobId: string,
): Promise<Json> {
  const issued = await issueLink(services, projectId, jobId, 'preview-links')
  assert.equal(issued.status, 200, JSON.stringify(issued.body))
  const token = tokenOf(issued.body)
  const live = await readPreview(services, projectId, jobId, token)
  assert.equal(live.status, 200)
  const revoked = await issueLink(services, projectId, jobId, 'preview-revoke')
  assert.equal(revoked.status, 200)
  assert.equal(revoked.body.revoked, true)
  assert.equal(typeof revoked.body.revokedAt, 'string')
  const afterRevoke = await readPreview(services, projectId, jobId, token)
  assert.equal(afterRevoke.status, 410)
  assert.equal(afterRevoke.body.code, 'PREVIEW_LINK_REVOKED')
  const afterRevokeRange = await readPreview(services, projectId, jobId, token, 'bytes=0-99')
  assert.equal(afterRevokeRange.status, 410)
  assert.equal(afterRevokeRange.body.code, 'PREVIEW_LINK_REVOKED')
  const refreshAfter = await issueLink(services, projectId, jobId, 'preview-links/refresh')
  assert.equal(refreshAfter.status, 410)
  assert.equal(refreshAfter.body.code, 'PREVIEW_LINK_REVOKED')
  const issueAfter = await issueLink(services, projectId, jobId, 'preview-links')
  assert.equal(issueAfter.status, 410)
  assert.equal(issueAfter.body.code, 'PREVIEW_LINK_REVOKED')
  return {
    revoked: true,
    revokedAt: revoked.body.revokedAt,
    liveBeforeRevoke: live.status,
    afterRevoke: {
      fullStatus: afterRevoke.status,
      fullCode: afterRevoke.body.code,
      rangeStatus: afterRevokeRange.status,
      rangeCode: afterRevokeRange.body.code,
    },
    refreshAfterRevoke: { status: refreshAfter.status, code: refreshAfter.body.code },
    issueAfterRevoke: { status: issueAfter.status, code: issueAfter.body.code },
  }
}
