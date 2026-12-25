import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'
import type { ApiResponse } from './identity-http-client.mts'
import { putPart, sha256Hex, splitParts } from './assets-http-flow.mts'
import {
  applyLibrary,
  assertJmError,
  assertJmSafe,
  createLibrary,
  createTask,
  fetchGrant,
  uploadMedia,
  personBytes,
  taskBody,
  taskOf,
} from './jm-http-flow.mts'
import { seedSpeechProfiles } from './jm-004-http-support.mts'
import type { JmReadGrantView, JmTaskView } from './jm-http-types.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import { wavBytes } from './jm-013-segment-review-media.mts'

export {
  analysisEvidence,
  resetReviewScenarios,
  setReviewScenarios,
  timelineOf,
  wavBytes,
} from './jm-013-segment-review-media.mts'

export const LINE = '今天天气很好，我们一起去公园散步'
export const MISSING_TAIL = '今天天气很好，我们一起去'
export const TRADITIONAL_LINE = '今天天氣很好,我們一起去公園散步'
export const REVIEW_BODY = {
  modelProfileKey: 'speech-primary',
  modelParameters: { language: 'zh' },
  analysisProfileKey: 'speech-analysis-primary',
}

export type SegmentSpec = { text: string; prompt?: string }

export type SegmentBase = {
  ctx: PermissionContext
  group: SyntheticGroup
  project: ProjectIdentity
  task: JmTaskView
  platform: AssetsPlatformStub
  simulator: Mp005Simulator
}

export type SegmentUploadTicket = {
  uploadId: string
  status: string
  fileName: string
  contentType: string
  byteSize: number
  partSizeBytes: number
  partCount: number
  uploadGrant?: { url: string; method: string; expiresAt: string }
}

export type SegmentVersionView = {
  versionId: string
  segmentIndex: number
  versionNumber: number
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  isActive: boolean
  createdAt: string
  updatedAt: string
  reviews: SegmentReviewView[]
  confirmation: { versionId: string; confirmedAt: string } | null
}

export type SegmentReviewView = {
  reviewId: string
  versionId: string
  status: 'reviewing' | 'passed' | 'review'
  trigger: 'manual' | 'initial'
  profileKey: string
  parameters: Record<string, unknown>
  analysisProfileKey: string
  analysisParameters: Record<string, unknown>
  transcriptionId: string | null
  analysisId: string | null
  check: Record<string, unknown> | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type SegmentStateSegment = {
  index: number
  text: string
  openingActivitySeconds: number
  activeVersionId: string | null
  versionNumber: number | null
  state: 'unreviewed' | 'reviewing' | 'review' | 'passed' | 'confirmed'
  automatedStatus: 'reviewing' | 'passed' | 'review' | null
  latestReview: SegmentReviewView | null
  check: Record<string, unknown> | null
  confirmation: { versionId: string; confirmedAt: string } | null
  versions: SegmentVersionView[]
}

export type SegmentState = {
  status: 'ok'
  policy: {
    silence: { noiseDb: number; minDurationMs: number }
    gapThresholdMs: number
    assessmentVersion: number
    note: string
  }
  taskId: string
  taskStatus: 'draft' | 'reviewing' | 'review' | 'complete'
  ready: boolean
  blockers: { segmentIndex: number | null; code: string; message: string }[]
  segments: SegmentStateSegment[]
}

export function segmentPath(group: SyntheticGroup, projectId: string, taskId: string): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/projects/${projectId}/jm/tasks/${taskId}/segments`
}

export function reviewsPath(group: SyntheticGroup, projectId: string, taskId: string): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/projects/${projectId}/jm/tasks/${taskId}/segment-reviews`
}

export async function setupSegmentBase(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
  label: string,
  options: {
    segments: SegmentSpec[]
    spent?: number
    voiceHz?: number
    voiceBytes?: Buffer
    taskOverrides?: Record<string, unknown>
  },
): Promise<SegmentBase> {
  const group = await createSyntheticGroup(ctx, label, 'jm')
  const project = await createNamedProject(ctx, group, `${label}项目`)
  seedSpeechProfiles(simulator, group.namespace)
  let task = taskOf(
    await createTask(
      ctx,
      group,
      project.id,
      taskBody({
        name: `${label}任务`,
        script: options.segments.map((segment) => segment.text).join('\n'),
        segments: options.segments.map((segment) => ({
          text: segment.text,
          ...(segment.prompt === undefined ? {} : { prompt: segment.prompt }),
        })),
        ...(options.spent === undefined ? {} : { spent: options.spent }),
        ...options.taskOverrides,
      }),
    ),
    201,
  )
  if (options.voiceHz !== undefined || options.voiceBytes !== undefined) {
    const library = await createLibrary(ctx, group, {
      name: `${label}音色库`,
      purpose: 'narration',
      authorization: { allowedProjects: 'all', externalTransmission: true, validUntil: null },
    })
    await uploadMedia(ctx, group, library.id, {
      role: 'person',
      fileName: '人物.mp4',
      contentType: 'video/mp4',
      bytes: personBytes(131),
    })
    await uploadMedia(ctx, group, library.id, {
      role: 'voice',
      fileName: '音色.mp3',
      contentType: 'audio/mpeg',
      bytes: options.voiceBytes ?? wavBytes(options.voiceHz ?? 180, 2.4),
    })
    task = taskOf(await applyLibrary(ctx, group, project.id, task.id, { libraryId: library.id }), 200)
  }
  return { ctx, group, project, task, platform, simulator }
}

