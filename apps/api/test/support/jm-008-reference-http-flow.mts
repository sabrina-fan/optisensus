import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { Mp003Simulator } from './mp-003-simulator.mts'
import type { ActiveAccount, PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import type { JmTaskView } from './jm-http-types.mts'
import { putPart, sha256Hex, splitParts } from './assets-http-flow.mts'
import { jmSend, jmTaskPath } from './jm-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import { syntheticPng, uploadFirstSegmentBytes } from './jm-006-http-fixtures.mts'
import {
  createTourTask,
  freezeSegment,
  getTourTask,
  saveTour,
  type TourBase,
} from './jm-007-tour-http-flow.mts'
import { getPrompts, savePrompts } from './jm-006-http-fixtures.mts'
import { probeVideo, syntheticVideo } from './jm-008-reference-http-media.mts'

export { probeVideo, syntheticVideo }

export type ReferenceBase = TourBase & {
  mediaSimulator: Mp003Simulator
}

export type ReferenceRole = 'person' | 'product' | 'location' | 'wardrobe' | 'scene_image'

export type ReferenceCropInput = { x: number; y: number; width: number; height: number }
export type ReferenceTrimInput = { start?: number; duration?: number }

export async function referenceBase(
  ctx: PermissionContext,
  env: ApiHttpTestEnvironment,
  slug: string,
): Promise<ReferenceBase> {
  const group = await createSyntheticGroup(ctx, `jm-008-${slug}`, 'jm')
  const project = await createNamedProject(ctx, group, `JM-008 ${slug} 合成参考项目`)
  return {
    ctx,
    group,
    project,
    simulator: env.modelsSimulator!,
    mediaSimulator: env.simulator!,
    platform: env.platform,
  }
}

export function asAccount(base: ReferenceBase, account: ActiveAccount): ReferenceBase {
  return { ...base, group: { ...base.group, account } }
}

export function referenceTaskPath(
  group: SyntheticGroup,
  projectId: string,
  taskId: string,
  suffix = '',
): string {
  return `${jmTaskPath(group, projectId)}/${taskId}${suffix}`
}

export function readReferences(base: ReferenceBase, taskId: string): Promise<ApiResponse> {
  return jmSend(
    base.ctx,
    base.group,
    'GET',
    referenceTaskPath(base.group, base.project.id, taskId, '/references'),
  )
}

export function createReferenceUpload(
  base: ReferenceBase,
  taskId: string,
  role: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(
    base.ctx,
    base.group,
    'POST',
    referenceTaskPath(base.group, base.project.id, taskId, `/references/${role}/uploads`),
    body,
  )
}

export function completeReferenceUpload(
  base: ReferenceBase,
  taskId: string,
  role: string,
  uploadId: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(
    base.ctx,
    base.group,
    'POST',
    referenceTaskPath(
      base.group,
      base.project.id,
      taskId,
      `/references/${role}/uploads/${uploadId}/complete`,
    ),
    body,
  )
}

export function attachReference(
  base: ReferenceBase,
  taskId: string,
  role: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(
    base.ctx,
    base.group,
    'POST',
    referenceTaskPath(base.group, base.project.id, taskId, `/references/${role}/attach`),
    body,
  )
}

export function removeReference(
  base: ReferenceBase,
  taskId: string,
  role: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(
    base.ctx,
    base.group,
    'POST',
    referenceTaskPath(base.group, base.project.id, taskId, `/references/${role}/remove`),
    body,
  )
}

export function referenceReadGrant(
  base: ReferenceBase,
  taskId: string,
  role: string,
  body: unknown = { purpose: 'preview' },
): Promise<ApiResponse> {
  return jmSend(
    base.ctx,
    base.group,
    'POST',
    referenceTaskPath(base.group, base.project.id, taskId, `/references/${role}/read-grants`),
    body,
  )
}

export function extractWardrobe(base: ReferenceBase, taskId: string, body: unknown): Promise<ApiResponse> {
  return jmSend(
    base.ctx,
    base.group,
    'POST',
    referenceTaskPath(base.group, base.project.id, taskId, '/wardrobe/extract'),
    body,
  )
}

export function wardrobeReadGrant(
  base: ReferenceBase,
  taskId: string,
  body: unknown = { purpose: 'preview' },
): Promise<ApiResponse> {
  return jmSend(
    base.ctx,
    base.group,
    'POST',
    referenceTaskPath(base.group, base.project.id, taskId, '/wardrobe/read-grants'),
    body,
  )
}

export function copyAppearance(base: ReferenceBase, taskId: string, body: unknown): Promise<ApiResponse> {
  return jmSend(
    base.ctx,
    base.group,
    'POST',
    referenceTaskPath(base.group, base.project.id, taskId, '/copy-appearance'),
    body,
  )
}

export { getPrompts, savePrompts, uploadFirstSegmentBytes, syntheticPng }

function referenceTourRows(): Record<string, unknown>[] {
  return [
    { area: 'production', movement: 'stay', ending_pose: 'auto', outfit_mode: 'base' },
    { area: 'inspection', movement: 'stay', ending_pose: 'auto', outfit_mode: 'base' },
    {
      area: 'packing',
      movement: 'stay',
      ending_pose: 'auto',
      outfit_mode: 'custom',
      outfit_custom: '红色连衣裙',
    },
  ]
}

export async function createTourWithOutfits(
  base: ReferenceBase,
  rows: Record<string, unknown>[] = referenceTourRows(),
  overrides: Record<string, unknown> = {},
): Promise<JmTaskView> {
  const created = await createTourTask(base, overrides)
  const saved = await saveTour(base, created.id, { expectedVersion: created.version, plan: rows })
  assert.equal(saved.status, 200, `保存带看计划失败: ${saved.text}`)
  return getTourTask(base, created.id)
}

export function pngSize(bytes: Buffer): { width: number; height: number } {
  assert.equal(bytes.length >= 24, true, 'PNG 数据过短')
  assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

export type ReferenceUploadResult = {
  response: ApiResponse
  sha256: string
}

export async function sendReferenceUpload(
  base: ReferenceBase,
  taskId: string,
  role: ReferenceRole,
  input: {
    expectedVersion: number
    fileName: string
    contentType: string
    bytes: Buffer
    crop?: ReferenceCropInput
    trim?: ReferenceTrimInput
  },
): Promise<ReferenceUploadResult> {
  const created = await createReferenceUpload(base, taskId, role, {
    fileName: input.fileName,
    contentType: input.contentType,
    byteSize: input.bytes.length,
  })
  if (created.status === 409) return { response: created, sha256: sha256Hex(input.bytes) }
  assert.equal(created.status, 201, `创建参考上传失败: ${created.text}`)
  const upload = (
    created.body as {
      upload: { uploadId: string; partSizeBytes: number; uploadGrant: { url: string; method: string } }
    }
  ).upload
  assert.equal(upload.uploadGrant.method, 'PUT')
  const parts = splitParts(input.bytes, upload.partSizeBytes)
  for (let i = 0; i < parts.length; i += 1) {
    const put = await putPart(upload.uploadGrant.url, i + 1, parts[i]!, input.contentType)
    assert.ok(put.status >= 200 && put.status < 300, `上传参考分片失败: ${put.status}`)
  }
  const sha256 = sha256Hex(input.bytes)
  const response = await completeReferenceUpload(base, taskId, role, upload.uploadId, {
    expectedVersion: input.expectedVersion,
    sha256,
    ...(input.crop === undefined ? {} : { crop: input.crop }),
    ...(input.trim === undefined ? {} : { trim: input.trim }),
  })
  return { response, sha256 }
}

export function sourceVersionIdOf(base: ReferenceBase): string {
  const requests = base.mediaSimulator.requests.filter((request) => request.path.includes('/media/probe'))
  const last = requests.at(-1)
  assert.ok(last !== undefined, '未找到探测请求')
  const body = last.body as { assetVersionId?: unknown }
  assert.equal(typeof body.assetVersionId, 'string')
  return body.assetVersionId as string
}

export function segmentDeps(task: JmTaskView, index: number): Record<string, unknown> {
  const segment = task.segments[index]
  assert.ok(segment !== undefined, `分段 ${index} 不存在`)
  const deps = segment.reference_dependencies
  if (deps === null || deps === undefined) return {}
  assert.equal(typeof deps, 'object')
  return deps as Record<string, unknown>
}

export function referenceBodyOf(response: ApiResponse, status = 200): Record<string, unknown> {
  assert.equal(response.status, status, `参考响应异常: ${response.text}`)
  const body = response.body as Record<string, unknown>
  assert.equal(body.status, 'ok')
  return body
}

export function referencesOf(
  response: ApiResponse,
  status = 200,
): {
  task_id: string
  task_version: number
  references: {
    person: Record<string, unknown> | null
    product: Record<string, unknown> | null
    scene_image: Record<string, unknown> | null
    location: Record<string, unknown> | null
    wardrobe: Record<string, unknown> | null
  }
  first_segment_wardrobe: Record<string, unknown>
  appearance_copies: Record<string, unknown>[]
} {
  const body = referenceBodyOf(response, status)
  return body as never
}

export { freezeSegment }
