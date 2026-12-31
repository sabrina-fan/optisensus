import { randomUUID } from 'node:crypto'
import { AccessError, accessFail, isIdentifier } from '../access-policy.ts'
import type { PlatformUpload, PlatformVersion } from '../platform-assets.client.ts'
import { probeBenchmarkDuration } from './benchmark-duration.ts'
import { JmError } from './errors.ts'
import { drainOutbox } from './outbox.ts'
import {
  callerOf,
  releaseQuietly,
  requireTask,
  type JmOperationDeps,
  type JmProjectContext,
} from './ops-shared.ts'
import { normalizedContentType } from './policy.ts'
import { isTaskLocked } from './segments.ts'
import { isActiveTranscription, type BenchmarkUploadInput } from './transcription-policy.ts'
import {
  benchmarkUploadView,
  benchmarkView,
  type JmBenchmarkUploadView,
  type JmBenchmarkView,
} from './transcription-views.ts'
import { taskBenchmarkHolderId, type JmTaskBenchmarkRecord } from './types.ts'
import { readGrantView, type JmReadGrantView } from './views.ts'

const BENCHMARK_LOCKED_MESSAGE = '已有生成结果，请先点击“在当前任务重新制作”，再更换对标视频'

type TicketExpectation = {
  fileName: string
  contentType: string
  byteSize: number
}

function assertUploadTicket(upload: PlatformUpload, expected: TicketExpectation): void {
  const grant = upload.uploadGrant
  const valid =
    grant !== undefined &&
    grant.method === 'PUT' &&
    grant.url.length > 0 &&
    upload.fileName === expected.fileName &&
    normalizedContentType(upload.contentType) === normalizedContentType(expected.contentType) &&
    upload.byteSize === expected.byteSize
  if (!valid) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_upload_mismatch')
  }
}

async function requireUploadRecord(
  deps: JmOperationDeps,
  uploadId: string,
  taskId: string,
  context: JmProjectContext,
): Promise<JmTaskBenchmarkRecord> {
  const upload = isIdentifier(uploadId)
    ? await deps.store.benchmarkUploadById(uploadId, taskId, context.scope)
    : null
  if (!upload) throw new JmError('JM_UPLOAD_NOT_FOUND', '对标视频上传会话不存在或无权访问')
  return upload
}

async function assertCanStartBenchmark(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<void> {
  const task = await requireTask(deps.store, taskId, context.scope)
  if (isTaskLocked(task)) throw new JmError('JM_TASK_LOCKED', BENCHMARK_LOCKED_MESSAGE)
  const transcription = await deps.store.transcriptionForTask(taskId, context.scope)
  if (transcription && isActiveTranscription(transcription.status)) {
    throw new JmError('JM_TRANSCRIPTION_ACTIVE', '已有转写任务进行中，请等待完成')
  }
}

export async function createBenchmarkUpload(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: BenchmarkUploadInput,
): Promise<JmBenchmarkUploadView> {
  await assertCanStartBenchmark(deps, context, taskId)
  const upload = await deps.platform.createUpload(
    callerOf(context),
    {
      fileName: input.fileName,
      contentType: input.contentType,
      byteSize: input.byteSize,
      retentionClass: 'original',
    },
    'browser',
  )
  assertUploadTicket(upload, input)
  await deps.store.createBenchmarkUpload({
    id: upload.uploadId,
    taskId,
    scope: context.scope,
    fileName: input.fileName,
    contentType: input.contentType,
    byteSize: input.byteSize,
    createdByUserId: context.userId,
    now: deps.now(),
  })
  return benchmarkUploadView(upload)
}

export async function renewBenchmarkUpload(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  uploadId: string,
): Promise<JmBenchmarkUploadView> {
  await requireTask(deps.store, taskId, context.scope)
  const upload = await requireUploadRecord(deps, uploadId, taskId, context)
  if (upload.status !== 'pending') {
    throw new JmError('JM_UPLOAD_NOT_PENDING', '对标视频上传会话已结束，请重新选择或上传')
  }
  const renewed = await deps.platform.renewUploadGrant(callerOf(context), upload.id, 'browser')
  assertUploadTicket(renewed, upload)
  return benchmarkUploadView(renewed)
}

async function completePlatformBenchmark(
  deps: JmOperationDeps,
  context: JmProjectContext,
  upload: JmTaskBenchmarkRecord,
  sha256: string,
): Promise<PlatformVersion> {
  let completed: { version: PlatformVersion; deduplicated: boolean }
  try {
    completed = await deps.platform.completeUpload(callerOf(context), upload.id, {
      sha256,
      byteSize: upload.byteSize,
    })
  } catch (error) {
    if (error instanceof AccessError && error.code === 'ASSET_DIGEST_MISMATCH') {
      throw new JmError('JM_UPLOAD_DIGEST_MISMATCH', '对象摘要不匹配')
    }
    throw error
  }
  const version = completed.version
  const matches =
    version.status === 'ready' &&
    version.sha256 === sha256 &&
    version.byteSize === upload.byteSize &&
    version.fileName === upload.fileName &&
    normalizedContentType(version.contentType) === normalizedContentType(upload.contentType)
  if (!matches) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_version_mismatch')
  }
  return version
}

