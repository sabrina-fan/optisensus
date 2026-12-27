'use client'

import { useEffect } from 'react'
import {
  evaluateSourceReadiness,
  type StudioProbe,
  type StudioReadinessResponse,
} from '../../../../../../lib/frame-studio-api.ts'
import { resolveProbePoint } from '../../../../../../lib/frame-studio-frame-table.ts'
import {
  displaySecondsToSourcePoint,
  formatRationalTime,
  pointToDisplayExactSeconds,
  proveBrowserDisplayedFrame,
  reconstructPtsFromMediaTime,
  type FrameMapping,
  type FrameMediaTime,
} from '../../../../../../lib/frame-studio-rational.ts'
import type { StudioAttachmentActions } from './frame-studio-attachment-actions.ts'
import {
  waitSeeked,
  waitVideoReady,
  type FrameObservation,
  type FrameProofState,
  type SourceSelection,
} from './frame-studio-workspace-model.ts'
import type {
  StudioNoticeState,
  StudioPlayerState,
  StudioSourceState,
} from './frame-studio-workspace-state.ts'

export type LocateActionDeps = {
  readonly base: string
  readonly source: StudioSourceState
  readonly player: StudioPlayerState
  readonly attachments: StudioAttachmentActions
  readonly notice: StudioNoticeState
}

function probeOf(readiness: StudioReadinessResponse | null): StudioProbe | null {
  if (readiness === null) return null
  return readiness.probe ?? readiness.readiness.probe ?? null
}

function failPoint(deps: LocateActionDeps, code: string, message: string): void {
  deps.player.setLocatingBusy(false)
  deps.player.setMapping(null)
  deps.player.setPoint(null)
  deps.player.setMappingError(message)
  deps.attachments.dropCurrentAttachment()
  deps.source.setReadiness((previous) =>
    previous ? { ...previous, readiness: { state: 'failed', reason: code, message } } : previous,
  )
}

function currentAttachmentUnchanged(
  existingId: string,
  associated: { id: string; versionId: string; pts: number } | null,
  selectedSource: SourceSelection,
  pts: number,
): boolean {
  if (associated === null) return false
  if (associated.id !== existingId) return false
  if (associated.versionId !== selectedSource.versionId) return false
  return associated.pts === pts
}

function reconcileCurrentAttachment(
  deps: LocateActionDeps,
  selectedSource: SourceSelection,
  pts: number,
): void {
  const existingCurrent = deps.attachments.attachmentState.items.find((entry) => entry.kind === 'current')
  if (!existingCurrent) return
  const associated = deps.attachments.currentAttachmentPointRef.current
  const unchanged = currentAttachmentUnchanged(existingCurrent.id, associated, selectedSource, pts)
  if (!unchanged) {
    deps.attachments.dropCurrentAttachment('定位已变化，已移除旧当前帧截图并释放名额，请重新附当前帧')
  }
}

async function confirmPointReadiness(
  deps: LocateActionDeps,
  token: number,
  selectedSource: SourceSelection,
  mapping: FrameMapping,
  point: FrameMediaTime,
): Promise<'ok' | 'stale' | 'failed'> {
  const verified = await evaluateSourceReadiness(deps.base, {
    kind: 'version',
    assetId: selectedSource.assetId,
    versionId: selectedSource.versionId,
    mapping,
    requestPoint: point,
  })
  if (deps.player.locateTokenRef.current !== token) return 'stale'
  if (!verified.ok) {
    deps.player.setLocatingBusy(false)
    deps.source.setReadinessError(verified.error)
    deps.notice.setActionError(verified.error)
    return 'failed'
  }
  deps.source.setReadiness(verified.data)
  deps.source.setSourceBusy(false)
  return 'ok'
}

async function locateAt(deps: LocateActionDeps, target: string | FrameMediaTime): Promise<void> {
  const token = deps.player.locateTokenRef.current + 1
  deps.player.locateTokenRef.current = token
  const selectedSource = deps.source.selectedSource
  if (!selectedSource) return
  const currentProbe = probeOf(deps.source.readiness)
  if (!currentProbe) {
    deps.player.setMappingError('尚未取得视频探测结果，无法确定显示帧')
    return
  }
  deps.player.setMappingError('')
  deps.notice.setActionError(null)
  deps.player.setLocatingBusy(true)
  deps.player.setProof(null)
  const parsed =
    typeof target === 'string'
      ? displaySecondsToSourcePoint(target, currentProbe)
      : { ok: true as const, point: target }
  if (!parsed.ok) {
    failPoint(deps, parsed.code, parsed.message)
    return
  }
  const resolved = resolveProbePoint(currentProbe, parsed.point)
  if (!resolved.ok) {
    failPoint(deps, resolved.code, resolved.message)
    return
  }
  const status = await confirmPointReadiness(deps, token, selectedSource, resolved.mapping, parsed.point)
  if (status !== 'ok') return
  deps.player.setMapping(resolved.mapping)
  deps.player.setPoint(parsed.point)
  reconcileCurrentAttachment(deps, selectedSource, parsed.point.pts)
  deps.player.setLocatingBusy(false)
  deps.notice.setNoticeSafe(
    `已定位到 ${formatRationalTime(parsed.point, currentProbe.firstPts)}，等待浏览器实际显示帧核对`,
  )
}

