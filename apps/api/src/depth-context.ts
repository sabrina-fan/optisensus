import { accessFail } from './access-policy.js'
import { normalizedContentType } from './asset-views.js'
import { parseCanvasDocument } from './canvas/index.js'
import { resolveFrameSource } from './canvas-frame-request.js'
import { validateRemakeProbe } from './remake-domain.js'
import type { VersionLinkRecord } from './asset-records.js'
import type { RemakeReferenceRecord, RemakeStore } from './remake-store.js'
import { resolveAuthorizedSample } from './mp-005-sample.js'
import type { DepthSubmitRequest } from './depth-request.js'
import type { DepthDeps } from './depth-service-types.js'
import type { DepthScope } from './depth-store-types.js'

export type DepthRoute = {
  readonly workspaceId: string
  readonly workbench: string
  readonly projectId: string
  readonly cookieHeader: string | undefined
}

export type ResolvedDepthTarget = {
  readonly trigger: 'canvas' | 'remake'
  readonly sourceAssetId: string
  readonly sourceVersionId: string
  readonly sourceSha256: string
  readonly sourceMediaType: string
  readonly canvasId: string | null
  readonly sourceNodeId: string | null
  readonly canvasBaseVersion: number | null
  readonly referenceId: string | null
}

export async function authorizeDepth(deps: DepthDeps, route: DepthRoute, action: string, writable: boolean) {
  const authorized = await deps.workbench.authorizeProjectScope(
    {
      workspaceId: route.workspaceId,
      workbench: route.workbench,
      projectId: route.projectId,
      cookieHeader: route.cookieHeader,
      action,
    },
    writable,
  )
  if (authorized.workbench !== 'ic') {
    accessFail('DEPTH_WORKBENCH_FORBIDDEN', '云深度仅属于无限画布工作台', 403, 'depth_workbench_forbidden')
  }
  return {
    scope: {
      workspaceId: authorized.workspaceId,
      ownerNamespace: authorized.ownerNamespace,
      projectId: authorized.project.id,
      workbench: 'ic' as const,
    },
    caller: { ownerNamespace: authorized.ownerNamespace, actorId: authorized.userId },
    userId: authorized.userId,
    canWrite: authorized.canWrite,
  }
}

function normalizedDocument(value: unknown): ReturnType<typeof parseCanvasDocument> {
  try {
    return parseCanvasDocument(value)
  } catch {
    return accessFail('DEPTH_CANVAS_INVALID', '画布文档损坏，无法提交深度任务', 409, 'canvas_invalid')
  }
}

async function resolveCanvasTarget(
  deps: DepthDeps,
  scope: DepthScope,
  request: Extract<DepthSubmitRequest, { trigger: 'canvas' }>,
): Promise<ResolvedDepthTarget> {
  const store = await deps.depthDb.store()
  const canvas = await store.findCanvas(scope, request.canvasId)
  if (!canvas || canvas.status !== 'active') {
    accessFail('DEPTH_CANVAS_NOT_FOUND', '画布项目不存在或无权访问', 404, 'canvas_not_found')
  }
  if (canvas.version !== request.expectedVersion) {
    accessFail('CANVAS_VERSION_CONFLICT', '画布项目版本已变化', 412, 'canvas_version_conflict')
  }
  const document = normalizedDocument(canvas.document)
  const assetStore = await deps.assets.store()
  const source = await resolveFrameSource({
    document,
    sourceNodeId: request.sourceNodeId,
    assetStore,
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
  })
  if (source.asset.id !== request.assetId || source.link.platformVersionId !== request.versionId) {
    accessFail('DEPTH_SOURCE_MISMATCH', '请求素材与画布来源视频节点不一致', 422, 'source_mismatch')
  }
  const sample = await resolveAuthorizedSample(assetStore, scope, request.assetId, request.versionId)
  if (!sample.mediaType.startsWith('video/')) {
    accessFail('DEPTH_SOURCE_NOT_VIDEO', '深度任务仅支持视频素材', 422, 'source_not_video')
  }
  return {
    trigger: 'canvas',
    sourceAssetId: source.asset.id,
    sourceVersionId: sample.assetVersionId,
    sourceSha256: sample.digest,
    sourceMediaType: sample.mediaType,
    canvasId: request.canvasId,
    sourceNodeId: request.sourceNodeId,
    canvasBaseVersion: canvas.version,
    referenceId: null,
  }
}