type CompleteOutcome = { created: boolean; benchmark: JmBenchmarkView }

async function registeredOutcome(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  upload: JmTaskBenchmarkRecord,
  sha256: string,
): Promise<CompleteOutcome> {
  const latest = (await deps.store.benchmarkUploadById(upload.id, taskId, context.scope)) ?? upload
  if (latest.status !== 'registered' || latest.sha256 !== sha256) {
    throw new JmError('JM_UPLOAD_DIGEST_MISMATCH', '对象摘要不匹配')
  }
  return { created: false, benchmark: benchmarkView(latest) }
}

async function persistBenchmark(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  upload: JmTaskBenchmarkRecord,
  version: { versionId: string; sha256: string },
): Promise<CompleteOutcome> {
  const holderId = taskBenchmarkHolderId(taskId)
  const { versionId, sha256 } = version
  await deps.platform.acquireHold(callerOf(context), versionId, holderId)
  try {
    const durationSeconds = await probeBenchmarkDuration(deps, context, versionId, {
      byteSize: upload.byteSize,
      sha256,
    })
    const saved = await deps.store.completeBenchmark({
      durationSeconds,
      uploadId: upload.id,
      taskId,
      scope: context.scope,
      sha256,
      platformVersionId: versionId,
      releaseOutboxId: `obx_${randomUUID()}`,
      now: deps.now(),
    })
    await drainOutbox(deps, context)
    return { created: true, benchmark: benchmarkView(saved) }
  } catch (error) {
    const latest = await deps.store.benchmarkUploadById(upload.id, taskId, context.scope)
    if (latest && latest.status === 'registered' && latest.sha256 === sha256) {
      return { created: false, benchmark: benchmarkView(latest) }
    }
    const current = await deps.store.latestBenchmark(taskId, context.scope)
    if (current?.platformVersionId !== versionId) {
      await releaseQuietly(deps.platform, callerOf(context), versionId, holderId)
    }
    throw error
  }
}

export async function completeBenchmarkUpload(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  uploadId: string,
  sha256: string,
): Promise<CompleteOutcome> {
  await requireTask(deps.store, taskId, context.scope)
  const upload = await requireUploadRecord(deps, uploadId, taskId, context)
  if (upload.status === 'registered') return registeredOutcome(deps, context, taskId, upload, sha256)
  await assertCanStartBenchmark(deps, context, taskId)
  const version = await completePlatformBenchmark(deps, context, upload, sha256)
  return persistBenchmark(deps, context, taskId, upload, { versionId: version.versionId, sha256 })
}

export async function readBenchmark(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<JmBenchmarkView | null> {
  await requireTask(deps.store, taskId, context.scope)
  const benchmark = await deps.store.latestBenchmark(taskId, context.scope)
  return benchmark ? benchmarkView(benchmark) : null
}

export async function issueBenchmarkReadGrant(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  purpose: 'preview' | 'transfer',
): Promise<JmReadGrantView> {
  await requireTask(deps.store, taskId, context.scope)
  const benchmark = await deps.store.latestBenchmark(taskId, context.scope)
  if (!benchmark || benchmark.platformVersionId === null) {
    throw new JmError('JM_BENCHMARK_REQUIRED', '请先上传对标视频')
  }
  const grant = await deps.platform.issueReadGrant(callerOf(context), benchmark.platformVersionId, purpose)
  const expiresAt = Date.parse(grant.expiresAt)
  const valid =
    grant.versionId === benchmark.platformVersionId &&
    grant.purpose === purpose &&
    grant.method === 'GET' &&
    grant.url.length > 0 &&
    Number.isFinite(expiresAt)
  if (!valid) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_grant_mismatch')
  }
  return readGrantView(grant, purpose)
}
