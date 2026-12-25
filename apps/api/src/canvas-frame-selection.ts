import { accessFail } from './access-policy.js'
import { PreviewCacheStore, previewScopeHash } from './asset-preview-cache.js'
import { previewEntryMatchesPolicy } from './asset-preview-cache-policy.js'
import { mapPreviewToSource } from './asset-preview-map.js'
import { frameIndexAt } from './canvas/index.js'
import type { FrameMediaRuntime } from './canvas-frame-job.js'
import type { CanvasFrameCaptureRequest, FrameSourceContext } from './canvas-frame-request.js'
import type { ProbeResultV3, SelectionPolicy } from './mp-003-contract.js'
import { mapPreviewTime, tailSelectionOf } from './mp-003-preview.js'

export type FrameCaptureScope = {
  readonly workspaceId: string
  readonly userId: string
  readonly ownerNamespace: string
  readonly workbench?: string
  readonly role?: string
  readonly canWrite?: boolean
}

export type FrameSelection = {
  readonly selection: SelectionPolicy
  readonly currentTime?: number
  readonly previewMapped: boolean
}

type PreviewMappingInput = {
  readonly request: CanvasFrameCaptureRequest
  readonly source: FrameSourceContext
  readonly runtime: FrameMediaRuntime
  readonly probe: ProbeResultV3
  readonly scope: FrameCaptureScope
  readonly fps: number
}

function pointSecondsOf(selection: Extract<SelectionPolicy, { readonly strategy: 'timestamp' }>): number {
  const point = selection.point
  return (point.pts * point.timeBaseNumerator) / point.timeBaseDenominator
}

export function secondsOfDuration(probe: {
  readonly durationPts: number
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
}): number {
  return (probe.durationPts * probe.timeBaseNumerator) / probe.timeBaseDenominator
}

export function fpsOf(probe: {
  readonly frameRateNumerator: number
  readonly frameRateDenominator: number
}): number {
  return probe.frameRateNumerator / probe.frameRateDenominator
}

export function frameFailure(message: string, reason: string): never {
  accessFail('CANVAS_FRAME_UNLOCATABLE', message, 422, reason)
}

function previewTimeSelection(previewResult: ReturnType<typeof mapPreviewToSource>): FrameSelection {
  if (!previewResult.ok) {
    accessFail(
      `CANVAS_FRAME_${previewResult.code}`,
      previewResult.prompt,
      previewResult.status,
      previewResult.reason,
    )
  }
  return {
    selection: previewResult.mapping.selection,
    currentTime: pointSecondsOf(previewResult.mapping.selection),
    previewMapped: true,
  }
}

function fixedSelection(
  frame: CanvasFrameCaptureRequest['frame'],
  probe: ProbeResultV3,
): FrameSelection | null {
  if (frame === 'first') return { selection: { strategy: 'head' }, previewMapped: false }
  if (frame !== 'last') return null
  const tail = tailSelectionOf(probe)
  if (!tail.ok) frameFailure(`无法定位尾帧：${tail.reason}`, tail.reason)
  return { selection: tail.selection, previewMapped: false }
}

async function previewSelection(input: {
  readonly source: FrameSourceContext
  readonly runtime: FrameMediaRuntime
  readonly probe: ProbeResultV3
  readonly scope: FrameCaptureScope
  readonly seconds: string | number
}): Promise<FrameSelection> {
  const workbench = input.scope.workbench ?? 'ic'
  const projectId = input.source.asset.projectId ?? ''
  const scopeHash = previewScopeHash({
    workspaceId: input.scope.workspaceId,
    ownerNamespace: input.scope.ownerNamespace,
    userId: input.scope.userId,
    workbench,
    projectId,
  })
  const store = new PreviewCacheStore(input.runtime.config.cacheDir)
  const entry = await store.read(scopeHash, input.source.link.sha256)
  const source = {
    platformVersionId: input.source.link.platformVersionId,
    sha256: input.source.link.sha256,
    byteSize: input.source.link.byteSize,
    contentType: input.source.link.contentType,
  }
  const current =
    entry !== undefined &&
    previewEntryMatchesPolicy({
      scope: {
        workspaceId: input.scope.workspaceId,
        ownerNamespace: input.scope.ownerNamespace,
        workbench,
        projectId,
        userId: input.scope.userId,
        role: input.scope.role ?? 'owner',
        canWrite: input.scope.canWrite ?? true,
      },
      source,
      maxBytes: input.runtime.config.maxBytes,
      entry,
    })
  if (!entry || !current || entry.state !== 'ready' || entry.proxy === undefined) {
    accessFail(
      'CANVAS_FRAME_PREVIEW_UNAVAILABLE',
      '预览代理尚未就绪，无法按预览时间取帧',
      409,
      'frame_preview_unavailable',
    )
  }
  return previewTimeSelection(mapPreviewToSource(input.probe, entry.proxy, input.seconds))
}

function currentTimeOf(request: CanvasFrameCaptureRequest, probe: ProbeResultV3): number {
  const currentTime = request.currentTime
  if (currentTime === undefined) {
    frameFailure('无法定位当前帧：缺少播放时间', 'missing_current_time')
  }
  if (currentTime < 0 || currentTime >= secondsOfDuration(probe)) {
    frameFailure('无法定位当前帧：播放时间超出视频范围', 'current_time_out_of_range')
  }
  return currentTime
}

function mappedCurrentTime(probe: ProbeResultV3, currentTime: number): ReturnType<typeof mapPreviewTime> {
  const mapped = mapPreviewTime(probe, currentTime)
  if (mapped.ok) return mapped
  if (mapped.code === 'OUT_OF_RANGE') {
    frameFailure('无法定位当前帧：播放时间超出视频范围', 'current_time_out_of_range')
  }
  if (mapped.code === 'INVALID_TIME') {
    frameFailure('无法定位当前帧：播放时间无效', 'current_time_invalid')
  }
  accessFail('CANVAS_FRAME_PROBE_INVALID', '视频探测结果无效，无法定位当前帧', 502, mapped.reason)
}

function currentSelection(
  probe: ProbeResultV3,
  fps: number,
  request: CanvasFrameCaptureRequest,
): FrameSelection {
  const currentTime = currentTimeOf(request, probe)
  const mapped = mappedCurrentTime(probe, currentTime)
  if (!mapped.ok) return frameFailure('无法定位当前帧：播放时间无效', 'current_time_invalid')
  if (frameIndexAt(currentTime, fps, secondsOfDuration(probe)) < 0) {
    return frameFailure('无法定位当前帧：超出视频帧范围', 'current_frame_out_of_range')
  }
  return { selection: mapped.selection, currentTime, previewMapped: false }
}

export async function selectionFor(input: PreviewMappingInput): Promise<FrameSelection> {
  const fixed = fixedSelection(input.request.frame, input.probe)
  if (fixed !== null) return fixed
  if (input.request.previewTimeSeconds !== undefined) {
    return previewSelection({
      source: input.source,
      runtime: input.runtime,
      probe: input.probe,
      scope: input.scope,
      seconds: input.request.previewTimeSeconds,
    })
  }
  return currentSelection(input.probe, input.fps, input.request)
}
