import { randomUUID } from 'node:crypto'
import { accessFail } from './access-policy.js'
import {
  issuePreviewToken,
  previewTtlSeconds,
  verifyPreviewToken,
  type PreviewTokenPayload,
} from './frame-preview-token.js'
import { isRecord, resolvePreviewSecret } from './frame-studio-types.js'
import type { HttpResult } from './http-result.js'
import type { PlatformAssetsClient } from './platform-assets.client.js'
import type { TaskScope, TaskRecord } from './task-records.js'
import type { TaskStore } from './task-store.js'
import { taskRequestOf } from './task-policy.js'

type PreviewDeps = {
  readonly store: TaskStore
  readonly scope: TaskScope
  readonly platform: PlatformAssetsClient
}

type VerifiedTask = {
  readonly task: TaskRecord
  readonly outputObjectVersion: string
  readonly sourceVersionId: string
  readonly output: Record<string, unknown>
}

function isFrameTask(task: TaskRecord): boolean {
  try {
    taskRequestOf(task.requestJson)
    return task.status === 'succeeded'
  } catch {
    return false
  }
}

async function requireVerifiedTask(deps: PreviewDeps, jobId: string): Promise<VerifiedTask> {
  const task = await deps.store.findTask(deps.scope, jobId)
  if (task === null || !isFrameTask(task))
    accessFail('FRAME_JOB_NOT_FOUND', '取帧任务不存在或无权访问', 404, 'job_not_found')
  const output = task.outputJson
  if (!isRecord(output))
    accessFail('FRAME_OUTPUT_NOT_VERIFIED', '取帧输出尚未通过校验登记', 409, 'output_unverified')
  const verification = output.verification
  const registration = output.registration
  if (
    !isRecord(verification) ||
    verification.verified !== true ||
    !isRecord(registration) ||
    registration.registered !== true
  ) {
    accessFail('FRAME_OUTPUT_NOT_VERIFIED', '取帧输出尚未通过校验登记', 409, 'output_unverified')
  }
  const objectVersion = output.objectVersion
  if (typeof objectVersion !== 'string' || objectVersion.length === 0) {
    accessFail('FRAME_OUTPUT_NOT_VERIFIED', '取帧输出尚未通过校验登记', 409, 'output_unverified')
  }
  return { task, outputObjectVersion: objectVersion, sourceVersionId: task.sourceVersionId, output }
}

async function revokedAt(deps: PreviewDeps, taskId: string): Promise<string | undefined> {
  const events = await deps.store.listEvents(deps.scope, taskId, 0)
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]!
    if (event.type !== 'frame.preview_revoked') continue
    const payload = event.payload
    if (isRecord(payload) && typeof payload.revokedAt === 'string') return payload.revokedAt
    return event.createdAt.toISOString()
  }
  return undefined
}

function previewSecret(): string {
  const secret = resolvePreviewSecret(process.env)
  if (secret === undefined) {
    accessFail('PREVIEW_SECRET_MISSING', '预览链接签名配置缺失', 503, 'preview_secret_missing')
  }
  return secret
}

async function issueLink(
  deps: PreviewDeps,
  task: TaskRecord,
  verified: VerifiedTask,
  actorId: string,
  mode: 'issue' | 'refresh',
): Promise<HttpResult> {
  if ((await revokedAt(deps, task.id)) !== undefined) {
    accessFail('PREVIEW_LINK_REVOKED', '预览链接已撤销，请重新确认素材授权', 410, 'preview_revoked')
  }
  const secret = previewSecret()
  const now = new Date()
  const ttlSeconds = previewTtlSeconds(process.env.OPTISENSUS_FRAME_PREVIEW_TTL_SECONDS)
  const { token, payload } = issuePreviewToken(
    {
      jobId: task.id,
      assetVersionId: verified.sourceVersionId,
      outputObjectVersion: verified.outputObjectVersion,
      nonce: randomUUID(),
      ttlSeconds,
      nowMs: now.getTime(),
    },
    secret,
  )
  const expiresAt = new Date(payload.expiresAtMs).toISOString()
  await deps.store.transaction(async (tx) => {
    await tx.insertEvent(
      deps.scope,
      task.id,
      mode === 'issue' ? 'frame.preview_link_issued' : 'frame.preview_link_refreshed',
      {
        jobId: task.id,
        assetVersionId: verified.sourceVersionId,
        outputObjectVersion: verified.outputObjectVersion,
        issuedAt: now.toISOString(),
        expiresAt,
        ttlSeconds,
        reexecuted: false,
      },
      now,
    )
  })
  void actorId
  return {
    status: 200,
    body: {
      status: 'ok',
      link: {
        token,
        jobId: task.id,
        assetVersionId: verified.sourceVersionId,
        outputObjectVersion: verified.outputObjectVersion,
        issuedAt: now.toISOString(),
        expiresAt,
        ttlSeconds: Math.round((payload.expiresAtMs - payload.issuedAtMs) / 1000),
        reexecuted: false,
      },
    },
  }
}

export async function issuePreviewLink(
  deps: PreviewDeps,
  jobId: string,
  actorId: string,
): Promise<HttpResult> {
  const verified = await requireVerifiedTask(deps, jobId)
  return issueLink(deps, verified.task, verified, actorId, 'issue')
}