function uploadOf(response: ApiResponse, status: number): SegmentUploadTicket {
  assert.equal(response.status, status, `片段上传响应异常: ${response.text}`)
  const body = response.body as { status?: string; upload?: SegmentUploadTicket }
  assert.equal(body.status, 'ok')
  assert.ok(body.upload)
  return body.upload
}

export async function startSegmentUpload(
  base: SegmentBase,
  segmentIndex: number,
  bytes: Buffer,
  name = '合成片段.mp4',
): Promise<SegmentUploadTicket> {
  const response = await ctxRequest(
    base,
    'POST',
    `${segmentPath(base.group, base.project.id, base.task.id)}/${segmentIndex}/uploads`,
    { fileName: name, contentType: 'video/mp4', byteSize: bytes.length },
  )
  return uploadOf(response, 201)
}

export async function ctxRequest(
  base: SegmentBase,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<ApiResponse> {
  const response = await base.ctx.client.request(path, {
    method,
    cookie: base.group.account.cookie,
    ...(body === undefined ? {} : { body }),
  })
  assertJmSafe(response, base.group)
  return response
}

export async function putSegmentParts(
  base: SegmentBase,
  upload: SegmentUploadTicket,
  bytes: Buffer,
): Promise<void> {
  assert.ok(upload.uploadGrant)
  const parts = splitParts(bytes, upload.partSizeBytes)
  assert.equal(parts.length, upload.partCount)
  for (const [index, part] of parts.entries()) {
    const put = await putPart(upload.uploadGrant.url, index + 1, part, upload.contentType)
    assert.equal(put.status, 200, `片段分片 ${index + 1} 上传失败: ${put.text}`)
  }
}

export async function uploadSegment(
  base: SegmentBase,
  segmentIndex: number,
  bytes: Buffer,
  options: { fileName?: string; expectedStatus?: number } = {},
): Promise<{ response: ApiResponse; state?: SegmentState; sha256: string }> {
  const upload = await startSegmentUpload(base, segmentIndex, bytes, options.fileName)
  await putSegmentParts(base, upload, bytes)
  const sha256 = sha256Hex(bytes)
  const response = await ctxRequest(
    base,
    'POST',
    `${segmentPath(base.group, base.project.id, base.task.id)}/${segmentIndex}/uploads/${upload.uploadId}/complete`,
    { sha256 },
  )
  const expected = options.expectedStatus ?? 201
  assert.equal(response.status, expected, `完成片段上传响应异常: ${response.text}`)
  if (response.status >= 200 && response.status < 300) {
    const body = response.body as SegmentState & { created?: boolean }
    assert.equal(body.status, 'ok')
    return { response, state: body, sha256 }
  }
  return { response, sha256 }
}

export async function readSegmentState(base: SegmentBase, status = 200): Promise<SegmentState> {
  const response = await ctxRequest(base, 'GET', reviewsPath(base.group, base.project.id, base.task.id))
  assert.equal(response.status, status, `片段复核状态响应异常: ${response.text}`)
  const body = response.body as SegmentState
  assert.equal(body.status, 'ok')
  return body
}

export async function reviewSegment(
  base: SegmentBase,
  segmentIndex: number,
  body: unknown = REVIEW_BODY,
): Promise<ApiResponse> {
  return ctxRequest(
    base,
    'POST',
    `${segmentPath(base.group, base.project.id, base.task.id)}/${segmentIndex}/review`,
    body,
  )
}

export async function confirmSegment(
  base: SegmentBase,
  segmentIndex: number,
  body: unknown = { confirmed: true },
  status = 200,
): Promise<SegmentState> {
  const response = await ctxRequest(
    base,
    'POST',
    `${segmentPath(base.group, base.project.id, base.task.id)}/${segmentIndex}/confirm`,
    body,
  )
  assert.equal(response.status, status, `确认片段响应异常: ${response.text}`)
  const state = response.body as SegmentState
  assert.equal(state.status, 'ok')
  return state
}

export async function restoreSegment(
  base: SegmentBase,
  segmentIndex: number,
  versionId: string,
  status = 200,
): Promise<SegmentState> {
  const response = await ctxRequest(
    base,
    'POST',
    `${segmentPath(base.group, base.project.id, base.task.id)}/${segmentIndex}/restore`,
    { versionId },
  )
  assert.equal(response.status, status, `恢复片段版本响应异常: ${response.text}`)
  const state = response.body as SegmentState
  assert.equal(state.status, 'ok')
  return state
}

export async function gateSegment(base: SegmentBase): Promise<ApiResponse> {
  return ctxRequest(base, 'POST', `${reviewsPath(base.group, base.project.id, base.task.id)}/gate`, {})
}

export async function issueSegmentGrant(
  base: SegmentBase,
  segmentIndex: number,
  body: Record<string, unknown> = { purpose: 'preview' },
): Promise<JmReadGrantView> {
  const response = await ctxRequest(
    base,
    'POST',
    `${segmentPath(base.group, base.project.id, base.task.id)}/${segmentIndex}/read-grants`,
    body,
  )
  assert.equal(response.status, 200, `片段读取授权响应异常: ${response.text}`)
  const parsed = response.body as { status?: string; grant?: JmReadGrantView }
  assert.equal(parsed.status, 'ok')
  assert.ok(parsed.grant)
  return parsed.grant
}

export { assertJmError, assertJmSafe, fetchGrant, sha256Hex }
