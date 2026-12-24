import type { AccessResult } from './access-policy.js'
import { accessFail } from './access-policy.js'
import { probePreviewSource } from './asset-preview-platform.js'
import type { AssetStore } from './asset-store.js'
import {
  CanvasError,
  captureVideoFrame,
  frameIndexAt,
  type CanvasDocument,
  type CanvasFrameCaptureInput,
  type CanvasMediaSummary,
} from './canvas/index.js'
import type { CanvasStore } from './canvas-store.js'
import { frameMediaRuntime, runFrameJob, type FrameMediaRuntime } from './canvas-frame-job.js'
import {
  parseFrameCaptureRequest,
  resolveFrameSource,
  type CanvasFramePosition,
  type FrameSourceContext,
} from './canvas-frame-request.js'
import {
  fpsOf,
  frameFailure,
  secondsOfDuration,
  selectionFor,
  type FrameCaptureScope,
  type FrameSelection,
} from './canvas-frame-selection.js'
import type { IdentityService } from './identity.service.js'
import type { ProbeResultV3 } from './mp-003-contract.js'
import type { PlatformAssetsClient } from './platform-assets.client.js'

const FRAME_LABEL: Record<CanvasFramePosition, string> = {
  first: '首帧',
  last: '尾帧',
  current: '当前帧',
}

type FrameIds = {
  readonly nodeId: string
  readonly edgeId: string
  readonly storageKey: string
  readonly path: string
  readonly title: string
}

function frameIdsOf(
  document: CanvasDocument,
  source: FrameSourceContext,
  frame: CanvasFramePosition,
  canvasId: string,
): FrameIds {
  let serial = 1
  let nodeId = `frame-${frame}-${serial}`
  let edgeId = `edge-${nodeId}`
  let storageKey = `image:frame-${serial}`
  while (
    document.nodes.some((node) => node.id === nodeId) ||
    document.edges.some((edge) => edge.id === edgeId) ||
    document.media.some((entry) => entry.storageKey === storageKey)
  ) {
    serial += 1
    nodeId = `frame-${frame}-${serial}`
    edgeId = `edge-${nodeId}`
    storageKey = `image:frame-${serial}`
  }
  return {
    nodeId,
    edgeId,
    storageKey,
    path: `derived/canvas-${canvasId}-frame-${serial}.png`,
    title: `${source.sourceNode.title} ${FRAME_LABEL[frame]}`,
  }
}

type FrameCanvas = {
  readonly id: string
  readonly version: number
  readonly document: CanvasDocument
}

type CaptureContext = {
  readonly canvas: FrameCanvas
  readonly source: FrameSourceContext
  readonly ids: FrameIds
  readonly frame: CanvasFramePosition
  readonly durationSeconds: number
  readonly fps: number
  readonly currentTime?: number
}

function captureInputOf(context: CaptureContext, media: CanvasMediaSummary): CanvasFrameCaptureInput {
  return {
    sourceNodeId: context.source.sourceNode.id,
    nodeId: context.ids.nodeId,
    edgeId: context.ids.edgeId,
    title: context.ids.title,
    media,
    frame: context.frame,
    duration: context.durationSeconds,
    fps: context.fps,
    ...(context.frame === 'current' ? { currentTime: context.currentTime } : {}),
  }
}

function placeholderCapture(context: CaptureContext): ReturnType<typeof captureVideoFrame> {
  const media: CanvasMediaSummary = {
    storageKey: context.ids.storageKey,
    path: context.ids.path,
    mimeType: 'image/png',
    bytes: 1,
  }
  try {
    return captureVideoFrame(context.canvas.document, captureInputOf(context, media))
  } catch (error) {
    if (error instanceof CanvasError && error.code === 'INVALID_CANVAS_DOCUMENT') {
      frameFailure(`无法定位目标帧：${error.message}`, 'frame_unlocatable')
    }
    throw error
  }
}

function actualFrameValid(
  actual: { readonly pts: number; readonly timeBaseNumerator: number; readonly timeBaseDenominator: number },
  expectedFrame: number,
  context: CaptureContext,
): boolean {
  const seconds = (actual.pts * actual.timeBaseNumerator) / actual.timeBaseDenominator
  return frameIndexAt(seconds, context.fps, context.durationSeconds) === expectedFrame
}