function handlePointInput(deps: LocateActionDeps, value: string): void {
  deps.player.locateTokenRef.current += 1
  deps.player.setLocatingBusy(false)
  deps.player.setPointInput(value)
  deps.player.setMappingError('')
  deps.player.setProof(null)
  deps.player.setMapping(null)
  deps.player.setPoint(null)
  deps.attachments.dropCurrentAttachment()
}

type ProofOutcome = { readonly proof: FrameProofState; readonly videoError?: string }

function observationPromise(deps: LocateActionDeps): {
  promise: Promise<FrameObservation>
  cancelStale: () => void
} {
  let timer!: ReturnType<typeof setTimeout>
  const promise = new Promise<FrameObservation>((resolve, reject) => {
    timer = setTimeout(() => {
      deps.player.observationWaitersRef.current = deps.player.observationWaitersRef.current.filter(
        (entry) => entry.timer !== timer,
      )
      reject(new Error('浏览器未在超时内报告实际显示帧时间，无法确认所见帧'))
    }, 5_000)
    deps.player.observationWaitersRef.current.push({ resolve, reject, timer })
  })
  const cancelStale = (): void => {
    clearTimeout(timer)
    deps.player.observationWaitersRef.current = deps.player.observationWaitersRef.current.filter(
      (entry) => entry.timer !== timer,
    )
  }
  return { promise, cancelStale }
}

async function observeForPoint(
  deps: LocateActionDeps,
  video: HTMLVideoElement,
  point: FrameMediaTime,
  sourceFirstPts: number,
  isStale: () => boolean,
): Promise<FrameObservation | undefined> {
  const targetSeconds = pointToDisplayExactSeconds(point, sourceFirstPts)
  if (targetSeconds === undefined) {
    throw new Error('请求点早于源首帧，无法定位浏览器展示时间')
  }
  const last = deps.player.lastObservationRef.current
  if (Math.abs(video.currentTime - targetSeconds) < 1e-9 && last !== null) {
    return last
  }
  const pending = observationPromise(deps)
  try {
    const seekPromise = waitSeeked(video)
    video.currentTime = targetSeconds
    const [, observation] = await Promise.all([seekPromise, pending.promise])
    if (isStale()) return undefined
    if (!video.paused || video.seeking || Math.abs(video.currentTime - targetSeconds) > 1e-6) {
      throw new Error('定位时播放位置已改变，请重新定位')
    }
    return observation
  } finally {
    pending.cancelStale()
  }
}

type ProofInput = {
  readonly video: HTMLVideoElement
  readonly probe: StudioProbe
  readonly mapping: FrameMapping
  readonly point: FrameMediaTime
  readonly isStale: () => boolean
}

// 有的容器让浏览器从 0 开始，有的保留原始偏移。只用本次加载时的首帧确定一次，不能按目标帧尝试多个坐标。
async function nativeOrigin(deps: LocateActionDeps, probe: StudioProbe): Promise<number> {
  if (probe.firstPts === 0) return 0
  if (!deps.player.lastObservationRef.current) await observationPromise(deps).promise
  const start = deps.player.firstMediaTimeRef.current
  if (start !== null) {
    const origin = reconstructPtsFromMediaTime(start, probe)
    if (origin.ok && (origin.pts === 0 || origin.pts === probe.firstPts)) return origin.pts
  }
  throw new Error('浏览器无法确认首帧时间，请重新选择视频')
}

async function proveDisplayedFrame(
  deps: LocateActionDeps,
  input: ProofInput,
): Promise<ProofOutcome | undefined> {
  const { video, probe, mapping, point, isStale } = input
  const timeBase = {
    timeBaseNumerator: probe.timeBaseNumerator,
    timeBaseDenominator: probe.timeBaseDenominator,
  }
  if (typeof video.requestVideoFrameCallback !== 'function') {
    const result = proveBrowserDisplayedFrame({
      mediaTimeSeconds: null,
      hasFrameCallback: false,
      timeBase,
      mapping,
      sourceFirstPts: probe.firstPts,
    })
    if (result.ok || isStale()) return undefined
    return { proof: { ok: false, code: result.code, message: result.message } }
  }
  await waitVideoReady(video)
  if (isStale()) return undefined
  video.pause()
  const browserFirstPts = await nativeOrigin(deps, probe)
  if (isStale()) return undefined
  const observed = await observeForPoint(deps, video, point, probe.firstPts - browserFirstPts, isStale)
  if (observed === undefined || isStale()) return undefined
  const result = proveBrowserDisplayedFrame({
    mediaTimeSeconds: observed.mediaTime,
    browserFirstPts,
    hasFrameCallback: typeof video.requestVideoFrameCallback === 'function',
    timeBase,
    mapping,
    sourceFirstPts: probe.firstPts,
  })
  const proof: FrameProofState = result.ok
    ? { ok: true, actualPts: result.actualPts, mediaTime: observed.mediaTime }
    : { ok: false, code: result.code, message: result.message }
  return { proof }
}

