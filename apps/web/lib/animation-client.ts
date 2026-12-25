import {
  parseAnimationConsistencyPayload,
  parseAnimationRecipes,
  parseAnimationRenderPayload,
  parseAnimationSnapshotDetail,
  parseAnimationSnapshotPayload,
  parseAnimationSnapshots,
  parseAnimationTemplates,
  parseAnimationVerificationPayload,
  type CreateSnapshotRequest,
} from './animation-model.ts'
import type {
  AnimationConsistency,
  AnimationRecipeView,
  AnimationRenderView,
  AnimationSnapshotDetail,
  AnimationSnapshotView,
  AnimationTemplateSummary,
  AnimationVerification,
} from './animation-types.ts'
import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'

export class AnimationApiError extends Error {
  override readonly name = 'AnimationApiError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

export function animationBasePath(workspaceId: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/animations`
}

export function animationTemplatesBasePath(workspaceId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/templates`
}

function postJson(): RequestInit {
  return {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: '{}',
  }
}

async function requestObject(
  path: string,
  init: RequestInit | undefined,
  fallback: string,
): Promise<JsonRecord> {
  const response = await fetch(path, {
    ...init,
    cache: 'no-store',
    credentials: 'same-origin',
  })
  const payload = await readJsonRecord(response)
  if (!response.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : 'ANIMATION_REQUEST_FAILED'
    throw new AnimationApiError(code, safeErrorMessage(payload, fallback), response.status)
  }
  if (!payload) throw new AnimationApiError('ANIMATION_RESPONSE_INVALID', fallback, response.status)
  return payload
}

export async function fetchAnimationRecipes(base: string): Promise<AnimationRecipeView[]> {
  const payload = await requestObject(`${base}/recipes`, undefined, '动画配方加载失败')
  return parseAnimationRecipes(payload)
}

export async function fetchAnimationTemplates(
  templatesBase: string,
  kind = 'editing-style',
): Promise<AnimationTemplateSummary[]> {
  const query = new URLSearchParams({ kind })
  const payload = await requestObject(
    `${templatesBase}?${query.toString()}`,
    undefined,
    '动画模板列表加载失败',
  )
  return parseAnimationTemplates(payload)
}

export async function fetchAnimationSnapshots(base: string): Promise<AnimationSnapshotView[]> {
  const payload = await requestObject(`${base}/snapshots`, undefined, '动画快照列表加载失败')
  return parseAnimationSnapshots(payload)
}

export async function createAnimationSnapshot(
  base: string,
  body: CreateSnapshotRequest,
): Promise<AnimationSnapshotView> {
  const payload = await requestObject(
    `${base}/snapshots`,
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    '动画参数快照创建失败',
  )
  return parseAnimationSnapshotPayload(payload)
}

export async function fetchAnimationSnapshotDetail(
  base: string,
  snapshotId: string,
): Promise<AnimationSnapshotDetail> {
  const payload = await requestObject(
    `${base}/snapshots/${encodeURIComponent(snapshotId)}`,
    undefined,
    '动画快照详情加载失败',
  )
  return parseAnimationSnapshotDetail(payload)
}

export async function renderAnimationSnapshot(
  base: string,
  snapshotId: string,
  mode: 'preview' | 'final',
): Promise<AnimationRenderView> {
  const suffix = mode === 'preview' ? 'preview' : 'render'
  const payload = await requestObject(
    `${base}/snapshots/${encodeURIComponent(snapshotId)}/${suffix}`,
    postJson(),
    mode === 'preview' ? '动画预览渲染失败' : '动画正式渲染失败',
  )
  return parseAnimationRenderPayload(payload)
}

export async function verifyAnimationRenderResult(
  base: string,
  renderId: string,
): Promise<AnimationVerification> {
  const payload = await requestObject(
    `${base}/renders/${encodeURIComponent(renderId)}/verify`,
    postJson(),
    '动画渲染结果核对失败',
  )
  return parseAnimationVerificationPayload(payload)
}

export async function fetchAnimationConsistency(
  base: string,
  snapshotId: string,
): Promise<AnimationConsistency> {
  const payload = await requestObject(
    `${base}/snapshots/${encodeURIComponent(snapshotId)}/consistency`,
    undefined,
    '动画一致性核对失败',
  )
  return parseAnimationConsistencyPayload(payload)
}

export function animationErrorText(cause: unknown, fallback: string): string {
  if (cause instanceof AnimationApiError) return `${cause.message}（${cause.code}）`
  if (cause instanceof Error && cause.message.length > 0) return cause.message
  return fallback
}
