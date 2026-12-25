import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import { listProjectAssets, type AssetView } from './assets-http-flow.mts'
import {
  assertDeliverySafe,
  assertManifestConsistent,
  fetchGrant as fetchDeliveryGrant,
  getArchive,
  issueDownloadGrant,
  listArchives,
  type DeliveryArchiveView,
} from './delivery-http-flow.mts'
import { getTask, taskOf } from './jm-http-flow.mts'
import type { JmReadGrantView, JmTaskView } from './jm-http-types.mts'
import {
  LINE,
  assertJmSafe,
  ctxRequest,
  fetchGrant,
  readSegmentState,
  reviewSegment,
  segmentPath,
  setReviewScenarios,
  uploadSegment,
  type SegmentBase,
  type SegmentState,
} from './jm-013-segment-review-fixtures.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'

export type CompositionSourceView = {
  index: number
  versionId: string
  versionNumber: number
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  durationSeconds: number
  width: number
  height: number
  fps: number
  frameCount: number
  hasAudio: boolean
}

export type CompositionStaleSegment = {
  index: number
  composedVersionId: string
  composedVersionNumber: number
  activeVersionId: string | null
  activeVersionNumber: number | null
}

export type CompositionView = {
  compositionId: string
  versionNumber: number
  status: 'current' | 'historical'
  statusLabel: string
  isCurrent: boolean
  historicalReason: 'segment_changed' | 'superseded' | null
  historicalReasonLabel: string | null
  staleSegments: CompositionStaleSegment[]
  sourceSegments: CompositionSourceView[]
  output: {
    fileName: string
    contentType: string
    byteSize: number
    sha256: string
    versionId: string
    durationSeconds: number
    width: number
    height: number
    fps: number
    frameCount: number
    videoCodec: string
    pixelFormat: string
    audioCodec: string
    audioChannels: number
    audioSampleRate: number
  }
  asset: { assetId: string; linkId: string; name: string; category: string; purpose: string }
  archive: {
    archiveId: string
    itemId: string
    archiveKey: string
    archiveDate: string
    status: string
    manifestSha256: string
  }
  license: {
    provider: string
    officialWatermarkFree: boolean
    watermarkErase: boolean
    confirmedAt: string
  }
  createdAt: string
}

export type FinalCompositionsPolicy = {
  composition: {
    width: number
    height: number
    fps: number
    videoCodec: string
    pixelFormat: string
    audioCodec: string
    audioChannels: number
    audioSampleRate: number
  }
  billing: { submitsToJimeng: boolean; consumesCredits: boolean; note: string }
  license: {
    provider: string
    officialWatermarkFreeRequired: boolean
    watermarkEraseDefault: boolean
    watermarkEraseEnabled: boolean
    note: string
  }
  limitations: string[]
}

export type FinalCompositionsState = {
  status: 'ok'
  policy: FinalCompositionsPolicy
  taskId: string
  taskStatus: 'draft' | 'reviewing' | 'review' | 'complete'
  ready: boolean
  blockers: { segmentIndex: number | null; code: string; message: string }[]
  segments: {
    index: number
    activeVersionId: string | null
    versionNumber: number | null
    state: string
    fileName: string | null
    sha256: string | null
    byteSize: number | null
  }[]
  currentCompositionId: string | null
  compositions: CompositionView[]
}