async function runProof(deps: LocateActionDeps, input: ProofInput): Promise<ProofOutcome | undefined> {
  try {
    return await proveDisplayedFrame(deps, input)
  } catch (error) {
    if (input.isStale()) return undefined
    const message = error instanceof Error ? error.message : '浏览器定位失败'
    return { proof: { ok: false, code: 'BROWSER_FRAME_UNPROVEN', message }, videoError: message }
  }
}

export function useStudioLocateActions(deps: LocateActionDeps) {
  return {
    locateAt: (secondsText: string) => locateAt(deps, secondsText),
    locateFrame: (point: FrameMediaTime) => {
      deps.player.setPointInput('')
      void locateAt(deps, point)
    },
    handlePointInput: (value: string) => handlePointInput(deps, value),
  }
}

export type StudioLocateActions = ReturnType<typeof useStudioLocateActions>

function atMediaStart(video: HTMLVideoElement, metadata: VideoFrameCallbackMetadata): boolean {
  if (!video.paused || video.seeking) return false
  if (video.currentTime === 0 || (video.seekable.length > 0 && video.currentTime === video.seekable.start(0)))
    return true
  return metadata.presentedFrames === 1 && Math.abs(video.currentTime - metadata.mediaTime) <= 1e-6
}

function observationOf(
  { mediaTime, presentedFrames }: VideoFrameCallbackMetadata,
  firstMediaTime: number | null,
): FrameObservation {
  return typeof presentedFrames === 'number'
    ? { firstMediaTime, mediaTime, presentedFrames }
    : { firstMediaTime, mediaTime }
}

function settleObservations(ref: StudioPlayerState['observationWaitersRef'], next?: FrameObservation) {
  const waiters = ref.current
  ref.current = []
  for (const waiter of waiters) {
    clearTimeout(waiter.timer)
    if (next) waiter.resolve(next)
    else waiter.reject(new Error('视频源已切换'))
  }
}

export function useStudioObservationEffect(player: StudioPlayerState, versionId: string | undefined): void {
  const {
    videoRef,
    lastObservationRef,
    firstMediaTimeRef,
    observationWaitersRef,
    setObservation,
    setCallbackSupported,
    setProof,
  } = player
  useEffect(() => {
    const video = videoRef.current
    lastObservationRef.current = null
    firstMediaTimeRef.current = null
    setObservation(null)
    if (!video) return
    if (typeof video.requestVideoFrameCallback !== 'function') {
      setCallbackSupported(false)
      return
    }
    setCallbackSupported(true)
    const invalidate = () => setProof(null)
    video.addEventListener('play', invalidate)
    video.addEventListener('seeking', invalidate)
    let cancelled = false
    let handle = 0
    const loop = (_now: number, metadata: VideoFrameCallbackMetadata): void => {
      if (cancelled) return
      if (!lastObservationRef.current && atMediaStart(video, metadata))
        firstMediaTimeRef.current = metadata.mediaTime
      const next = observationOf(metadata, firstMediaTimeRef.current)
      setProof((previous) => (previous?.ok && previous.mediaTime !== metadata.mediaTime ? null : previous))
      lastObservationRef.current = next
      setObservation(next)
      settleObservations(observationWaitersRef, next)
      handle = video.requestVideoFrameCallback(loop)
    }
    handle = video.requestVideoFrameCallback(loop)
    return () => {
      cancelled = true
      video.removeEventListener('play', invalidate)
      video.removeEventListener('seeking', invalidate)
      if (typeof video.cancelVideoFrameCallback === 'function') video.cancelVideoFrameCallback(handle)
      settleObservations(observationWaitersRef)
    }
  }, [
    versionId,
    videoRef,
    lastObservationRef,
    firstMediaTimeRef,
    observationWaitersRef,
    setObservation,
    setCallbackSupported,
    setProof,
  ])
}

export function useStudioProofEffect(args: {
  readonly deps: LocateActionDeps
  readonly videoReadyVersionId: string | undefined
  readonly mapping: FrameMapping | null
  readonly point: FrameMediaTime | null
  readonly probe: StudioProbe | null
  readonly readinessState: string | undefined
}): void {
  useEffect(() => {
    const { deps, mapping, point, probe, readinessState } = args
    const video = deps.player.videoRef.current
    if (!video || !mapping || !point || !probe || readinessState !== 'locatable') return
    let cancelled = false
    const token = deps.player.locateTokenRef.current
    deps.player.setProof(null)
    const isStale = (): boolean => cancelled || token !== deps.player.locateTokenRef.current
    void runProof(deps, { video, probe, mapping, point, isStale }).then((outcome) => {
      if (!outcome || isStale()) return
      if (outcome.videoError !== undefined) deps.player.setVideoError(outcome.videoError)
      deps.player.setProof(outcome.proof)
    })
    return () => {
      cancelled = true
    }
  }, [args.mapping, args.point, args.probe, args.readinessState, args.videoReadyVersionId])
}