function frameMetadata(
  node: ReturnType<typeof captureVideoFrame>['node'],
  extra: {
    readonly width: number
    readonly height: number
    readonly durationSeconds: number
    readonly versionId: string
    readonly sourceVersionId: string
    readonly sourceSha256: string
    readonly outputSha256: string
    readonly outputObjectVersion: string
    readonly previewMapped: boolean
  },
): void {
  const metadata = node.metadata
  metadata.width = extra.width
  metadata.height = extra.height
  metadata.naturalWidth = extra.width
  metadata.naturalHeight = extra.height
  metadata.durationSeconds = extra.durationSeconds
  metadata.derivedAssetVersionId = extra.versionId
  metadata.sourceAssetVersionId = extra.sourceVersionId
  metadata.sourceSha256 = extra.sourceSha256
  metadata.outputSha256 = extra.outputSha256
  metadata.sha256 = extra.outputSha256
  metadata.outputObjectVersion = extra.outputObjectVersion
  metadata.previewMapped = extra.previewMapped
}

async function saveWithHold(input: {
  readonly store: CanvasStore
  readonly runtime: FrameMediaRuntime
  readonly scope: FrameCaptureScope
  readonly canvasId: string
  readonly expectedVersion: number
  readonly nodeId: string
  readonly versionId: string
  readonly document: unknown
}): Promise<Awaited<ReturnType<CanvasStore['saveDocument']>>> {
  const holderId = `canvas-frame:${input.canvasId}:${input.nodeId}`
  await input.runtime.platform.acquireHold(input.runtime.caller, input.versionId, holderId)
  try {
    return await input.store.saveDocument({
      scope: {
        workspaceId: input.scope.workspaceId,
        workbench: 'ic',
        ownerNamespace: input.scope.ownerNamespace,
      },
      projectId: input.canvasId,
      expectedVersion: input.expectedVersion,
      document: input.document,
    })
  } catch (error) {
    await input.runtime.platform
      .releaseHold(input.runtime.caller, input.versionId, holderId)
      .catch(() => undefined)
    throw error
  }
}

type CaptureInput = {
  readonly scope: FrameCaptureScope & { readonly workbench: 'ic' }
  readonly canvasId: string
  readonly body: unknown
  readonly store: CanvasStore
  readonly assetStore: AssetStore
  readonly platform: PlatformAssetsClient
  readonly identity: IdentityService
}

type FrameProbe = Awaited<ReturnType<typeof probePreviewSource>>
type FrameJob = Awaited<ReturnType<typeof runFrameJob>>
type SavedCanvas = Awaited<ReturnType<CanvasStore['saveDocument']>>

type CapturePreparation = {
  readonly request: ReturnType<typeof parseFrameCaptureRequest>
  readonly canvas: FrameCanvas
  readonly source: FrameSourceContext
  readonly runtime: FrameMediaRuntime
  readonly probed: FrameProbe
  readonly selected: FrameSelection
  readonly ids: FrameIds
  readonly context: CaptureContext
  readonly frameIndex: number
  readonly timeSeconds: number
}

function probeTiming(probe: ProbeResultV3): { durationSeconds: number; fps: number } {
  const durationSeconds = secondsOfDuration(probe)
  const fps = fpsOf(probe)
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || !Number.isFinite(fps) || fps <= 0) {
    accessFail('CANVAS_FRAME_PROBE_INVALID', '视频探测结果无效，无法取帧', 502, 'frame_probe_invalid')
  }
  return { durationSeconds, fps }
}

async function openFrameCanvas(
  input: CaptureInput,
  request: ReturnType<typeof parseFrameCaptureRequest>,
): Promise<FrameCanvas> {
  const canvasScope = {
    workspaceId: input.scope.workspaceId,
    workbench: 'ic' as const,
    ownerNamespace: input.scope.ownerNamespace,
  }
  const canvas = await input.store.open({ scope: canvasScope, projectId: input.canvasId })
  if (canvas.version !== request.expectedVersion) {
    throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
  }
  return canvas
}