async function remakeReferenceOf(
  store: RemakeStore,
  scope: DepthScope,
  request: Extract<DepthSubmitRequest, { trigger: 'remake' }>,
): Promise<RemakeReferenceRecord> {
  const reference = await store.findReference(scope, request.referenceId)
  if (!reference) {
    accessFail('REMAKE_REFERENCE_NOT_FOUND', '参考片不存在或无权访问', 404, 'reference_not_found')
  }
  if (reference.assetId !== request.assetId || reference.sourceVersionId !== request.versionId) {
    accessFail('DEPTH_SOURCE_MISMATCH', '请求素材与参考片锁定来源不一致', 422, 'source_mismatch')
  }
  return reference
}

function probeFailureMessage(code: string): string {
  if (code === 'REMAKE_SOURCE_INDETERMINATE') return '参考片结束位置未确认，无法提交深度任务'
  return '参考片探测结果异常，无法提交深度任务'
}

function assertRemakeProbe(reference: RemakeReferenceRecord): void {
  const checked = validateRemakeProbe(reference.probe, {
    sourceVersionId: reference.sourceVersionId,
    sourceObjectVersion: reference.sourceObjectVersion,
  })
  if (!checked.ok) {
    accessFail(checked.code, probeFailureMessage(checked.code), checked.status, checked.reason)
  }
}

function assertRemakeLink(
  link: VersionLinkRecord | null,
  reference: RemakeReferenceRecord,
): VersionLinkRecord {
  if (!link || link.assetId !== reference.assetId) {
    accessFail('REMAKE_SOURCE_UNAVAILABLE', '参考片源版本不可用', 409, 'source_version_unavailable')
  }
  if (
    link.sha256 !== reference.sha256 ||
    link.byteSize !== reference.byteSize ||
    normalizedContentType(link.contentType) !== reference.contentType
  ) {
    accessFail('REMAKE_SOURCE_MISMATCH', '参考片源版本与锁定信息不一致', 409, 'source_version_mismatch')
  }
  return link
}

async function remakeSampleOf(
  deps: DepthDeps,
  scope: DepthScope,
  reference: RemakeReferenceRecord,
): Promise<Awaited<ReturnType<typeof resolveAuthorizedSample>>> {
  const assetStore = await deps.assets.store()
  const link = await assetStore.versionLinkByPlatformId(
    reference.sourceVersionId,
    scope.workspaceId,
    scope.ownerNamespace,
  )
  assertRemakeLink(link, reference)
  const sample = await resolveAuthorizedSample(
    assetStore,
    scope,
    reference.assetId,
    reference.sourceVersionId,
  )
  if (!sample.mediaType.startsWith('video/')) {
    accessFail('DEPTH_SOURCE_NOT_VIDEO', '深度任务仅支持视频素材', 422, 'source_not_video')
  }
  return sample
}

async function resolveRemakeTarget(
  deps: DepthDeps,
  scope: DepthScope,
  request: Extract<DepthSubmitRequest, { trigger: 'remake' }>,
): Promise<ResolvedDepthTarget> {
  const store = await deps.remakes.store()
  const reference = await remakeReferenceOf(store, scope, request)
  assertRemakeProbe(reference)
  const sample = await remakeSampleOf(deps, scope, reference)
  return {
    trigger: 'remake',
    sourceAssetId: reference.assetId,
    sourceVersionId: sample.assetVersionId,
    sourceSha256: sample.digest,
    sourceMediaType: sample.mediaType,
    canvasId: null,
    sourceNodeId: null,
    canvasBaseVersion: null,
    referenceId: reference.id,
  }
}

export async function resolveDepthTarget(
  deps: DepthDeps,
  scope: DepthScope,
  request: DepthSubmitRequest,
): Promise<ResolvedDepthTarget> {
  if (request.trigger === 'canvas') return resolveCanvasTarget(deps, scope, request)
  return resolveRemakeTarget(deps, scope, request)
}

export function deadlineOf(now: Date): Date {
  const raw = process.env.OPTISENSUS_DEPTH_JOB_TIMEOUT_MS
  const parsed = raw !== undefined && /^\d+$/u.test(raw) ? Number(raw) : NaN
  const timeout = Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 3_600_000 ? parsed : 60_000
  return new Date(now.getTime() + timeout)
}