export function finalCompositionsPath(group: SyntheticGroup, projectId: string, taskId: string): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/projects/${projectId}/jm/tasks/${taskId}/final-compositions`
}

export async function readFinalState(base: SegmentBase, status = 200): Promise<FinalCompositionsState> {
  const response = await ctxRequest(
    base,
    'GET',
    finalCompositionsPath(base.group, base.project.id, base.task.id),
  )
  assert.equal(response.status, status, `成片状态响应异常: ${response.text}`)
  return parseFinalState(response.body)
}

export function parseFinalState(body: unknown): FinalCompositionsState {
  const state = body as FinalCompositionsState
  assert.equal(state.status, 'ok')
  assert.ok(Array.isArray(state.compositions))
  assert.ok(state.policy && Array.isArray(state.policy.limitations))
  return state
}

export async function composeFinal(base: SegmentBase, body: unknown): Promise<ApiResponse> {
  return ctxRequest(base, 'POST', finalCompositionsPath(base.group, base.project.id, base.task.id), body)
}

export async function composeFinalOk(
  base: SegmentBase,
  body: unknown,
): Promise<{ composition: CompositionView; state: FinalCompositionsState }> {
  const response = await composeFinal(base, body)
  assert.equal(response.status, 201, `合成成片响应异常: ${response.text}`)
  const parsed = response.body as {
    status?: string
    composition?: CompositionView
    state?: FinalCompositionsState
  }
  assert.equal(parsed.status, 'ok')
  assert.ok(parsed.composition, '合成响应应包含 composition')
  const state = parseFinalState(parsed.state)
  return { composition: parsed.composition, state }
}

export async function taskVersionOf(base: SegmentBase): Promise<number> {
  const task: JmTaskView = taskOf(await getTask(base.ctx, base.group, base.project.id, base.task.id), 200)
  return task.version
}

export async function uploadClip(
  base: SegmentBase,
  index: number,
  bytes: Buffer,
  fileName: string,
): Promise<SegmentState> {
  const uploaded = await uploadSegment(base, index, bytes, { fileName })
  assert.ok(uploaded.state, '上传完成应返回片段状态')
  return uploaded.state
}

export async function reviewPassed(base: SegmentBase, index: number): Promise<SegmentState> {
  setReviewScenarios(base.simulator, LINE)
  const response = await reviewSegment(base, index)
  assert.equal(response.status, 200, `片段复核响应异常: ${response.text}`)
  const body = response.body as SegmentState & { review?: { status?: string } | null }
  assert.equal(body.status, 'ok')
  assert.equal(body.review?.status, 'passed', `片段 ${index + 1} 复核应通过: ${response.text}`)
  return body
}

export async function uploadReviewedClip(
  base: SegmentBase,
  index: number,
  bytes: Buffer,
  fileName: string,
): Promise<SegmentState> {
  await uploadClip(base, index, bytes, fileName)
  return reviewPassed(base, index)
}

export async function issueFinalGrant(
  base: SegmentBase,
  compositionId: string,
  purpose: 'preview' | 'transfer' = 'preview',
): Promise<JmReadGrantView> {
  const response = await ctxRequest(
    base,
    'POST',
    `${finalCompositionsPath(base.group, base.project.id, base.task.id)}/${compositionId}/read-grants`,
    { purpose },
  )
  assert.equal(response.status, 200, `成片读取授权响应异常: ${response.text}`)
  const body = response.body as { status?: string; grant?: JmReadGrantView }
  assert.equal(body.status, 'ok')
  assert.ok(body.grant)
  return body.grant
}

export async function readFinalBytes(
  base: SegmentBase,
  compositionId: string,
  purpose: 'preview' | 'transfer',
): Promise<{ grant: JmReadGrantView; bytes: Buffer }> {
  const grant = await issueFinalGrant(base, compositionId, purpose)
  const fetched = await fetchGrant(grant)
  assert.equal(fetched.status, 200)
  return { grant, bytes: fetched.bytes }
}

export async function projectAssets(base: SegmentBase): Promise<AssetView[]> {
  const response = await listProjectAssets(base.ctx, base.group, base.project)
  assert.equal(response.status, 200, `项目资产响应异常: ${response.text}`)
  assertJmSafe(response, base.group)
  const body = response.body as { status?: string; assets?: AssetView[] }
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.assets))
  return body.assets
}

export async function projectArchiveIds(base: SegmentBase): Promise<string[]> {
  const response = await listArchives(base.ctx, base.group, base.project)
  assert.equal(response.status, 200, `归档列表响应异常: ${response.text}`)
  assertDeliverySafe(response, base.group)
  const body = response.body as { status?: string; archives?: { id: string }[] }
  assert.equal(body.status, 'ok')
  return (body.archives ?? []).map((entry) => entry.id)
}

export async function archivedComposition(
  base: SegmentBase,
  archiveId: string,
): Promise<DeliveryArchiveView> {
  const response = await getArchive(base.ctx, base.group, base.project, archiveId)
  assertDeliverySafe(response, base.group)
  assert.equal(response.status, 200, `归档详情响应异常: ${response.text}`)
  const body = response.body as { status?: string; archive?: DeliveryArchiveView }
  assert.equal(body.status, 'ok')
  assert.ok(body.archive)
  assertManifestConsistent(body.archive)
  return body.archive
}

export async function archivedDownloadBytes(
  base: SegmentBase,
  archiveId: string,
  itemId: string,
): Promise<Buffer> {
  const { grant } = await issueDownloadGrant(base.ctx, base.group, base.project, archiveId, itemId)
  const fetched = await fetchDeliveryGrant(grant)
  assert.equal(fetched.status, 200)
  return fetched.bytes
}

export function platformUploadCreates(platform: AssetsPlatformStub): number {
  return platform.requests.filter(
    (entry) => entry.method === 'POST' && entry.pathname === '/v1/storage/uploads',
  ).length
}

export function paidModelCalls(base: SegmentBase): number {
  return base.simulator.requests.filter(
    (entry) => entry.path.includes('/v1/speech/syntheses') || entry.path.includes('/generate'),
  ).length
}

export function segmentPathOf(base: SegmentBase, index: number, suffix: string): string {
  return `${segmentPath(base.group, base.project.id, base.task.id)}/${index}/${suffix}`
}

export function stateSegment(base: SegmentBase): Promise<SegmentState> {
  return readSegmentState(base)
}