async function prepareFrameCapture(input: CaptureInput): Promise<CapturePreparation> {
  const request = parseFrameCaptureRequest(input.body)
  const canvas = await openFrameCanvas(input, request)
  const source = await resolveFrameSource({
    document: canvas.document,
    sourceNodeId: request.sourceNodeId,
    assetStore: input.assetStore,
    workspaceId: input.scope.workspaceId,
    ownerNamespace: input.scope.ownerNamespace,
  })
  const runtime = frameMediaRuntime({
    identity: input.identity,
    platform: input.platform,
    scope: input.scope,
  })
  const probed = await probePreviewSource(
    runtime.platform,
    runtime.media,
    runtime.caller,
    source.link,
    runtime.mediaContext,
  )
  const { durationSeconds, fps } = probeTiming(probed.probe)
  const selected = await selectionFor({
    request,
    source,
    runtime,
    probe: probed.probe,
    scope: input.scope,
    fps,
  })
  const ids = frameIdsOf(canvas.document, source, request.frame, canvas.id)
  const context: CaptureContext = {
    canvas,
    source,
    ids,
    frame: request.frame,
    durationSeconds,
    fps,
    ...(selected.currentTime === undefined ? {} : { currentTime: selected.currentTime }),
  }
  const placeholder = placeholderCapture(context)
  return {
    request,
    canvas,
    source,
    runtime,
    probed,
    selected,
    ids,
    context,
    frameIndex: Number(placeholder.node.metadata.frameIndex),
    timeSeconds: Number(placeholder.node.metadata.timeSeconds),
  }
}

async function persistFrameCapture(
  input: CaptureInput,
  prep: CapturePreparation,
  job: FrameJob,
): Promise<SavedCanvas> {
  if (
    prep.selected.selection.strategy === 'timestamp' &&
    !actualFrameValid(job.output.actual, prep.frameIndex, prep.context)
  ) {
    return frameFailure('无法定位当前帧：平台返回时间点不在目标帧内', 'frame_actual_mismatch')
  }
  const finalCapture = captureVideoFrame(
    prep.canvas.document,
    captureInputOf(prep.context, {
      storageKey: prep.ids.storageKey,
      path: prep.ids.path,
      mimeType: 'image/png',
      bytes: job.output.byteSize,
      sha256: job.output.sha256,
    }),
  )
  frameMetadata(finalCapture.node, {
    width: prep.probed.geometry.width,
    height: prep.probed.geometry.height,
    durationSeconds: prep.context.durationSeconds,
    versionId: job.version.versionId,
    sourceVersionId: prep.source.link.platformVersionId,
    sourceSha256: prep.source.link.sha256,
    outputSha256: job.output.sha256,
    outputObjectVersion: job.output.objectVersion,
    previewMapped: prep.selected.previewMapped,
  })
  return saveWithHold({
    store: input.store,
    runtime: prep.runtime,
    scope: input.scope,
    canvasId: prep.canvas.id,
    expectedVersion: prep.request.expectedVersion,
    nodeId: prep.ids.nodeId,
    versionId: job.version.versionId,
    document: finalCapture.document,
  })
}

function frameResponse(prep: CapturePreparation, job: FrameJob, saved: SavedCanvas): AccessResult {
  return {
    status: 200,
    body: {
      status: 'ok',
      canvas: saved,
      frame: {
        nodeId: prep.ids.nodeId,
        edgeId: prep.ids.edgeId,
        title: prep.ids.title,
        position: prep.request.frame,
        frameIndex: prep.frameIndex,
        timeSeconds: prep.timeSeconds,
        fps: prep.context.fps,
        durationSeconds: prep.context.durationSeconds,
        previewMapped: prep.selected.previewMapped,
        mimeType: 'image/png',
        bytes: job.output.byteSize,
        sha256: job.output.sha256,
        width: prep.probed.geometry.width,
        height: prep.probed.geometry.height,
        assetVersionId: job.version.versionId,
        sourceAssetVersionId: prep.source.link.platformVersionId,
      },
    },
  }
}

export async function captureCanvasFrame(input: CaptureInput): Promise<AccessResult> {
  const prep = await prepareFrameCapture(input)
  const job = await runFrameJob({
    runtime: prep.runtime,
    link: prep.source.link,
    selection: prep.selected.selection,
    sourceSize: { width: prep.probed.geometry.width, height: prep.probed.geometry.height },
    fileName: `${prep.ids.nodeId}.png`,
    waitMs: prep.runtime.config.waitMs,
  })
  const saved = await persistFrameCapture(input, prep, job)
  return frameResponse(prep, job, saved)
}