export async function refreshPreviewLink(
  deps: PreviewDeps,
  jobId: string,
  actorId: string,
): Promise<HttpResult> {
  const verified = await requireVerifiedTask(deps, jobId)
  return issueLink(deps, verified.task, verified, actorId, 'refresh')
}

export async function revokePreviewLink(
  deps: PreviewDeps,
  jobId: string,
  actorId: string,
): Promise<HttpResult> {
  const verified = await requireVerifiedTask(deps, jobId)
  const existing = await revokedAt(deps, verified.task.id)
  if (existing !== undefined) {
    return { status: 200, body: { status: 'ok', revoked: true, revokedAt: existing } }
  }
  const now = new Date()
  const revokedAtIso = now.toISOString()
  await deps.store.transaction(async (tx) => {
    await tx.insertEvent(
      deps.scope,
      verified.task.id,
      'frame.preview_revoked',
      {
        jobId: verified.task.id,
        assetVersionId: verified.task.sourceVersionId,
        outputObjectVersion: verified.outputObjectVersion,
        revokedAt: revokedAtIso,
        actorId,
      },
      now,
    )
  })
  return { status: 200, body: { status: 'ok', revoked: true, revokedAt: revokedAtIso } }
}

function validRangeHeader(value: string | undefined): string | undefined {
  if (value === undefined || value.length > 128) return undefined
  return /^bytes=\d+-\d*$/u.test(value.trim()) ? value.trim() : undefined
}

function safeFilename(jobId: string): string {
  return `frame-${jobId.replace(/[^A-Za-z0-9._-]/gu, '_')}.jpg`
}

async function requireNotRevoked(deps: PreviewDeps, taskId: string): Promise<void> {
  const revoked = await revokedAt(deps, taskId)
  if (revoked !== undefined) {
    accessFail('PREVIEW_LINK_REVOKED', '预览链接已撤销，请重新确认素材授权', 410, 'preview_revoked')
  }
}

function verifiedPayload(token: string, verified: VerifiedTask): PreviewTokenPayload {
  const outcome = verifyPreviewToken(token, previewSecret(), verified.task.id, Date.now())
  if (!outcome.ok) {
    if (outcome.code === 'PREVIEW_LINK_EXPIRED') {
      accessFail('PREVIEW_LINK_EXPIRED', '预览链接已过期，请刷新链接后重试', 410, 'preview_expired')
    }
    accessFail('PREVIEW_LINK_INVALID', '预览链接无效', 403, 'preview_invalid')
  }
  const payload = outcome.payload
  const mismatch =
    payload.assetVersionId !== verified.sourceVersionId ||
    payload.outputObjectVersion !== verified.outputObjectVersion
  if (mismatch) accessFail('PREVIEW_LINK_INVALID', '预览链接无效', 403, 'preview_invalid')
  return payload
}

async function previewGrantUrl(deps: PreviewDeps, task: TaskRecord, objectVersion: string): Promise<string> {
  const caller = { ownerNamespace: task.ownerNamespace, actorId: task.createdByUserId }
  try {
    const grant = await deps.platform.issueReadGrant(caller, objectVersion, 'preview')
    return grant.url
  } catch {
    accessFail('PREVIEW_UPSTREAM_FAILED', '预览对象暂不可用，请稍后重试', 502, 'grant_failed')
  }
}

async function fetchPreview(grantUrl: string, range: string | undefined): Promise<Response> {
  try {
    return await fetch(grantUrl, {
      method: 'GET',
      headers: range === undefined ? {} : { Range: range },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    accessFail('PREVIEW_UPSTREAM_FAILED', '预览对象暂不可用，请稍后重试', 502, 'upstream_failed')
  }
}

function previewHeaders(jobId: string): Record<string, string> {
  return {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Accept-Ranges': 'bytes',
    'Content-Disposition': `inline; filename="${safeFilename(jobId)}"`,
  }
}

async function previewResponse(upstream: Response, jobId: string): Promise<HttpResult> {
  const partial = upstream.status === 416
  const bytes = partial ? Buffer.alloc(0) : Buffer.from(await upstream.arrayBuffer())
  const headers = previewHeaders(jobId)
  const contentRange = upstream.headers.get('content-range')
  if (contentRange !== null) headers['Content-Range'] = contentRange
  headers['Content-Length'] = String(bytes.length)
  return {
    status: upstream.status,
    body: bytes,
    contentType: partial ? 'application/octet-stream' : 'image/jpeg',
    headers,
  }
}

export async function readPreviewObject(
  deps: PreviewDeps,
  jobId: string,
  token: string,
  rangeHeader: string | undefined,
): Promise<HttpResult> {
  const verified = await requireVerifiedTask(deps, jobId)
  await requireNotRevoked(deps, verified.task.id)
  const payload = verifiedPayload(token, verified)
  const grantUrl = await previewGrantUrl(deps, verified.task, payload.outputObjectVersion)
  const upstream = await fetchPreview(grantUrl, validRangeHeader(rangeHeader))
  if (upstream.status !== 200 && upstream.status !== 206 && upstream.status !== 416) {
    accessFail('PREVIEW_UPSTREAM_FAILED', '预览对象暂不可用，请稍后重试', 502, 'upstream_status')
  }
  return previewResponse(upstream, verified.task.id)
}
